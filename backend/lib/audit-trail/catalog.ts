/**
 * Event catalogue: how each recorded event type is classified, labelled and,
 * where relevant, mapped onto the employee ID card lifecycle diagram.
 * Client-safe (no database imports): the UI uses it for labels and diagram nodes.
 */

export const AUDIT_CATEGORIES = [
  "AUTH",
  "REGISTRATION",
  "HR_VERIFICATION",
  "MANAGEMENT_APPROVAL",
  "ID_CARD",
  "EMPLOYEE",
  "DOCUMENT",
  "EXPORT",
  "IMPORT",
  "SEARCH",
  "ADMIN",
  "SECURITY",
  "LOCATION",
  "AUDIT",
  "OTHER",
] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export const AUDIT_RESULTS = ["SUCCESS", "FAILED", "DENIED", "PARTIAL", "PENDING"] as const;
export type AuditResult = (typeof AUDIT_RESULTS)[number];

export const LOCATION_CAPTURE_STATUSES = [
  "NOT_REQUESTED",
  "GRANTED",
  "PERMISSION_DENIED",
  "UNAVAILABLE",
  "TIMEOUT",
  "UNSUPPORTED",
] as const;
export type LocationCaptureStatus = (typeof LOCATION_CAPTURE_STATUSES)[number];

export const LOCATION_STATUS_LABELS: Record<LocationCaptureStatus, string> = {
  NOT_REQUESTED: "Not requested",
  GRANTED: "Captured with permission",
  PERMISSION_DENIED: "Location permission denied",
  UNAVAILABLE: "Location unavailable",
  TIMEOUT: "Location request timed out",
  UNSUPPORTED: "Browser does not support location",
};

/** Lifecycle diagram nodes, in display order. */
export const LIFECYCLE_STEPS = [
  { key: "REGISTRATION_INITIATED", label: "Registration initiated", stage: "REGISTRATION" },
  { key: "DETAILS_SUBMITTED", label: "Employee details submitted", stage: "REGISTRATION" },
  { key: "HR_VERIFICATION", label: "HR verification", stage: "HR_VERIFICATION" },
  { key: "CORRECTION_REQUIRED", label: "Correction required", stage: "HR_VERIFICATION", branch: true },
  { key: "DETAILS_UPDATED", label: "Employee details updated", stage: "REGISTRATION", branch: true },
  { key: "RESUBMITTED", label: "Resubmitted to HR", stage: "REGISTRATION", branch: true },
  { key: "HR_APPROVAL", label: "HR approval", stage: "HR_VERIFICATION" },
  { key: "MANAGEMENT_APPROVAL", label: "Management approval", stage: "MANAGEMENT_APPROVAL" },
  { key: "ID_CARD_GENERATION", label: "ID card generation", stage: "ID_CARD" },
  { key: "QR_CODE_GENERATION", label: "QR code generation", stage: "ID_CARD" },
  { key: "ID_CARD_PREVIEW", label: "ID card preview", stage: "ID_CARD" },
  { key: "ID_CARD_DOWNLOAD_PRINT", label: "ID card download / print", stage: "ID_CARD" },
  { key: "ID_CARD_ISSUED", label: "ID card issued", stage: "COMPLETION" },
  { key: "COMPLETED", label: "Completed", stage: "COMPLETION" },
] as const;
export type LifecycleStepKey = (typeof LIFECYCLE_STEPS)[number]["key"];

/** DONE = green, REJECTED = red, ACTION_REQUIRED/IN_PROGRESS = amber. */
export type StepStatus = "DONE" | "IN_PROGRESS" | "ACTION_REQUIRED" | "REJECTED";

type EventDef = {
  category: AuditCategory;
  label: string;
  /** Lifecycle step this event moves, with the status it gives that step. */
  step?: LifecycleStepKey;
  stepStatus?: StepStatus;
  /** Sensitive events ask the browser for location (with consent) and raise alerts. */
  sensitive?: boolean;
};

