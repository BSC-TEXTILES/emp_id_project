import crypto from "node:crypto";
import os from "node:os";
import type { Transporter } from "nodemailer";
import { execute, query, queryOne } from "../../database/connection";
import { HttpError } from "../http";
import { isValidEmail, renderEmail, retryDelayMs, type EmailTemplate, type TemplateData } from "./templates";

/**
 * SMTP settings come only from server environment variables; they are never
 * sent to the browser. Works with any SMTP or transactional provider that
 * offers SMTP (Hostinger Mail, Gmail Workspace, Amazon SES, SendGrid, Brevo …).
 */
export function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT ?? 587);
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465;
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD ?? process.env.SMTP_PASS;
  const from = process.env.MAIL_FROM?.trim() || user || "";
  const fromName = process.env.MAIL_FROM_NAME?.trim() || "BSC Textiles HRMS";
  return { host, port, secure, user, pass, from, fromName, configured: Boolean(host && from) };
}

export function appUrl(path = ""): string {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export type EnqueueInput = {
  template: EmailTemplate;
  to: string;
  toName?: string | null;
  data: TemplateData;
  relatedEntity?: string | null;
  relatedId?: string | number | null;
  recipientUserId?: number | null;
  recipientEmployeeId?: number | null;
  createdById?: number | null;
};

export type OutboxRow = {
  id: number;
  template: string;
  toEmail: string;
  toName: string | null;
  subject: string;
  status: "QUEUED" | "SENDING" | "SENT" | "FAILED" | "CANCELLED";
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  lastError: string | null;
  relatedEntity: string | null;
  relatedId: string | null;
  recipientEmployeeId: number | null;
  createdAt: Date;
  sentAt: Date | null;
};

const WORKER_ID = `${os.hostname().slice(0, 20)}-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
const STALE_LOCK_MINUTES = 10;

const state = globalThis as unknown as { __bscMailTransport?: Transporter; __bscMailKick?: NodeJS.Timeout | null };

/** Queues, delivers, retries and reports on outgoing email. */
export class EmailService {
  /** Validates, renders and stores an email. Delivery happens in the background worker. */
  async enqueue(input: EnqueueInput): Promise<{ id: number } | null> {
    if (!isValidEmail(input.to)) return null;
    const rendered = renderEmail(input.template, { ...input.data, recipientName: input.data.recipientName ?? input.toName ?? undefined });
    const result = await execute(
      `INSERT INTO email_outbox (template, toEmail, toName, subject, htmlBody, textBody, relatedEntity, relatedId,
         recipientUserId, recipientEmployeeId, createdById, nextAttemptAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3))`,
      [
        input.template,
        input.to.trim(),
        input.toName?.slice(0, 160) ?? null,
        rendered.subject.slice(0, 255),
        rendered.html,
        rendered.text,
        input.relatedEntity ?? null,
        input.relatedId != null ? String(input.relatedId).slice(0, 64) : null,
        input.recipientUserId ?? null,
        input.recipientEmployeeId ?? null,
        input.createdById ?? null,
      ],
    );
    this.kick();
    return { id: result.insertId };
  }

  /** Runs the worker soon (debounced) so freshly queued mail goes out within seconds. */
  kick() {
    if (process.env.EMAIL_WORKER === "off" || state.__bscMailKick) return;
    state.__bscMailKick = setTimeout(() => {
      state.__bscMailKick = null;
      void this.processDue().catch((error) => console.error("[email] worker run failed", error));
    }, 1500);
    state.__bscMailKick.unref?.();
  }

  private async transport(): Promise<Transporter | null> {
    const cfg = getSmtpConfig();
    if (!cfg.configured) return null;
    if (!state.__bscMailTransport) {
      // Loaded lazily: only the server process that actually sends mail needs it.
      const nodemailer = await import("nodemailer");
      state.__bscMailTransport = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: cfg.user ? { user: cfg.user, pass: cfg.pass ?? "" } : undefined,
        pool: true,
        maxConnections: 3,
        connectionTimeout: 15_000,
        greetingTimeout: 10_000,
        socketTimeout: 30_000,
      });
    }
    return state.__bscMailTransport;
  }

  /**
   * Claims due messages atomically (safe with several app instances), sends
   * them and schedules retries with back-off. Returns counts for this run.
   */
  async processDue(limit = 20): Promise<{ sent: number; failed: number; skipped: boolean }> {
    const transport = await this.transport();
    if (!transport) return { sent: 0, failed: 0, skipped: true };

    // Release messages left SENDING by a crashed process.
    await execute(
      `UPDATE email_outbox SET status = 'QUEUED', lockedBy = NULL, lockedAt = NULL
       WHERE status = 'SENDING' AND lockedAt < (NOW(3) - INTERVAL ${STALE_LOCK_MINUTES} MINUTE)`,
    );
    await execute(
      `UPDATE email_outbox SET status = 'SENDING', lockedBy = ?, lockedAt = NOW(3)
       WHERE status = 'QUEUED' AND nextAttemptAt <= NOW(3)
       ORDER BY nextAttemptAt ASC LIMIT ?`,
      [WORKER_ID, limit],
    );
    const claimed = await query<{ id: number; toEmail: string; toName: string | null; subject: string; htmlBody: string; textBody: string; attempts: number; maxAttempts: number }[]>(
      "SELECT id, toEmail, toName, subject, htmlBody, textBody, attempts, maxAttempts FROM email_outbox WHERE status = 'SENDING' AND lockedBy = ?",
      [WORKER_ID],
    );
    const cfg = getSmtpConfig();
    let sent = 0;
    let failed = 0;
    for (const mail of claimed) {
      const attempts = mail.attempts + 1;
      try {
        if (!isValidEmail(mail.toEmail)) {
          throw new Error("Invalid recipient email address");
        }
        const safeName = mail.toName ? mail.toName.replace(/[\r\n\x00-\x1f\x7f<>"]/g, " ").trim().slice(0, 120) : undefined;
        const info = await transport.sendMail({
          from: { name: cfg.fromName, address: cfg.from },
          to: safeName ? { name: safeName, address: mail.toEmail } : mail.toEmail,
          subject: mail.subject,
          html: mail.htmlBody,
          text: mail.textBody,
        });
        await execute(
          `UPDATE email_outbox SET status = 'SENT', attempts = ?, sentAt = NOW(3), lastError = NULL,
             providerMessageId = ?, lockedBy = NULL, lockedAt = NULL WHERE id = ?`,
          [attempts, String(info.messageId ?? "").slice(0, 255), mail.id],
        );
        sent++;
      } catch (error) {
        const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
        const giveUp = attempts >= mail.maxAttempts;
        await execute(
          `UPDATE email_outbox SET status = ?, attempts = ?, lastError = ?, lockedBy = NULL, lockedAt = NULL,
             nextAttemptAt = ? WHERE id = ?`,
          [giveUp ? "FAILED" : "QUEUED", attempts, message, new Date(Date.now() + retryDelayMs(attempts)), mail.id],
        );
        failed++;
        console.warn(`[email] delivery of #${mail.id} failed (attempt ${attempts}/${mail.maxAttempts}): ${message}`);
      }
    }
    return { sent, failed, skipped: false };
  }

  /** Puts a failed or cancelled message back in the queue for immediate delivery. */
  async retry(id: number) {
    const row = await queryOne<{ status: string }>("SELECT status FROM email_outbox WHERE id = ?", [id]);
    if (!row) throw new HttpError(404, "Email not found");
    if (row.status === "SENT") throw new HttpError(409, "This email was already delivered");
    if (row.status === "SENDING") throw new HttpError(409, "This email is being sent right now");
    await execute(
      "UPDATE email_outbox SET status = 'QUEUED', nextAttemptAt = NOW(3), maxAttempts = GREATEST(maxAttempts, attempts + 3) WHERE id = ?",
      [id],
    );
    this.kick();
  }

  async cancel(id: number) {
    const result = await execute("UPDATE email_outbox SET status = 'CANCELLED' WHERE id = ? AND status IN ('QUEUED', 'FAILED')", [id]);
    if (!result.affectedRows) throw new HttpError(409, "Only queued or failed emails can be cancelled");
  }

  async list(params: { status?: string; search?: string; page?: number; pageSize?: number; employeeId?: number }) {
    const where: string[] = [];
    const args: unknown[] = [];
    if (params.status && ["QUEUED", "SENDING", "SENT", "FAILED", "CANCELLED"].includes(params.status)) {
      where.push("status = ?");
      args.push(params.status);
    }
    if (params.search) {
      where.push("(toEmail LIKE ? OR toName LIKE ? OR subject LIKE ?)");
      const like = `%${params.search.slice(0, 80)}%`;
      args.push(like, like, like);
    }
    if (params.employeeId) {
      where.push("recipientEmployeeId = ?");
      args.push(params.employeeId);
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
    const page = Math.max(1, params.page ?? 1);
    const [rows, totals, byStatus] = await Promise.all([
      query<OutboxRow[]>(
        `SELECT id, template, toEmail, toName, subject, status, attempts, maxAttempts, nextAttemptAt, lastError,
                relatedEntity, relatedId, recipientEmployeeId, createdAt, sentAt
         FROM email_outbox ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`,
        [...args, pageSize, (page - 1) * pageSize],
      ),
      query<{ n: number }[]>(`SELECT COUNT(*) AS n FROM email_outbox ${clause}`, args),
      query<{ status: string; n: number }[]>("SELECT status, COUNT(*) AS n FROM email_outbox GROUP BY status"),
    ]);
    const counts: Record<string, number> = { QUEUED: 0, SENDING: 0, SENT: 0, FAILED: 0, CANCELLED: 0 };
    for (const r of byStatus) counts[r.status] = Number(r.n);
    const cfg = getSmtpConfig();
    return {
      rows,
      total: Number(totals[0]?.n ?? 0),
      page,
      pageSize,
      counts,
      smtp: { configured: cfg.configured, host: cfg.host ?? null, from: cfg.from || null },
    };
  }

  /** Verifies the SMTP connection and credentials without sending anything. */
  async verify(): Promise<{ ok: boolean; error?: string }> {
    const transport = await this.transport();
    if (!transport) return { ok: false, error: "SMTP is not configured (set SMTP_HOST and MAIL_FROM)" };
    try {
      await transport.verify();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}

export const emailService = new EmailService();
