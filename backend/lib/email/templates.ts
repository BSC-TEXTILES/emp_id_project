/**
 * Email templates. Pure functions (no database, no network) so they can be
 * unit tested. Every value is HTML-escaped; secure-document emails never carry
 * an attachment, only a link that requires signing in.
 */

export type RenderedEmail = { subject: string; html: string; text: string };

export const EMAIL_TEMPLATES = [
  "DOCUMENT_SHARED",
  "PAYSLIP_SHARED",
  "LOAN_REPAYMENT_REMINDER",
  "APPROVAL_NOTIFICATION",
  "ACCOUNT_CREATED",
  "PASSWORD_RESET",
  "TEST",
] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const COMPANY = process.env.MAIL_COMPANY_NAME || "BSC Textiles";

function layout(opts: { heading: string; paragraphs: string[]; action?: { label: string; url: string }; footnote?: string }) {
  const body = opts.paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.55">${p}</p>`).join("");
  const button = opts.action
    ? `<p style="margin:22px 0"><a href="${escapeHtml(opts.action.url)}" style="display:inline-block;background:#1e3a8a;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600">${escapeHtml(opts.action.label)}</a></p>`
    : "";
  const foot = opts.footnote ? `<p style="margin:18px 0 0;color:#64748b;font-size:12px;line-height:1.5">${opts.footnote}</p>` : "";
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0">
<tr><td style="padding:20px 26px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#1e3a8a">${escapeHtml(COMPANY)}</td></tr>
<tr><td style="padding:24px 26px;font-size:14px"><h1 style="margin:0 0 16px;font-size:18px">${escapeHtml(opts.heading)}</h1>${body}${button}${foot}</td></tr>
<tr><td style="padding:14px 26px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:11px">This is an automated message from the ${escapeHtml(COMPANY)} HRMS. Please do not reply.</td></tr>
</table></td></tr></table></body></html>`;
}

const SECURE_NOTE =
  "For your privacy this email does not contain the document. Sign in to view it; the link only works for your own account.";

export type TemplateData = Record<string, string | number | null | undefined>;

export function renderEmail(template: EmailTemplate, data: TemplateData): RenderedEmail {
  const name = escapeHtml(data.recipientName || "Employee");
  switch (template) {
    case "DOCUMENT_SHARED":
    case "PAYSLIP_SHARED": {
      const isPayslip = template === "PAYSLIP_SHARED";
      const title = String(data.documentTitle ?? "Document");
      const subject = isPayslip ? `Your payslip is available: ${title}` : `A document has been shared with you: ${title}`;
      const paragraphs = [
        `Dear ${name},`,
        `${escapeHtml(data.sharedBy || "HR")} has shared <strong>${escapeHtml(title)}</strong> with you${data.period ? ` for <strong>${escapeHtml(data.period)}</strong>` : ""}.`,
        data.message ? `Message: <em>${escapeHtml(data.message)}</em>` : "",
        data.accessLevel === "VIEW_ONLY" ? "This document is <strong>view-only</strong>: it can be opened in the HRMS but not downloaded or printed." : "",
        data.expiresAt ? `Access ends on ${escapeHtml(data.expiresAt)}.` : "",
      ].filter(Boolean);
      return {
        subject,
        html: layout({ heading: isPayslip ? "Payslip available" : "Document shared with you", paragraphs, action: { label: "View securely", url: String(data.link ?? "") }, footnote: SECURE_NOTE }),
        text: `Dear ${data.recipientName || "Employee"},\n\n${data.sharedBy || "HR"} has shared "${title}" with you.${data.message ? `\nMessage: ${data.message}` : ""}\n\nView it securely after signing in: ${data.link}\n\n${SECURE_NOTE}`,
      };
    }
    case "LOAN_REPAYMENT_REMINDER": {
      const subject = `Loan repayment reminder: ${data.amount} due on ${data.dueDate}`;
      return {
        subject,
        html: layout({
          heading: "Loan repayment reminder",
          paragraphs: [
            `Dear ${name},`,
            `An instalment of <strong>${escapeHtml(data.amount)}</strong> on loan <strong>${escapeHtml(data.loanNumber)}</strong> is due on <strong>${escapeHtml(data.dueDate)}</strong>.`,
            `Outstanding balance: <strong>${escapeHtml(data.outstanding)}</strong>.`,
          ],
          action: data.link ? { label: "View loan statement", url: String(data.link) } : undefined,
        }),
        text: `Dear ${data.recipientName || "Employee"},\n\nAn instalment of ${data.amount} on loan ${data.loanNumber} is due on ${data.dueDate}.\nOutstanding balance: ${data.outstanding}.${data.link ? `\n\n${data.link}` : ""}`,
      };
    }
    case "APPROVAL_NOTIFICATION": {
      const subject = `${data.subjectLine || "Approval update"}`;
      return {
        subject,
        html: layout({
          heading: String(data.subjectLine || "Approval update"),
          paragraphs: [`Dear ${name},`, escapeHtml(data.message)],
          action: data.link ? { label: "Open in HRMS", url: String(data.link) } : undefined,
        }),
        text: `Dear ${data.recipientName || "Employee"},\n\n${data.message}${data.link ? `\n\n${data.link}` : ""}`,
      };
    }
    case "ACCOUNT_CREATED": {
      return {
        subject: `Your ${COMPANY} HRMS account is ready`,
        html: layout({
          heading: "Your account is ready",
          paragraphs: [
            `Dear ${name},`,
            `An HRMS account has been created for you. Username: <strong>${escapeHtml(data.username)}</strong>.`,
            "Your administrator will give you your first password separately. You will be asked to change it after signing in.",
          ],
          action: { label: "Sign in", url: String(data.link ?? "") },
        }),
        text: `Dear ${data.recipientName || "Employee"},\n\nAn HRMS account has been created for you. Username: ${data.username}.\nYour administrator will give you your first password separately.\n\nSign in: ${data.link}`,
      };
    }
    case "PASSWORD_RESET": {
      return {
        subject: `${COMPANY} HRMS password changed`,
        html: layout({
          heading: "Your password was reset",
          paragraphs: [
            `Dear ${name},`,
            `The password of your HRMS account was reset by ${escapeHtml(data.actorName || "an administrator")} on ${escapeHtml(data.when)}.`,
            "If you did not expect this, contact HR immediately.",
          ],
          action: { label: "Sign in", url: String(data.link ?? "") },
        }),
        text: `Dear ${data.recipientName || "Employee"},\n\nThe password of your HRMS account was reset by ${data.actorName || "an administrator"} on ${data.when}.\nIf you did not expect this, contact HR immediately.\n\n${data.link}`,
      };
    }
    case "TEST":
    default:
      return {
        subject: `${COMPANY} HRMS test email`,
        html: layout({ heading: "Email delivery works", paragraphs: [`Dear ${name},`, "This test message confirms that the HRMS can deliver email."] }),
        text: `Dear ${data.recipientName || "Employee"},\n\nThis test message confirms that the HRMS can deliver email.`,
      };
  }
}

const RETRY_MINUTES = [1, 5, 15, 60, 240, 360];

/** Delay after failed attempt number `attempts` (1-based): 1, 5, 15, 60, 240 min, then 6 h. */
export function retryDelayMs(attempts: number): number {
  const index = Math.min(Math.max(attempts, 1), RETRY_MINUTES.length) - 1;
  return RETRY_MINUTES[index] * 60_000;
}

export function isValidEmail(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 190) return false;
  // Disallow whitespace, control characters, comments (), quotes, angle brackets, backslashes, or multiple addresses.
  if (/[\x00-\x1f\x7f\s()<>"\\,;:]/.test(value)) return false;
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@")) return false;
  const domain = value.slice(at + 1);
  if (!domain.includes(".") || domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) return false;
  return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value);
}
