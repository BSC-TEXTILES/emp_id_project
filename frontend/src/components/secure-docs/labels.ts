/** Client-side labels; the server is the authority on valid values (backend/lib/secure-docs/policy.ts). */
export const CATEGORY_LABEL: Record<string, string> = {
  PAYSLIP: "Payslip",
  SALARY: "Salary document",
  BANK: "Bank document",
  PF: "PF document",
  ESI: "ESI document",
  CERTIFICATE: "Certificate",
  APPOINTMENT_LETTER: "Appointment letter",
  HR: "HR document",
  STORE_REPORT: "Store report",
  OTHER: "Other",
};

export const ACCESS_OPTIONS = [
  { value: "VIEW_ONLY", label: "View only", hint: "Opens in the secure viewer; no download, print or copy" },
  { value: "VIEW_DOWNLOAD", label: "View & download", hint: "Can download a watermarked copy" },
  { value: "VIEW_DOWNLOAD_PRINT", label: "View, download & print", hint: "Can also print" },
] as const;

export const ACTION_LABEL: Record<string, string> = {
  UPLOAD: "Uploaded",
  SHARE: "Shared",
  VIEW_START: "Opened",
  VIEW_END: "Closed viewer",
  DOWNLOAD: "Downloaded",
  PRINT: "Printed",
  PRINT_BLOCKED: "Print blocked",
  SAVE_BLOCKED: "Save blocked",
  COPY_BLOCKED: "Copy blocked",
  REVOKE: "Access revoked",
  RESTORE: "Access restored",
  PERMISSION_CHANGE: "Access changed",
  ARCHIVE: "Archived",
  ACCESS: "Access attempt",
};
