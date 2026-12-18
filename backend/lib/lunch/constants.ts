/**
 * Lunch Amount Management: permission keys, field definitions and labels.
 * Client-safe (no database or Node imports): pages and components import it too.
 */

export const LUNCH_PERM = {
  view: "lunch.view",
  create: "lunch.create",
  edit: "lunch.edit",
  import: "lunch.import",
  export: "lunch.export",
  delete: "lunch.delete",
  settings: "lunch.settings",
} as const;

export type LunchPermissions = Record<keyof typeof LUNCH_PERM, boolean>;

export const RECORD_STATUSES = ["PENDING", "PARTIAL", "PAID", "ON_HOLD"] as const;
export type RecordStatus = (typeof RECORD_STATUSES)[number];

export const RECORD_STATUS_LABEL: Record<RecordStatus, string> = {
  PENDING: "Pending",
  PARTIAL: "Partially paid",
  PAID: "Paid",
  ON_HOLD: "On hold",
};

export const ROW_STATUS_LABEL: Record<string, string> = {
  VALID: "Valid (new)",
  INVALID: "Invalid",
  DUPLICATE: "Duplicate in file",
  EXISTING: "Matches existing record",
};

export const IMPORT_STATUS_LABEL: Record<string, string> = {
  PREVIEWED: "Awaiting confirmation",
  COMMITTED: "Imported",
  DISCARDED: "Discarded",
  FAILED: "Failed",
};

/** Spreadsheet columns the importer understands. */
export const IMPORT_FIELDS = [
  "employeeCode",
  "employeeName",
  "location",
  "month",
  "year",
  "lunchAmount",
  "eligibleDays",
  "amountPaid",
  "recordDate",
  "remarks",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  employeeCode: "Employee ID",
  employeeName: "Employee Name",
  location: "Location / Store",
  month: "Month",
  year: "Year",
  lunchAmount: "Lunch Amount",
  eligibleDays: "Eligible Days",
  amountPaid: "Amount Paid",
  recordDate: "Record Date",
  remarks: "Remarks",
};

export const REQUIRED_IMPORT_FIELDS: ImportField[] = ["employeeCode", "lunchAmount"];

export type CustomFieldType = "text" | "number";
export type CustomField = { key: string; label: string; type: CustomFieldType; required: boolean };

export type LunchSettings = {
  maxLunchAmount: number; // rupees
  maxEligibleDays: number;
  importMaxRows: number;
  requireEligibleDays: boolean;
  requireAmountPaid: boolean;
  requireLocationMatch: boolean;
  allowFuturePeriods: boolean;
  dailyRate: number; // rupees, 0 = not used
  customFields: CustomField[];
};

export const DATE_PRESETS = ["today", "yesterday", "last7", "last30", "currentMonth", "previousMonth", "custom"] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

export const DATE_PRESET_LABEL: Record<DatePreset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  last7: "Last 7 days",
  last30: "Last 30 days",
  currentMonth: "Current month",
  previousMonth: "Previous month",
  custom: "Custom date range",
};

export const REPORT_TYPES = ["monthly", "location", "employee", "yearly", "complete"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORT_LABEL: Record<ReportType, string> = {
  monthly: "Monthly Report",
  location: "Location-wise Report",
  employee: "Employee-wise Report",
  yearly: "Year-wise Report",
  complete: "Complete Lunch Amount Report",
};

export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function periodLabel(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1] ?? "?"} ${year}`;
}

/** Status a record gets from its amounts; ON_HOLD is only ever set by a person. */
export function deriveStatus(lunchAmount: number, amountPaid: number | null): Exclude<RecordStatus, "ON_HOLD"> {
  if (amountPaid === null || amountPaid <= 0) return lunchAmount === 0 && amountPaid !== null ? "PAID" : "PENDING";
  return amountPaid >= lunchAmount ? "PAID" : "PARTIAL";
}