export const EVENT_TYPES: Record<string, EventDef> = {
  // Authentication & session
  LOGIN: { category: "AUTH", label: "Login" },
  LOGOUT: { category: "AUTH", label: "Logout" },
  LOGIN_FAILED: { category: "SECURITY", label: "Failed login" },
  SESSION_EXPIRED: { category: "AUTH", label: "Session expired" },
  TOKEN_REUSE_DETECTED: { category: "SECURITY", label: "Refresh token reuse detected", sensitive: true },
  PASSWORD_RESET: { category: "SECURITY", label: "Password reset", sensitive: true },
  PASSWORD_CHANGED: { category: "SECURITY", label: "Password changed" },
  ACCESS_DENIED: { category: "SECURITY", label: "Access denied" },

  // Stage 1 – registration
  REGISTRATION_FORM_OPENED: { category: "REGISTRATION", label: "Registration initiated", step: "REGISTRATION_INITIATED", stepStatus: "DONE" },
  REGISTRATION_SUBMITTED: { category: "REGISTRATION", label: "Registration submitted", step: "DETAILS_SUBMITTED", stepStatus: "DONE", sensitive: true },
  REGISTRATION_PHOTO_UPLOADED: { category: "REGISTRATION", label: "Employee photograph uploaded" },
  REGISTRATION_DOCUMENT_UPLOADED: { category: "REGISTRATION", label: "Registration document uploaded" },
  REGISTRATION_SUBMIT_FAILED: { category: "REGISTRATION", label: "Registration submission failed" },
  REGISTRATION_UPDATED: { category: "REGISTRATION", label: "Employee details updated", step: "DETAILS_UPDATED", stepStatus: "DONE" },
  REGISTRATION_RESUBMITTED: { category: "REGISTRATION", label: "Registration resubmitted", step: "RESUBMITTED", stepStatus: "DONE" },
  REGISTRATION_RESTORED: { category: "REGISTRATION", label: "Registration reconsidered", step: "RESUBMITTED", stepStatus: "DONE" },
  REGISTRATION_DELETED: { category: "REGISTRATION", label: "Registration deleted", sensitive: true },

  // Stage 2 – HR verification
  REGISTRATION_VIEWED: { category: "HR_VERIFICATION", label: "HR opened registration", step: "HR_VERIFICATION", stepStatus: "IN_PROGRESS" },
  REGISTRATION_CORRECTION: { category: "HR_VERIFICATION", label: "HR requested corrections", step: "CORRECTION_REQUIRED", stepStatus: "ACTION_REQUIRED" },
  REGISTRATION_REJECT: { category: "HR_VERIFICATION", label: "HR rejected registration", step: "HR_APPROVAL", stepStatus: "REJECTED", sensitive: true },
  REGISTRATION_APPROVED: { category: "HR_VERIFICATION", label: "HR approved registration", step: "HR_APPROVAL", stepStatus: "DONE", sensitive: true },
  HR_VERIFICATION_COMPLETED: { category: "HR_VERIFICATION", label: "HR verification completed", step: "HR_VERIFICATION", stepStatus: "DONE" },
  EMPLOYEE_CREATED: { category: "EMPLOYEE", label: "Employee record created" },
  CANDIDATE_APPROVED: { category: "HR_VERIFICATION", label: "HR approved candidate (job application)", step: "HR_APPROVAL", stepStatus: "DONE", sensitive: true },

  // Stage 3 – management approval
  MANAGEMENT_APPROVED: { category: "MANAGEMENT_APPROVAL", label: "Management approved", step: "MANAGEMENT_APPROVAL", stepStatus: "DONE", sensitive: true },
  MANAGEMENT_REJECTED: { category: "MANAGEMENT_APPROVAL", label: "Management rejected", step: "MANAGEMENT_APPROVAL", stepStatus: "REJECTED", sensitive: true },
  MANAGEMENT_CHANGES_REQUESTED: { category: "MANAGEMENT_APPROVAL", label: "Management requested changes", step: "MANAGEMENT_APPROVAL", stepStatus: "ACTION_REQUIRED" },

  // Stage 4 – ID card
  ID_CARD_GENERATED: { category: "ID_CARD", label: "ID card generated", step: "ID_CARD_GENERATION", stepStatus: "DONE" },
  ID_CARD_GENERATION_FAILED: { category: "ID_CARD", label: "ID card generation failed", step: "ID_CARD_GENERATION", stepStatus: "REJECTED" },
  QR_GENERATED: { category: "ID_CARD", label: "QR code generated", step: "QR_CODE_GENERATION", stepStatus: "DONE" },
  QR_REGENERATED: { category: "ID_CARD", label: "QR code regenerated (card regenerated)", step: "QR_CODE_GENERATION", stepStatus: "DONE" },
  QR_GENERATED_BULK: { category: "ID_CARD", label: "QR codes generated in bulk" },
  QR_BULK_GENERATED: { category: "ID_CARD", label: "QR codes generated in bulk" },
  QR_REVOKED: { category: "ID_CARD", label: "Old card deactivated (QR revoked)", sensitive: true },
  QR_REACTIVATED: { category: "ID_CARD", label: "QR code reactivated", sensitive: true },
  ID_CARD_BULK_GENERATED: { category: "ID_CARD", label: "ID cards generated in bulk" },
  ID_CARD_PREVIEWED: { category: "ID_CARD", label: "ID card preview opened", step: "ID_CARD_PREVIEW", stepStatus: "DONE" },
  ID_CARD_DOWNLOADED: { category: "ID_CARD", label: "ID card downloaded", step: "ID_CARD_DOWNLOAD_PRINT", stepStatus: "DONE" },
  ID_CARD_DOWNLOAD_FAILED: { category: "ID_CARD", label: "ID card download failed" },
  ID_CARD_PRINTED: { category: "ID_CARD", label: "ID card printed", step: "ID_CARD_DOWNLOAD_PRINT", stepStatus: "DONE" },
  ID_CARD_REPRINTED: { category: "ID_CARD", label: "ID card reprinted", step: "ID_CARD_DOWNLOAD_PRINT", stepStatus: "DONE" },

  // Stage 5 – completion
  ID_CARD_ISSUED: { category: "ID_CARD", label: "ID card issued", step: "ID_CARD_ISSUED", stepStatus: "DONE", sensitive: true },
  ID_CARD_ACKNOWLEDGED: { category: "ID_CARD", label: "Employee acknowledged receipt" },
  ID_CARD_REPLACEMENT_REQUESTED: { category: "ID_CARD", label: "Replacement card requested" },
  ID_CARD_DEACTIVATED: { category: "ID_CARD", label: "Old card deactivated", sensitive: true },

  // Employee records
  EMPLOYEE_VIEWED: { category: "EMPLOYEE", label: "Employee profile viewed" },
  EMPLOYEE_UPDATED: { category: "EMPLOYEE", label: "Employee profile edited" },
  EMPLOYEE_STATUS_CHANGED: { category: "EMPLOYEE", label: "Employee status changed" },
  EMPLOYEE_TRANSFERRED: { category: "EMPLOYEE", label: "Location changed", sensitive: true },
  EMPLOYEE_DELETED: { category: "EMPLOYEE", label: "Employee record deleted", sensitive: true },
  EMPLOYEE_RESTORED: { category: "EMPLOYEE", label: "Employee record restored" },
  EMPLOYEE_PHOTO_UPDATED: { category: "EMPLOYEE", label: "Photograph uploaded" },
  PHOTO_UPDATED: { category: "EMPLOYEE", label: "Photograph uploaded" },
  SENSITIVE_DATA_VIEWED: { category: "SECURITY", label: "Sensitive data viewed", sensitive: true },

  // Documents
  DOCUMENT_UPLOADED: { category: "DOCUMENT", label: "Document uploaded" },
  DOCUMENT_DOWNLOADED: { category: "DOCUMENT", label: "Document downloaded" },
  DOCUMENT_DELETED: { category: "DOCUMENT", label: "Document deleted", sensitive: true },
  DOCUMENT_VERIFICATION: { category: "DOCUMENT", label: "Document verified" },
  SECURE_DOCUMENT_UPLOADED: { category: "DOCUMENT", label: "Secure document uploaded" },
  SECURE_DOCUMENT_SHARED: { category: "DOCUMENT", label: "Document shared with employee", sensitive: true },
  SECURE_DOCUMENT_VIEWED: { category: "DOCUMENT", label: "Secure document opened" },
  SECURE_DOCUMENT_DOWNLOADED: { category: "DOCUMENT", label: "Secure document downloaded", sensitive: true },
  SECURE_DOCUMENT_SHARE_REVOKED: { category: "DOCUMENT", label: "Document access revoked", sensitive: true },
  SECURE_DOCUMENT_SHARE_UPDATED: { category: "DOCUMENT", label: "Document access changed", sensitive: true },
  SECURE_DOCUMENT_ARCHIVED: { category: "DOCUMENT", label: "Secure document archived", sensitive: true },
  SECURE_DOCUMENT_ACCESS_DENIED: { category: "SECURITY", label: "Unauthorised document access attempt", sensitive: true },
  MASTER_IMPORT_PREVIEWED: { category: "IMPORT", label: "Master data import uploaded for review" },
  MASTER_IMPORT_COMMITTED: { category: "IMPORT", label: "Master data import committed", sensitive: true },
  MASTER_IMPORT_ROLLED_BACK: { category: "IMPORT", label: "Master data import rolled back", sensitive: true },
  EMAIL_RETRIED: { category: "ADMIN", label: "Email retry requested" },

  // Exports / imports / reports
  EXPORT_INITIATED: { category: "EXPORT", label: "Export initiated" },
  EXPORT_GENERATED: { category: "EXPORT", label: "Export file generated", sensitive: true },
  EXPORT_DELIVERED: { category: "EXPORT", label: "Export file delivered" },
  EXPORT_FAILED: { category: "EXPORT", label: "Export failed" },
  REPORT_EXPORTED: { category: "EXPORT", label: "Report exported" },
  AUDIT_REPORT_EXPORTED: { category: "EXPORT", label: "Audit report exported", sensitive: true },
  IMPORT_STARTED: { category: "IMPORT", label: "Import started" },
  IMPORT_COMPLETED: { category: "IMPORT", label: "Import completed" },
  IMPORT_FAILED: { category: "IMPORT", label: "Import failed" },
  EMPLOYEES_CSV_IMPORT: { category: "IMPORT", label: "Employee import" },
  LOAN_EXCEL_IMPORT: { category: "IMPORT", label: "Loan Excel import" },
  LUNCH_IMPORT_PREVIEWED: { category: "IMPORT", label: "Lunch amount sheet uploaded for review" },
  LUNCH_IMPORT_COMMITTED: { category: "IMPORT", label: "Lunch amount import committed", sensitive: true },
  LUNCH_IMPORT_DISCARDED: { category: "IMPORT", label: "Lunch amount import discarded" },
  LUNCH_IMPORT_FAILED: { category: "IMPORT", label: "Lunch amount import failed" },
  LUNCH_RECORD_CREATED: { category: "OTHER", label: "Lunch amount record added" },
  LUNCH_RECORD_UPDATED: { category: "OTHER", label: "Lunch amount record changed", sensitive: true },
  LUNCH_RECORD_DELETED: { category: "OTHER", label: "Lunch amount record deleted", sensitive: true },
  LUNCH_SETTINGS_UPDATED: { category: "ADMIN", label: "Lunch amount settings changed", sensitive: true },
  LUNCH_REPORT_EXPORTED: { category: "EXPORT", label: "Lunch amount report exported", sensitive: true },
  ATTENDANCE_CHECK_IN: { category: "EMPLOYEE", label: "Employee checked in (ID card scan)" },
  ATTENDANCE_CHECK_OUT: { category: "EMPLOYEE", label: "Employee checked out (ID card scan)" },
  ATTENDANCE_SCAN_REFUSED: { category: "SECURITY", label: "Employee scan refused" },
  ATTENDANCE_ADMIN_CHECK_OUT: { category: "EMPLOYEE", label: "Open check-in closed by administrator", sensitive: true },
  ATTENDANCE_STATUS_CHANGED: { category: "EMPLOYEE", label: "Employee working status changed", sensitive: true },
  ATTENDANCE_SETTINGS_UPDATED: { category: "ADMIN", label: "Attendance settings changed", sensitive: true },
  ATTENDANCE_REPORT_EXPORTED: { category: "EXPORT", label: "Attendance report exported", sensitive: true },

  // Search / filter
  SEARCH_PERFORMED: { category: "SEARCH", label: "Search" },
  FILTER_APPLIED: { category: "SEARCH", label: "Filter applied" },

  // Administration
  USER_CREATED: { category: "ADMIN", label: "User created", sensitive: true },
  USER_ACTIVATED: { category: "ADMIN", label: "User activated" },
  USER_DEACTIVATED: { category: "ADMIN", label: "User deactivated" },
  USER_ACCESS_CHANGED: { category: "ADMIN", label: "Permission change", sensitive: true },
  USER_ROLE_CHANGED: { category: "ADMIN", label: "Role change", sensitive: true },
  DATA_SCOPE_CHANGED: { category: "ADMIN", label: "Data scope change", sensitive: true },
  ROLE_CREATED: { category: "ADMIN", label: "Role created" },
  ROLE_UPDATED: { category: "ADMIN", label: "Role permissions changed", sensitive: true },
  ROLE_DELETED: { category: "ADMIN", label: "Role deleted", sensitive: true },
  SETTINGS_UPDATED: { category: "ADMIN", label: "Settings changed", sensitive: true },
  ID_CARD_SETTINGS_UPDATED: { category: "ADMIN", label: "ID card / public profile settings changed", sensitive: true },
  SOCIAL_LINK_CREATED: { category: "ADMIN", label: "Official social account added" },
  SOCIAL_LINK_UPDATED: { category: "ADMIN", label: "Official social account changed" },
  SOCIAL_LINK_DELETED: { category: "ADMIN", label: "Official social account removed" },
  STORE_SETTINGS_UPDATED: { category: "ADMIN", label: "Store address / map settings changed" },

  // Location consent
  LOCATION_CAPTURED: { category: "LOCATION", label: "Location captured with permission" },
  LOCATION_PERMISSION_DENIED: { category: "LOCATION", label: "Location permission denied" },
  LOCATION_UNAVAILABLE: { category: "LOCATION", label: "Location unavailable" },

  // Audit system itself
  AUDIT_INTEGRITY_VERIFIED: { category: "AUDIT", label: "Audit integrity verified" },
  AUDIT_TAMPER_DETECTED: { category: "SECURITY", label: "Audit tampering detected", sensitive: true },
  AUDIT_LOG_VIEWED: { category: "AUDIT", label: "Audit log viewed" },
  OPERATION_FAILED: { category: "OTHER", label: "Operation failed" },
  DELETE_DENIED: { category: "SECURITY", label: "Delete denied" },
  EMPLOYEE_ANONYMIZED: { category: "EMPLOYEE", label: "Employee record anonymised", sensitive: true },
};

