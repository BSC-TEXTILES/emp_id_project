import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { execute, query, queryOne, withTransaction } from "../../database/connection";
import type { SessionUser } from "../auth";
import { HttpError } from "../http";
import { STORAGE_ROOT, readStoredFile } from "../storage";
import { assertEmployeeIdInScope } from "../scope";
import { recordAuditEvent } from "../audit-trail/ledger";
import { broadcast } from "../realtime";
import { appUrl, emailService } from "../email/email-service";
import {
  SECURE_DOC_TYPES,
  clampHeartbeatSeconds,
  decideDirectAccess,
  decideShareAccess,
  isAccessLevel,
  isCategory,
  sniffSecureDocType,
  type AccessDecision,
  type AccessLevel,
  type DocumentCategory,
} from "./policy";
import { sheetPreview, watermarkImage, watermarkPdf, watermarkText } from "./watermark";

const MAX_BYTES = Number(process.env.SECURE_DOC_MAX_MB ?? 20) * 1024 * 1024;
const VIEW_TOKEN_TTL_MS = 10 * 60 * 1000;
const VIEW_SESSION_MAX_MS = 3 * 60 * 60 * 1000;

const uid = () => crypto.randomBytes(16).toString("hex");
const sha256 = (v: Buffer | string) => crypto.createHash("sha256").update(v).digest("hex");

type DocRow = {
  id: number;
  uid: string;
  title: string;
  description: string | null;
  category: string;
  periodLabel: string | null;
  fileName: string;
  filePath: string;
  mimeType: string;
  kind: "PDF" | "SHEET" | "IMAGE";
  size: number;
  uploadedById: number;
  archivedAt: Date | null;
  createdAt: Date;
};

type ShareRow = {
  id: number;
  uid: string;
  documentId: number;
  recipientEmployeeId: number | null;
  recipientUserId: number | null;
  accessLevel: AccessLevel;
  message: string | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  viewCount: number;
  totalViewSeconds: number;
  sharedById: number;
};

export type RequestMeta = { ip: string | null; userAgent: string | null };

export type ShareInput = {
  employeeIds: number[];
  accessLevel: AccessLevel;
  expiresAt: Date | null;
  message: string | null;
  notifyEmail: boolean;
};

function viewerOf(user: SessionUser) {
  return { id: user.id, employeeId: user.employeeId, permissions: user.permissions };
}

