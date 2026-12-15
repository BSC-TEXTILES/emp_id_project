/**
 * Access rules for secure documents. Pure functions: the service loads the
 * rows, these decide. Kept separate so every rule is unit tested.
 *
 * Who may open a document's content:
 *   1. The recipient of an active share (not revoked, not expired, document
 *      not archived): recipient user, or the user linked to the recipient
 *      employee. Download/print follow the share's access level.
 *   2. A holder of `secure_docs.manage` (explicitly authorised administrator).
 *      Download/print follow their own `secure_docs.download` / `.print`.
 *   3. The user who uploaded the document (they already hold the original).
 * Everyone else is refused, and refusals answer 404 so that probing document
 * or share IDs reveals nothing.
 */

export const ACCESS_LEVELS = ["VIEW_ONLY", "VIEW_DOWNLOAD", "VIEW_DOWNLOAD_PRINT"] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export const DOCUMENT_CATEGORIES = [
  { code: "PAYSLIP", label: "Salary slip / Payslip" },
  { code: "SALARY", label: "Salary document" },
  { code: "BANK", label: "Bank document" },
  { code: "PF", label: "PF document" },
  { code: "ESI", label: "ESI document" },
  { code: "CERTIFICATE", label: "Employee certificate" },
  { code: "APPOINTMENT_LETTER", label: "Appointment letter" },
  { code: "HR", label: "HR document" },
  { code: "STORE_REPORT", label: "Store report" },
  { code: "OTHER", label: "Other" },
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number]["code"];

export function isCategory(value: unknown): value is DocumentCategory {
  return DOCUMENT_CATEGORIES.some((c) => c.code === value);
}

export function isAccessLevel(value: unknown): value is AccessLevel {
  return ACCESS_LEVELS.includes(value as AccessLevel);
}

export type Viewer = { id: number; employeeId: number | null; permissions: string[] };

export type ShareState = {
  recipientUserId: number | null;
  recipientEmployeeId: number | null;
  accessLevel: AccessLevel;
  expiresAt: Date | null;
  revokedAt: Date | null;
};

export type DocState = { uploadedById: number; archivedAt: Date | null };

export type AccessDecision =
  | { allowed: true; via: "RECIPIENT" | "ADMIN" | "UPLOADER"; canDownload: boolean; canPrint: boolean }
  | { allowed: false; reason: "NOT_RECIPIENT" | "REVOKED" | "EXPIRED" | "ARCHIVED" | "NO_PERMISSION" };

export function isShareRecipient(share: Pick<ShareState, "recipientUserId" | "recipientEmployeeId">, viewer: Viewer): boolean {
  if (share.recipientUserId != null && share.recipientUserId === viewer.id) return true;
  return share.recipientEmployeeId != null && viewer.employeeId != null && share.recipientEmployeeId === viewer.employeeId;
}

export function shareIsActive(share: Pick<ShareState, "expiresAt" | "revokedAt">, now = new Date()): "ACTIVE" | "REVOKED" | "EXPIRED" {
  if (share.revokedAt) return "REVOKED";
  if (share.expiresAt && share.expiresAt.getTime() <= now.getTime()) return "EXPIRED";
  return "ACTIVE";
}

function adminDecision(viewer: Viewer, doc: DocState): AccessDecision | null {
  const has = (k: string) => viewer.permissions.includes(k);
  if (has("secure_docs.manage")) {
    return { allowed: true, via: "ADMIN", canDownload: has("secure_docs.download"), canPrint: has("secure_docs.print") };
  }
  if (doc.uploadedById === viewer.id && has("secure_docs.upload")) {
    return { allowed: true, via: "UPLOADER", canDownload: has("secure_docs.download"), canPrint: has("secure_docs.print") };
  }
  return null;
}

/** Decides access when the viewer opens a document through a share link. */
export function decideShareAccess(viewer: Viewer, share: ShareState, doc: DocState, now = new Date()): AccessDecision {
  if (doc.archivedAt) return { allowed: false, reason: "ARCHIVED" };
  if (isShareRecipient(share, viewer)) {
    const state = shareIsActive(share, now);
    if (state === "REVOKED") return { allowed: false, reason: "REVOKED" };
    if (state === "EXPIRED") return { allowed: false, reason: "EXPIRED" };
    return {
      allowed: true,
      via: "RECIPIENT",
      canDownload: share.accessLevel !== "VIEW_ONLY",
      canPrint: share.accessLevel === "VIEW_DOWNLOAD_PRINT",
    };
  }
  return adminDecision(viewer, doc) ?? { allowed: false, reason: "NOT_RECIPIENT" };
}

/** Decides access when an administrator opens a document directly (no share). */
export function decideDirectAccess(viewer: Viewer, doc: DocState): AccessDecision {
  if (doc.archivedAt && !viewer.permissions.includes("secure_docs.manage")) return { allowed: false, reason: "ARCHIVED" };
  return adminDecision(viewer, doc) ?? { allowed: false, reason: "NO_PERMISSION" };
}

/** File types the secure viewer can render without handing out the original. */
export const SECURE_DOC_TYPES: Record<string, "PDF" | "SHEET" | "IMAGE"> = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "SHEET",
  "text/csv": "SHEET",
  "image/jpeg": "IMAGE",
  "image/png": "IMAGE",
  "image/webp": "IMAGE",
};

/** Identifies the real file type from its bytes (never trusts the browser's MIME type). */
export function sniffSecureDocType(buffer: Buffer, fileName: string): string | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  const lower = fileName.toLowerCase();
  // XLSX is a ZIP container (PK\x03\x04).
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04 && lower.endsWith(".xlsx")) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  if (lower.endsWith(".csv")) {
    // Plain text only: reject binary content renamed to .csv.
    const sample = buffer.subarray(0, 4096);
    if (!sample.includes(0)) return "text/csv";
  }
  return null;
}

/** Seconds of viewing to credit for one heartbeat (never trusts large client values). */
export function clampHeartbeatSeconds(value: unknown, sinceLastSeenMs: number): number {
  const reported = Math.floor(Number(value) || 0);
  const ceiling = Math.ceil(sinceLastSeenMs / 1000) + 5;
  return Math.max(0, Math.min(reported, ceiling, 300));
}