export function describeEventType(eventType: string): EventDef {
  const known = EVENT_TYPES[eventType];
  if (known) return known;
  // Fallback classification for event names not catalogued above.
  const t = eventType.toUpperCase();
  const category: AuditCategory = t.startsWith("LOGIN") || t.startsWith("LOGOUT")
    ? "AUTH"
    : t.includes("EXPORT")
      ? "EXPORT"
      : t.includes("IMPORT")
        ? "IMPORT"
        : t.startsWith("REGISTRATION")
          ? "REGISTRATION"
          : t.startsWith("EMPLOYEE") || t.startsWith("DEPARTMENT")
            ? "EMPLOYEE"
            : t.startsWith("DOCUMENT")
              ? "DOCUMENT"
              : t.startsWith("QR") || t.startsWith("ID_CARD")
                ? "ID_CARD"
                : /^(USER|ROLE|TEAM|MASTER|ORG_|SETTINGS|DATA_SCOPE)/.test(t)
                  ? "ADMIN"
                  : t.includes("DENIED") || t.includes("TOKEN")
                    ? "SECURITY"
                    : "OTHER";
  const label = t
    .toLowerCase()
    .split("_")
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
  return { category, label };
}

/** Event types a signed-in browser may report itself (recorded server-side with the session user). */
export const CLIENT_REPORTABLE_EVENTS = [
  "REGISTRATION_FORM_OPENED",
  "ID_CARD_PREVIEWED",
  "FILTER_APPLIED",
] as const;
export type ClientReportableEvent = (typeof CLIENT_REPORTABLE_EVENTS)[number];