/** Upload, share, open and audit employee-specific confidential documents. */
export class SecureDocumentService {
  // ------------------------------------------------------------------ logging
  async log(entry: {
    documentId?: number | null;
    shareId?: number | null;
    userId?: number | null;
    employeeId?: number | null;
    action: string;
    result?: "SUCCESS" | "DENIED";
    detail?: string | null;
    durationSeconds?: number | null;
    meta?: RequestMeta;
  }) {
    try {
      await execute(
        `INSERT INTO secure_document_access_logs (documentId, shareId, userId, employeeId, action, result, detail, durationSeconds, ip, userAgent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.documentId ?? null,
          entry.shareId ?? null,
          entry.userId ?? null,
          entry.employeeId ?? null,
          entry.action.slice(0, 30),
          entry.result ?? "SUCCESS",
          entry.detail?.slice(0, 500) ?? null,
          entry.durationSeconds ?? null,
          entry.meta?.ip?.slice(0, 64) ?? null,
          entry.meta?.userAgent?.slice(0, 255) ?? null,
        ],
      );
    } catch (error) {
      console.error("[secure-docs] could not write access log", error);
    }
  }

  private async deny(user: SessionUser, detail: string, meta: RequestMeta, ids: { documentId?: number | null; shareId?: number | null } = {}): Promise<never> {
    await this.log({ ...ids, userId: user.id, employeeId: user.employeeId, action: "ACCESS", result: "DENIED", detail, meta });
    void recordAuditEvent({
      eventType: "SECURE_DOCUMENT_ACCESS_DENIED",
      result: "DENIED",
      description: `Document access refused for ${user.name}: ${detail}`,
      entity: "secure_document",
      entityId: ids.documentId ?? null,
    }).catch(() => undefined);
    // 404 for every refusal: an ID guessed or changed in the URL reveals nothing.
    throw new HttpError(404, "Document not found or no longer available to you");
  }

  // ------------------------------------------------------------------ upload
  async upload(
    user: SessionUser,
    file: File,
    fields: { title: string; category: string; periodLabel?: string | null; description?: string | null; locationId?: number | null },
    meta: RequestMeta,
  ) {
    if (!(file instanceof File) || file.size === 0) throw new HttpError(400, "Choose a file to upload");
    if (file.size > MAX_BYTES) throw new HttpError(413, `Files may be at most ${Math.round(MAX_BYTES / 1024 / 1024)} MB`);
    const title = fields.title.trim().slice(0, 200) || file.name.slice(0, 200);
    if (!isCategory(fields.category)) throw new HttpError(422, "Select a valid document category");
    const buffer = Buffer.from(await file.arrayBuffer());
    const mimeType = sniffSecureDocType(buffer, file.name);
    if (!mimeType) {
      throw new HttpError(415, "Only PDF, Excel (.xlsx), CSV, JPG, PNG and WEBP files can be shared securely");
    }
    const kind = SECURE_DOC_TYPES[mimeType];
    if (kind === "PDF") {
      // Reject files the viewer could not watermark.
      try {
        const { PDFDocument } = await import("pdf-lib");
        await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
      } catch {
        throw new HttpError(422, "This PDF is damaged or password protected and cannot be shared securely");
      }
    }
    if (kind === "SHEET") {
      try {
        await sheetPreview(buffer, mimeType);
      } catch {
        throw new HttpError(422, "This spreadsheet could not be read. Save it as .xlsx or .csv and try again");
      }
    }

    const docUid = uid();
    const now = new Date();
    const ext = { PDF: "pdf", SHEET: mimeType === "text/csv" ? "csv" : "xlsx", IMAGE: mimeType.split("/")[1].replace("jpeg", "jpg") }[kind];
    const relative = `secure-docs/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${docUid}.${ext}`;
    const absolute = path.join(STORAGE_ROOT, relative);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, buffer, { mode: 0o600 });

    const result = await execute(
      `INSERT INTO secure_documents (uid, title, description, category, periodLabel, fileName, filePath, mimeType, kind, size, sha256, locationId, uploadedById)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        docUid,
        title,
        fields.description?.trim().slice(0, 2000) || null,
        fields.category,
        fields.periodLabel?.trim().slice(0, 40) || null,
        file.name.slice(0, 255),
        relative,
        mimeType,
        kind,
        buffer.length,
        sha256(buffer),
        fields.locationId ?? null,
        user.id,
      ],
    );
    const documentId = result.insertId;
    await this.log({ documentId, userId: user.id, action: "UPLOAD", detail: `${file.name} (${buffer.length} bytes)`, meta });
    await recordAuditEvent({
      eventType: "SECURE_DOCUMENT_UPLOADED",
      description: `${user.name} uploaded secure document "${title}" (${fields.category})`,
      permission: "secure_docs.upload",
      entity: "secure_document",
      entityId: documentId,
      updatedData: { title, category: fields.category, fileName: file.name, size: buffer.length },
    }).catch(() => undefined);
    return { id: documentId, uid: docUid, title, kind };
  }