/** Management/issue actions available on the lifecycle API. */
export const LIFECYCLE_ACTIONS = {
  MANAGEMENT_APPROVE: { eventType: "MANAGEMENT_APPROVED", permission: "lifecycle.approve" },
  MANAGEMENT_REJECT: { eventType: "MANAGEMENT_REJECTED", permission: "lifecycle.approve" },
  MANAGEMENT_REQUEST_CHANGES: { eventType: "MANAGEMENT_CHANGES_REQUESTED", permission: "lifecycle.approve" },
  PRINT: { eventType: "ID_CARD_PRINTED", permission: "qr.print" },
  ISSUE: { eventType: "ID_CARD_ISSUED", permission: "lifecycle.issue" },
  ACKNOWLEDGE: { eventType: "ID_CARD_ACKNOWLEDGED", permission: "lifecycle.issue" },
  REQUEST_REPLACEMENT: { eventType: "ID_CARD_REPLACEMENT_REQUESTED", permission: "lifecycle.manage" },
  DEACTIVATE_CARD: { eventType: "ID_CARD_DEACTIVATED", permission: "lifecycle.manage" },
} as const;
export type LifecycleAction = keyof typeof LIFECYCLE_ACTIONS;

/** Formats a UTC instant in Asia/Kolkata with seconds, e.g. "11-12-2026 09:15:21.482 IST". */
export function formatIst(value: Date | string | null | undefined, withMillis = false): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const ms = withMillis ? `.${String(d.getUTCMilliseconds()).padStart(3, "0")}` : "";
  return `${get("day")}-${get("month")}-${get("year")} ${get("hour")}:${get("minute")}:${get("second")}${ms} IST`;
}