  // ------------------------------------------------------------------ share
  async share(user: SessionUser, documentUid: string, input: ShareInput, meta: RequestMeta) {
    const doc = await this.findDocByUid(documentUid);
    if (!doc || doc.archivedAt) throw new HttpError(404, "Document not found");
    if (!user.permissions.includes("secure_docs.manage") && doc.uploadedById !== user.id) {
      // Only the uploader or an administrator may hand a document out.
      await this.deny(user, `share attempt on document ${documentUid}`, meta, { documentId: doc.id });
    }
    if (!isAccessLevel(input.accessLevel)) throw new HttpError(422, "Select a valid access level");
    if (input.accessLevel !== "VIEW_ONLY" && !user.permissions.includes("secure_docs.download")) {
      throw new HttpError(403, "You can only share view-only access because you cannot download documents yourself");
    }
    if (input.accessLevel === "VIEW_DOWNLOAD_PRINT" && !user.permissions.includes("secure_docs.print")) {
      throw new HttpError(403, "You cannot grant print access because you do not hold it yourself");
    }
    if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) throw new HttpError(422, "The expiry date must be in the future");
    const ids = [...new Set(input.employeeIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) throw new HttpError(422, "Select at least one employee");
    if (ids.length > 500) throw new HttpError(422, "Share with at most 500 employees at a time");
    for (const id of ids) await assertEmployeeIdInScope(user, id);

    const employees = await query<{ id: number; employeeCode: string; fullName: string; email: string | null; userId: number | null; userEmail: string | null; userStatus: string | null }[]>(
      `SELECT e.id, e.employeeCode, e.fullName, e.email, u.id AS userId, u.email AS userEmail, u.status AS userStatus
       FROM employees e LEFT JOIN users u ON u.employeeId = e.id
       WHERE e.id IN (${ids.map(() => "?").join(",")})`,
      ids,
    );
    if (employees.length !== ids.length) throw new HttpError(404, "One or more employees were not found");

    const created: { shareUid: string; employeeId: number; emailQueued: boolean; hasLogin: boolean }[] = [];
    for (const emp of employees) {
      const shareUid = uid();
      const shareId = await withTransaction(async (conn) => {
        // Re-sharing replaces any active share of the same document for this employee.
        await execute(
          `UPDATE secure_document_shares SET revokedAt = NOW(3), revokedById = ?, revokeReason = 'Replaced by a new share'
           WHERE documentId = ? AND recipientEmployeeId = ? AND revokedAt IS NULL`,
          [user.id, doc.id, emp.id],
          conn,
        );
        const res = await execute(
          `INSERT INTO secure_document_shares (uid, documentId, recipientEmployeeId, recipientUserId, accessLevel, message, expiresAt, notifyEmail, sharedById)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [shareUid, doc.id, emp.id, emp.userId, input.accessLevel, input.message?.slice(0, 1000) ?? null, input.expiresAt, input.notifyEmail, user.id],
          conn,
        );
        return res.insertId;
      });

      const link = appUrl(`/dashboard/my-documents?open=${shareUid}`);
      let emailQueued = false;
      const to = emp.email || emp.userEmail;
      if (input.notifyEmail && to) {
        const queued = await emailService.enqueue({
          template: doc.category === "PAYSLIP" ? "PAYSLIP_SHARED" : "DOCUMENT_SHARED",
          to,
          toName: emp.fullName,
          data: {
            documentTitle: doc.title,
            period: doc.periodLabel,
            sharedBy: user.name,
            message: input.message,
            accessLevel: input.accessLevel,
            expiresAt: input.expiresAt ? input.expiresAt.toISOString().slice(0, 10) : null,
            link,
          },
          relatedEntity: "secure_document_share",
          relatedId: shareId,
          recipientUserId: emp.userId,
          recipientEmployeeId: emp.id,
          createdById: user.id,
        });
        if (queued) {
          emailQueued = true;
          await execute("UPDATE secure_document_shares SET emailId = ? WHERE id = ?", [queued.id, shareId]);
        }
      }
      if (emp.userId) {
        await execute(
          "INSERT INTO notifications (userId, type, title, message, link) VALUES (?, 'DOCUMENT_SHARED', ?, ?, ?)",
          [emp.userId, `New document: ${doc.title}`.slice(0, 160), `${user.name} shared a ${doc.category === "PAYSLIP" ? "payslip" : "document"} with you.`, `/dashboard/my-documents?open=${shareUid}`],
        ).catch(() => undefined);
        broadcast("secure-doc:shared", { shareUid }, null, { permission: ["employee.self_service", "secure_docs.view"] });
      }
      await this.log({ documentId: doc.id, shareId, userId: user.id, employeeId: emp.id, action: "SHARE", detail: `${input.accessLevel}${input.expiresAt ? ` until ${input.expiresAt.toISOString()}` : ""}${emailQueued ? ", email queued" : ""}`, meta });
      await recordAuditEvent({
        eventType: "SECURE_DOCUMENT_SHARED",
        description: `${user.name} shared "${doc.title}" with ${emp.fullName} (${emp.employeeCode}) as ${input.accessLevel}`,
        permission: "secure_docs.share",
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.fullName,
        entity: "secure_document",
        entityId: doc.id,
        updatedData: { accessLevel: input.accessLevel, expiresAt: input.expiresAt, emailQueued },
      }).catch(() => undefined);
      created.push({ shareUid, employeeId: emp.id, emailQueued, hasLogin: Boolean(emp.userId && emp.userStatus === "ACTIVE") });
    }
    return { shares: created };
  }

  // ------------------------------------------------------------------ share changes
  async updateShare(
    user: SessionUser,
    shareUid: string,
    change: { action: "revoke" | "restore" | "update"; reason?: string | null; expiresAt?: Date | null; accessLevel?: AccessLevel },
    meta: RequestMeta,
  ) {
    const share = await queryOne<ShareRow & { docTitle: string; uploadedById: number }>(
      `SELECT s.*, d.title AS docTitle, d.uploadedById FROM secure_document_shares s JOIN secure_documents d ON d.id = s.documentId WHERE s.uid = ?`,
      [shareUid],
    );
    if (!share) throw new HttpError(404, "Share not found");
    const isAdmin = user.permissions.includes("secure_docs.manage");
    if (!isAdmin && share.sharedById !== user.id && share.uploadedById !== user.id) {
      await this.deny(user, `change attempt on share ${shareUid}`, meta, { documentId: share.documentId, shareId: share.id });
    }
    if (change.action === "revoke") {
      if (share.revokedAt) throw new HttpError(409, "Access is already revoked");
      await execute(
        "UPDATE secure_document_shares SET revokedAt = NOW(3), revokedById = ?, revokeReason = ? WHERE id = ?",
        [user.id, change.reason?.slice(0, 255) || null, share.id],
      );
      // Any viewer still open stops at its next request.
      await execute("UPDATE secure_document_view_sessions SET expiresAt = NOW(3), endedAt = COALESCE(endedAt, NOW(3)) WHERE shareId = ? AND endedAt IS NULL", [share.id]);
      broadcast("secure-doc:revoked", { shareUid }, null);
    } else if (change.action === "restore") {
      if (!share.revokedAt) throw new HttpError(409, "Access is not revoked");
      await execute("UPDATE secure_document_shares SET revokedAt = NULL, revokedById = NULL, revokeReason = NULL WHERE id = ?", [share.id]);
    } else {
      const sets: string[] = [];
      const args: unknown[] = [];
      if (change.expiresAt !== undefined) {
        if (change.expiresAt && change.expiresAt.getTime() <= Date.now()) throw new HttpError(422, "The expiry date must be in the future");
        sets.push("expiresAt = ?");
        args.push(change.expiresAt);
      }
      if (change.accessLevel !== undefined) {
        if (!isAccessLevel(change.accessLevel)) throw new HttpError(422, "Select a valid access level");
        if (change.accessLevel !== "VIEW_ONLY" && !user.permissions.includes("secure_docs.download")) {
          throw new HttpError(403, "You cannot grant download access");
        }
        if (change.accessLevel === "VIEW_DOWNLOAD_PRINT" && !user.permissions.includes("secure_docs.print")) {
          throw new HttpError(403, "You cannot grant print access");
        }
        sets.push("accessLevel = ?");
        args.push(change.accessLevel);
      }
      if (!sets.length) throw new HttpError(422, "Nothing to change");
      await execute(`UPDATE secure_document_shares SET ${sets.join(", ")} WHERE id = ?`, [...args, share.id]);
    }
    const action = change.action === "revoke" ? "REVOKE" : change.action === "restore" ? "RESTORE" : "PERMISSION_CHANGE";
    await this.log({ documentId: share.documentId, shareId: share.id, userId: user.id, employeeId: share.recipientEmployeeId, action, detail: change.reason ?? JSON.stringify({ expiresAt: change.expiresAt, accessLevel: change.accessLevel }), meta });
    await recordAuditEvent({
      eventType: change.action === "revoke" ? "SECURE_DOCUMENT_SHARE_REVOKED" : "SECURE_DOCUMENT_SHARE_UPDATED",
      description: `${user.name} ${change.action === "revoke" ? "revoked" : change.action === "restore" ? "restored" : "changed"} access to "${share.docTitle}"`,
      employeeId: share.recipientEmployeeId,
      entity: "secure_document_share",
      entityId: share.id,
      previousData: { accessLevel: share.accessLevel, expiresAt: share.expiresAt, revokedAt: share.revokedAt },
      updatedData: { action: change.action, accessLevel: change.accessLevel, expiresAt: change.expiresAt, reason: change.reason },
    }).catch(() => undefined);
    return { ok: true };
  }

  async archive(user: SessionUser, documentUid: string, meta: RequestMeta) {
    const doc = await this.findDocByUid(documentUid);
    if (!doc || doc.archivedAt) throw new HttpError(404, "Document not found");
    if (!user.permissions.includes("secure_docs.manage") && doc.uploadedById !== user.id) {
      await this.deny(user, `archive attempt on ${documentUid}`, meta, { documentId: doc.id });
    }
    // The file and its history are kept; the document is withdrawn from every recipient.
    await execute("UPDATE secure_documents SET archivedAt = NOW(3), archivedById = ? WHERE id = ?", [user.id, doc.id]);
    await execute(
      "UPDATE secure_document_shares SET revokedAt = NOW(3), revokedById = ?, revokeReason = 'Document archived' WHERE documentId = ? AND revokedAt IS NULL",
      [user.id, doc.id],
    );
    await execute("UPDATE secure_document_view_sessions SET expiresAt = NOW(3) WHERE documentId = ? AND endedAt IS NULL", [doc.id]);
    await this.log({ documentId: doc.id, userId: user.id, action: "ARCHIVE", meta });
    await recordAuditEvent({ eventType: "SECURE_DOCUMENT_ARCHIVED", description: `${user.name} archived "${doc.title}"`, entity: "secure_document", entityId: doc.id }).catch(() => undefined);
    return { ok: true };
  }

  // ------------------------------------------------------------------ listings
  private async findDocByUid(documentUid: string): Promise<DocRow | null> {
    if (!/^[a-f0-9]{32}$/.test(documentUid)) return null;
    return queryOne<DocRow>("SELECT * FROM secure_documents WHERE uid = ?", [documentUid]);
  }

  /** Documents shared with the signed-in user (own records only). */
  async listMine(user: SessionUser) {
    const rows = await query<Record<string, unknown>[]>(
      `SELECT s.uid AS shareUid, s.accessLevel, s.message, s.expiresAt, s.revokedAt, s.sharedAt, s.viewCount, s.lastViewedAt,
              d.uid AS documentUid, d.title, d.category, d.periodLabel, d.kind, d.size, d.archivedAt,
              su.name AS sharedByName
       FROM secure_document_shares s
       JOIN secure_documents d ON d.id = s.documentId
       LEFT JOIN users su ON su.id = s.sharedById
       WHERE (s.recipientUserId = ? ${user.employeeId ? "OR s.recipientEmployeeId = ?" : ""})
       ORDER BY s.sharedAt DESC LIMIT 500`,
      user.employeeId ? [user.id, user.employeeId] : [user.id],
    );
    const now = Date.now();
    return rows.map((r) => {
      const expiresAt = r.expiresAt as Date | null;
      const status = r.revokedAt || r.archivedAt ? "REVOKED" : expiresAt && expiresAt.getTime() <= now ? "EXPIRED" : "ACTIVE";
      // Revoked or expired shares stay listed (so the employee knows) but cannot be opened.
      return { ...r, status, archivedAt: undefined, revokedAt: undefined };
    });
  }

  /** Administrator listing: everything for `secure_docs.manage`, otherwise the user's own uploads and shares. */
  async listDocuments(user: SessionUser, params: { search?: string; category?: string; page?: number; pageSize?: number; includeArchived?: boolean }) {
    const where: string[] = [];
    const args: unknown[] = [];
    if (!user.permissions.includes("secure_docs.manage")) {
      where.push("(d.uploadedById = ? OR EXISTS (SELECT 1 FROM secure_document_shares x WHERE x.documentId = d.id AND x.sharedById = ?))");
      args.push(user.id, user.id);
    }
    if (!params.includeArchived) where.push("d.archivedAt IS NULL");
    if (params.category && isCategory(params.category)) {
      where.push("d.category = ?");
      args.push(params.category);
    }
    if (params.search) {
      const like = `%${params.search.slice(0, 80)}%`;
      where.push(`(d.title LIKE ? OR d.fileName LIKE ? OR EXISTS (SELECT 1 FROM secure_document_shares y JOIN employees ye ON ye.id = y.recipientEmployeeId
               WHERE y.documentId = d.id AND (ye.fullName LIKE ? OR ye.employeeCode LIKE ?)))`);
      args.push(like, like, like, like);
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
    const page = Math.max(1, params.page ?? 1);
    const [rows, total, stats] = await Promise.all([
      query<Record<string, unknown>[]>(
        `SELECT d.uid, d.title, d.category, d.periodLabel, d.kind, d.size, d.fileName, d.createdAt, d.archivedAt,
                u.name AS uploadedByName,
                (SELECT COUNT(*) FROM secure_document_shares s WHERE s.documentId = d.id) AS shareCount,
                (SELECT COUNT(*) FROM secure_document_shares s WHERE s.documentId = d.id AND s.revokedAt IS NULL AND (s.expiresAt IS NULL OR s.expiresAt > NOW(3))) AS activeShares,
                (SELECT COALESCE(SUM(s.viewCount), 0) FROM secure_document_shares s WHERE s.documentId = d.id) AS views
         FROM secure_documents d LEFT JOIN users u ON u.id = d.uploadedById
         ${clause} ORDER BY d.createdAt DESC LIMIT ? OFFSET ?`,
        [...args, pageSize, (page - 1) * pageSize],
      ),
      query<{ n: number }[]>(`SELECT COUNT(*) AS n FROM secure_documents d ${clause}`, args),
      this.stats(user),
    ]);
    return { rows: rows.map((r) => ({ ...r, shareCount: Number(r.shareCount), activeShares: Number(r.activeShares), views: Number(r.views) })), total: Number(total[0]?.n ?? 0), page, pageSize, stats };
  }

  private async stats(user: SessionUser) {
    const own = !user.permissions.includes("secure_docs.manage");
    const filter = own ? "AND (d.uploadedById = ? OR s.sharedById = ?)" : "";
    const args = own ? [user.id, user.id] : [];
    const row = await queryOne<Record<string, number>>(
      `SELECT COUNT(DISTINCT d.id) AS documents,
              COUNT(s.id) AS shares,
              SUM(s.revokedAt IS NULL AND (s.expiresAt IS NULL OR s.expiresAt > NOW(3))) AS activeShares,
              SUM(s.viewCount > 0) AS viewedShares,
              COALESCE(SUM(s.viewCount), 0) AS views
       FROM secure_documents d LEFT JOIN secure_document_shares s ON s.documentId = d.id
       WHERE d.archivedAt IS NULL ${filter}`,
      args,
    );
    const denied = await queryOne<{ n: number }>(
      "SELECT COUNT(*) AS n FROM secure_document_access_logs WHERE result = 'DENIED' AND createdAt > NOW(3) - INTERVAL 30 DAY",
    );
    return {
      documents: Number(row?.documents ?? 0),
      shares: Number(row?.shares ?? 0),
      activeShares: Number(row?.activeShares ?? 0),
      viewedShares: Number(row?.viewedShares ?? 0),
      views: Number(row?.views ?? 0),
      deniedLast30Days: own ? null : Number(denied?.n ?? 0),
    };
  }

  async documentDetail(user: SessionUser, documentUid: string, meta: RequestMeta) {
    const doc = await this.findDocByUid(documentUid);
    if (!doc) throw new HttpError(404, "Document not found");
    const isAdmin = user.permissions.includes("secure_docs.manage");
    if (!isAdmin) {
      const involved = doc.uploadedById === user.id || (await queryOne("SELECT 1 FROM secure_document_shares WHERE documentId = ? AND sharedById = ? LIMIT 1", [doc.id, user.id]));
      if (!involved) await this.deny(user, `detail of ${documentUid}`, meta, { documentId: doc.id });
    }
    const [shares, logs, uploader] = await Promise.all([
      query<Record<string, unknown>[]>(
        `SELECT s.uid, s.accessLevel, s.message, s.expiresAt, s.revokedAt, s.revokeReason, s.sharedAt, s.viewCount, s.totalViewSeconds,
                s.firstViewedAt, s.lastViewedAt, e.id AS employeeId, e.employeeCode, e.fullName, e.photoPath IS NOT NULL AS hasPhoto,
                sb.name AS sharedByName, rb.name AS revokedByName, eo.status AS emailStatus, eo.lastError AS emailError
         FROM secure_document_shares s
         LEFT JOIN employees e ON e.id = s.recipientEmployeeId
         LEFT JOIN users sb ON sb.id = s.sharedById
         LEFT JOIN users rb ON rb.id = s.revokedById
         LEFT JOIN email_outbox eo ON eo.id = s.emailId
         WHERE s.documentId = ? ORDER BY s.sharedAt DESC`,
        [doc.id],
      ),
      query<Record<string, unknown>[]>(
        `SELECT l.id, l.action, l.result, l.detail, l.durationSeconds, l.createdAt, ${isAdmin ? "l.ip," : ""} u.name AS userName, e.employeeCode, e.fullName AS employeeName
         FROM secure_document_access_logs l LEFT JOIN users u ON u.id = l.userId LEFT JOIN employees e ON e.id = l.employeeId
         WHERE l.documentId = ? ORDER BY l.id DESC LIMIT 300`,
        [doc.id],
      ),
      queryOne<{ name: string }>("SELECT name FROM users WHERE id = ?", [doc.uploadedById]),
    ]);
    const { filePath: _hidden, id: _id, ...publicDoc } = doc;
    void _hidden;
    void _id;
    return { document: { ...publicDoc, uploadedByName: uploader?.name ?? null }, shares, logs };
  }

  async accessLog(params: { result?: string; page?: number; pageSize?: number }) {
    const where = params.result === "DENIED" ? "WHERE l.result = 'DENIED'" : "";
    const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 50));
    const page = Math.max(1, params.page ?? 1);
    const rows = await query<Record<string, unknown>[]>(
      `SELECT l.id, l.action, l.result, l.detail, l.durationSeconds, l.ip, l.createdAt, u.name AS userName, d.title AS documentTitle,
              d.uid AS documentUid, e.employeeCode, e.fullName AS employeeName
       FROM secure_document_access_logs l
       LEFT JOIN users u ON u.id = l.userId
       LEFT JOIN secure_documents d ON d.id = l.documentId
       LEFT JOIN employees e ON e.id = l.employeeId
       ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      [pageSize, (page - 1) * pageSize],
    );
    return { rows, page, pageSize };
  }

  // ------------------------------------------------------------------ viewing
  /** Authorises the viewer and issues a short-lived, user-bound view token. */
  async open(user: SessionUser, target: { shareUid?: string; documentUid?: string }, meta: RequestMeta) {
    let doc: DocRow | null = null;
    let share: ShareRow | null = null;
    let decision: AccessDecision;
    if (target.shareUid) {
      if (!/^[a-f0-9]{32}$/.test(target.shareUid)) await this.deny(user, "malformed share id", meta);
      share = await queryOne<ShareRow>("SELECT * FROM secure_document_shares WHERE uid = ?", [target.shareUid]);
      if (!share) await this.deny(user, `unknown share ${target.shareUid}`, meta);
      doc = await queryOne<DocRow>("SELECT * FROM secure_documents WHERE id = ?", [share!.documentId]);
      if (!doc) await this.deny(user, "document missing", meta, { shareId: share!.id });
      decision = decideShareAccess(viewerOf(user), share!, doc!);
    } else if (target.documentUid) {
      doc = await this.findDocByUid(target.documentUid);
      if (!doc) await this.deny(user, `unknown document ${target.documentUid}`, meta);
      decision = decideDirectAccess(viewerOf(user), doc!);
    } else {
      throw new HttpError(400, "Choose a document to open");
    }
    if (!decision.allowed) {
      await this.deny(user, `open refused: ${decision.reason}`, meta, { documentId: doc!.id, shareId: share?.id ?? null });
      throw new Error("unreachable");
    }
    // A recipient opening their own share is the "view"; administrators are logged separately.
    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + VIEW_TOKEN_TTL_MS);
    const viewerEmployeeId = decision.via === "RECIPIENT" ? share!.recipientEmployeeId : user.employeeId;
    await execute(
      `INSERT INTO secure_document_view_sessions (tokenHash, documentId, shareId, userId, employeeId, canDownload, canPrint, expiresAt, ip, userAgent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [sha256(token), doc!.id, decision.via === "RECIPIENT" ? share!.id : null, user.id, viewerEmployeeId, decision.canDownload, decision.canPrint, expiresAt, meta.ip, meta.userAgent?.slice(0, 255) ?? null],
    );
    if (decision.via === "RECIPIENT") {
      await execute(
        "UPDATE secure_document_shares SET viewCount = viewCount + 1, firstViewedAt = COALESCE(firstViewedAt, NOW(3)), lastViewedAt = NOW(3) WHERE id = ?",
        [share!.id],
      );
    }
    await this.log({ documentId: doc!.id, shareId: share?.id ?? null, userId: user.id, employeeId: viewerEmployeeId, action: "VIEW_START", detail: `via ${decision.via}`, meta });
    void recordAuditEvent({
      eventType: "SECURE_DOCUMENT_VIEWED",
      description: `${user.name} opened "${doc!.title}" (${decision.via.toLowerCase()})`,
      employeeId: viewerEmployeeId,
      entity: "secure_document",
      entityId: doc!.id,
    }).catch(() => undefined);
    const employee = user.employeeId ? await queryOne<{ employeeCode: string }>("SELECT employeeCode FROM employees WHERE id = ?", [user.employeeId]) : null;
    return {
      token,
      expiresAt,
      document: { title: doc!.title, kind: doc!.kind, category: doc!.category, periodLabel: doc!.periodLabel, size: doc!.size },
      canDownload: decision.canDownload,
      canPrint: decision.canPrint,
      via: decision.via,
      watermark: watermarkText({ name: user.name, employeeCode: employee?.employeeCode ?? null, at: new Date() }),
    };
  }

  private async session(user: SessionUser, token: string, meta: RequestMeta) {
    if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) await this.deny(user, "malformed view token", meta);
    const s = await queryOne<{ id: number; documentId: number; shareId: number | null; userId: number; employeeId: number | null; canDownload: number; canPrint: number; expiresAt: Date; startedAt: Date; lastSeenAt: Date; endedAt: Date | null }>(
      "SELECT * FROM secure_document_view_sessions WHERE tokenHash = ?",
      [sha256(token)],
    );
    // Tokens are bound to the account that opened them: a copied link is useless to anyone else.
    if (!s || s.userId !== user.id) await this.deny(user, "view token not valid for this user", meta);
    if (s!.expiresAt.getTime() <= Date.now()) await this.deny(user, "view token expired", meta, { documentId: s!.documentId, shareId: s!.shareId });
    if (s!.shareId) {
      // Re-check the share on every request: a revocation takes effect immediately.
      const share = await queryOne<ShareRow>("SELECT * FROM secure_document_shares WHERE id = ?", [s!.shareId]);
      const doc = await queryOne<DocRow>("SELECT * FROM secure_documents WHERE id = ?", [s!.documentId]);
      const decision = share && doc ? decideShareAccess(viewerOf(user), share, doc) : ({ allowed: false, reason: "NOT_RECIPIENT" } as const);
      if (!decision.allowed) await this.deny(user, `share no longer valid: ${decision.reason}`, meta, { documentId: s!.documentId, shareId: s!.shareId });
    }
    return s!;
  }

  /** Returns the watermarked rendition for an open view session. */
  async content(user: SessionUser, token: string, opts: { download: boolean }, meta: RequestMeta) {
    const s = await this.session(user, token, meta);
    const doc = await queryOne<DocRow>("SELECT * FROM secure_documents WHERE id = ?", [s.documentId]);
    if (!doc) throw new HttpError(404, "Document not found");
    if (opts.download && !s.canDownload) {
      await this.deny(user, "download not permitted for this share", meta, { documentId: doc.id, shareId: s.shareId });
    }
    const { buffer } = await readStoredFile(doc.filePath);
    const employee = user.employeeId ? await queryOne<{ employeeCode: string }>("SELECT employeeCode FROM employees WHERE id = ?", [user.employeeId]) : null;
    const stamp = { name: user.name, employeeCode: employee?.employeeCode ?? null, at: new Date() };
    if (opts.download) {
      await this.log({ documentId: doc.id, shareId: s.shareId, userId: user.id, employeeId: s.employeeId, action: "DOWNLOAD", meta });
      void recordAuditEvent({ eventType: "SECURE_DOCUMENT_DOWNLOADED", description: `${user.name} downloaded "${doc.title}"`, entity: "secure_document", entityId: doc.id }).catch(() => undefined);
    }
    if (doc.kind === "PDF") {
      const { bytes, pageCount } = await watermarkPdf(buffer, stamp);
      return { type: "pdf" as const, bytes, pageCount, fileName: this.safeName(doc, "pdf") };
    }
    if (doc.kind === "IMAGE") {
      return { type: "image" as const, bytes: await watermarkImage(buffer, stamp), fileName: this.safeName(doc, "jpg") };
    }
    if (opts.download) {
      // Downloads of spreadsheets are only possible for shares that allow it; the original workbook is sent.
      const ext = doc.mimeType === "text/csv" ? "csv" : "xlsx";
      return { type: "file" as const, bytes: buffer, mime: doc.mimeType, fileName: this.safeName(doc, ext) };
    }
    return { type: "sheet" as const, preview: await sheetPreview(buffer, doc.mimeType) };
  }

  /** Records viewing time; `ended` closes the session. Also used to log blocked print/copy attempts. */
  async heartbeat(user: SessionUser, token: string, body: { seconds?: unknown; ended?: unknown; event?: unknown }, meta: RequestMeta) {
    const s = await this.session(user, token, meta).catch(async (error) => {
      // A closing beacon after expiry is normal; do not count it as an attack.
      if (body.ended) return null;
      throw error;
    });
    if (!s) return { ok: true, expiresAt: null };
    const seconds = clampHeartbeatSeconds(body.seconds, Date.now() - s.lastSeenAt.getTime());
    const ended = body.ended === true;
    const cap = s.startedAt.getTime() + VIEW_SESSION_MAX_MS;
    const expiresAt = ended ? new Date() : new Date(Math.min(Date.now() + VIEW_TOKEN_TTL_MS, cap));
    await execute(
      "UPDATE secure_document_view_sessions SET seconds = seconds + ?, lastSeenAt = NOW(3), expiresAt = ?, endedAt = IF(?, NOW(3), endedAt) WHERE id = ?",
      [seconds, expiresAt, ended, s.id],
    );
    if (s.shareId && seconds > 0) {
      await execute("UPDATE secure_document_shares SET totalViewSeconds = totalViewSeconds + ? WHERE id = ?", [seconds, s.shareId]);
    }
    const event = typeof body.event === "string" ? body.event.slice(0, 30) : null;
    if (event && ["PRINT_BLOCKED", "COPY_BLOCKED", "SAVE_BLOCKED", "PRINT"].includes(event)) {
      await this.log({ documentId: s.documentId, shareId: s.shareId, userId: user.id, employeeId: s.employeeId, action: event, result: event === "PRINT" ? "SUCCESS" : "DENIED", meta });
    }
    if (ended) {
      const total = await queryOne<{ seconds: number }>("SELECT seconds FROM secure_document_view_sessions WHERE id = ?", [s.id]);
      await this.log({ documentId: s.documentId, shareId: s.shareId, userId: user.id, employeeId: s.employeeId, action: "VIEW_END", durationSeconds: Number(total?.seconds ?? 0), meta });
    }
    return { ok: true, expiresAt };
  }

  private safeName(doc: DocRow, ext: string) {
    return `${doc.title.replace(/[^a-zA-Z0-9-_ ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "document"}.${ext}`;
  }
}

export const secureDocumentService = new SecureDocumentService();
export type { DocumentCategory };
