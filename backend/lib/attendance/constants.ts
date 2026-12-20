/**
 * Employee Scan & Attendance: permission keys, statuses, scan results and the
 * working-status rule. Client-safe (no database or Node imports): pages and
 * components import it too.
 */

export const ATT_PERM = {
  view: "attendance.view",
  scan: "attendance.scan",
  status: "attendance.status",
  export: "attendance.export",
  settings: "attendance.settings",
} as const;

/** Employment statuses (employee_statuses master) that block a new check-in. */
export const INACTIVE_STATUS_CODES = ["INACTIVE", "RESIGNED", "TERMINATED"] as const;
export const SUSPENDED_STATUS_CODES = ["SUSPENDED"] as const;
export const PENDING_STATUS_CODES = ["PENDING"] as const;
export const BLOCKED_STATUS_CODES = [...INACTIVE_STATUS_CODES, ...SUSPENDED_STATUS_CODES, ...PENDING_STATUS_CODES, "DISABLED", "TRANSFERRED", "ON_LEAVE"] as const;

/** Statuses an authorised user may set from the attendance and employee status screens. */
export const SETTABLE_STATUS_CODES = ["ACTIVE", "ON_LEAVE", "SUSPENDED", "INACTIVE", "TRANSFERRED", "DISABLED", "RESIGNED", "TERMINATED", "PENDING"] as const;

export const WORKING_STATUSES = [
  "WORKING",
  "CHECKED_OUT",
  "NOT_WORKING",
  "ON_LEAVE",
  "INACTIVE",
  "TRANSFERRED",
  "DISABLED",
] as const;
export type WorkingStatus = (typeof WORKING_STATUSES)[number];

export const WORKING_STATUS_LABEL: Record<WorkingStatus, string> = {
  WORKING: "Working (checked in)",
  CHECKED_OUT: "Checked out",
  NOT_WORKING: "Not working (not checked in)",
  ON_LEAVE: "On leave",
  INACTIVE: "Inactive",
  TRANSFERRED: "Transferred",
  DISABLED: "Disabled",
};

export const WORKING_STATUS_SHORT: Record<WorkingStatus, string> = {
  WORKING: "Working",
  CHECKED_OUT: "Checked out",
  NOT_WORKING: "Not working",
  ON_LEAVE: "On leave",
  INACTIVE: "Inactive",
  TRANSFERRED: "Transferred",
  DISABLED: "Disabled",
};

export const WORKING_STATUS_TONE: Record<WorkingStatus, "green" | "blue" | "amber" | "red" | "slate"> = {
  WORKING: "green",
  CHECKED_OUT: "blue",
  NOT_WORKING: "slate",
  ON_LEAVE: "amber",
  INACTIVE: "red",
  TRANSFERRED: "amber",
  DISABLED: "red",
};

/**
 * Working status from the employment status and today's attendance record.
 * Employment status wins: a disabled employee is never shown as working.
 */
export function deriveWorkingStatus(
  statusCode: string | null | undefined,
  todayStatus: string | null | undefined,
  locationActive = true,
): WorkingStatus {
  const code = (statusCode ?? "").toUpperCase();
  if (code === "DISABLED") return "DISABLED";
  if (code === "TRANSFERRED") return "TRANSFERRED";
  if (code === "ON_LEAVE") return "ON_LEAVE";
  if ((INACTIVE_STATUS_CODES as readonly string[]).includes(code) || code === "SUSPENDED" || code === "PENDING") return "INACTIVE";
  if (!locationActive) return "DISABLED";
  if (todayStatus === "CHECKED_IN") return "WORKING";
  if (todayStatus === "CHECKED_OUT") return "CHECKED_OUT";
  return "NOT_WORKING";
}

export const SCAN_RESULTS = [
  "CHECKED_IN",
  "CHECKED_OUT",
  "ALREADY_CHECKED_IN",
  "ALREADY_CHECKED_OUT",
  "DUPLICATE_SCAN",
  "NOT_CHECKED_IN",
  "INVALID_QR",
  "NOT_FOUND",
  "INACTIVE",
  "SUSPENDED",
  "PENDING",
  "DISABLED",
  "TRANSFERRED",
  "ON_LEAVE",
  "WRONG_STORE",
  "NO_STORE",
  "UNAUTHORIZED",
] as const;
export type ScanResult = (typeof SCAN_RESULTS)[number];

/** Results that recorded attendance. Everything else is a rejected or ignored scan. */
export const ACCEPTED_RESULTS: ScanResult[] = ["CHECKED_IN", "CHECKED_OUT"];
/** Results shown as "invalid / refused scan attempts" in reports. */
export const REJECTED_RESULTS: ScanResult[] = ["INVALID_QR", "NOT_FOUND", "INACTIVE", "SUSPENDED", "PENDING", "DISABLED", "TRANSFERRED", "ON_LEAVE", "WRONG_STORE", "NO_STORE", "UNAUTHORIZED"];

export const SCAN_RESULT_LABEL: Record<ScanResult, string> = {
  CHECKED_IN: "Checked in (Entry)",
  CHECKED_OUT: "Checked out (Exit)",
  ALREADY_CHECKED_IN: "Already checked in",
  ALREADY_CHECKED_OUT: "Already checked out today",
  DUPLICATE_SCAN: "Duplicate scan prevented",
  NOT_CHECKED_IN: "Not checked in today",
  INVALID_QR: "Invalid QR code",
  NOT_FOUND: "Employee not found",
  INACTIVE: "Inactive employee",
  SUSPENDED: "Suspended employee",
  PENDING: "Pending verification",
  DISABLED: "Disabled employee",
  TRANSFERRED: "Transferred employee",
  ON_LEAVE: "Employee on leave",
  WRONG_STORE: "Not assigned to this store",
  NO_STORE: "No store assigned",
  UNAUTHORIZED: "Not authorised",
};

export const SCAN_RESULT_TONE: Record<ScanResult, "green" | "blue" | "amber" | "red" | "slate"> = {
  CHECKED_IN: "green",
  CHECKED_OUT: "blue",
  ALREADY_CHECKED_IN: "amber",
  ALREADY_CHECKED_OUT: "amber",
  DUPLICATE_SCAN: "amber",
  NOT_CHECKED_IN: "amber",
  INVALID_QR: "red",
  NOT_FOUND: "red",
  INACTIVE: "red",
  SUSPENDED: "red",
  PENDING: "amber",
  DISABLED: "red",
  TRANSFERRED: "amber",
  ON_LEAVE: "amber",
  WRONG_STORE: "red",
  NO_STORE: "amber",
  UNAUTHORIZED: "red",
};

export const NOTIFICATION_TYPES = {
  invalidQr: "ATTENDANCE_INVALID_QR",
  inactive: "ATTENDANCE_INACTIVE_SCAN",
  disabled: "ATTENDANCE_DISABLED_SCAN",
  wrongStore: "ATTENDANCE_WRONG_STORE",
  statusChanged: "ATTENDANCE_STATUS_CHANGED",
  transferred: "ATTENDANCE_TRANSFERRED",
  markedInactive: "ATTENDANCE_MARKED_INACTIVE",
  missedCheckIn: "ATTENDANCE_MISSED_CHECK_IN",
} as const;

export const NOTIFICATION_TYPE_LABEL: Record<string, string> = {
  ATTENDANCE_INVALID_QR: "Invalid QR scanned",
  ATTENDANCE_INACTIVE_SCAN: "Inactive employee scanned",
  ATTENDANCE_DISABLED_SCAN: "Disabled employee tried to check in",
  ATTENDANCE_WRONG_STORE: "Employee not assigned to store",
  ATTENDANCE_STATUS_CHANGED: "Working status changed",
  ATTENDANCE_TRANSFERRED: "Employee transferred",
  ATTENDANCE_MARKED_INACTIVE: "Employee marked inactive",
  ATTENDANCE_MISSED_CHECK_IN: "Missed check-in",
};

export const REPORT_TYPES = ["daily", "employee", "store", "working", "inactive", "invalid", "status"] as const;
export type AttendanceReportType = (typeof REPORT_TYPES)[number];

export const REPORT_LABEL: Record<AttendanceReportType, string> = {
  daily: "Daily Employee Attendance",
  employee: "Employee-wise Scan History",
  store: "Store-wise Attendance",
  working: "Working and Non-working Employees",
  inactive: "Inactive and Disabled Employees",
  invalid: "Invalid QR and Refused Scan Attempts",
  status: "Employee Status Change History",
};

export const RANGE_PRESETS = ["today", "yesterday", "last7", "last30", "custom"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export const RANGE_PRESET_LABEL: Record<RangePreset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  last7: "Last 7 days",
  last30: "Last 30 days",
  custom: "Custom range",
};

export type AttendanceSettings = {
  /** HH:MM (IST). Active employees without a check-in by then raise a missed check-in alert. */
  checkInDeadline: string;
  missedCheckInAlerts: boolean;
  /** Minimum minutes between check-in and check-out, so a double scan is not taken as a check-out. */
  minMinutesBeforeCheckOut: number;
  /** Refuse check-in at a store other than the employee's assigned store. */
  enforceStoreMatch: boolean;
  /** off | optional: whether the scan screen offers to record the device's GPS position. */
  captureLocation: "off" | "optional";
};

/** Strips the QR payload (a profile URL or a bare token) down to the token. */
export function tokenFromQrText(text: string): string {
  const trimmed = text.trim();
  try {
    const url = new URL(trimmed);
    return url.pathname.split("/").filter(Boolean).pop() ?? "";
  } catch {
    return trimmed.split("/").filter(Boolean).pop() ?? trimmed;
  }
}

export const QR_MODULES = [
  "ID_CARD",
  "SECURITY_GUARD",
  "ENTRY_TRACKING",
  "EXIT_TRACKING",
  "ATTENDANCE",
  "EMPLOYEE_VERIFICATION",
  "DIRECTORY",
  "MOVEMENT_TRACKING",
  "AUDIT_HISTORY",
] as const;

export type QrModule = (typeof QR_MODULES)[number];

export const QR_MODULE_LABEL: Record<QrModule, string> = {
  ID_CARD: "Employee ID Card",
  SECURITY_GUARD: "Security Guard",
  ENTRY_TRACKING: "Entry Tracking",
  EXIT_TRACKING: "Exit Tracking",
  ATTENDANCE: "Attendance",
  EMPLOYEE_VERIFICATION: "Employee Verification",
  DIRECTORY: "Employee Directory",
  MOVEMENT_TRACKING: "Movement Tracking",
  AUDIT_HISTORY: "Audit History",
};

export const QR_MODULE_DEFAULT_PURPOSE: Record<QrModule, string> = {
  ID_CARD: "OPEN_ID_CARD",
  SECURITY_GUARD: "VERIFY_IDENTITY",
  ENTRY_TRACKING: "RECORD_ENTRY",
  EXIT_TRACKING: "RECORD_EXIT",
  ATTENDANCE: "MARK_ATTENDANCE",
  EMPLOYEE_VERIFICATION: "VERIFY_STATUS",
  DIRECTORY: "OPEN_PROFILE",
  MOVEMENT_TRACKING: "RECORD_MOVEMENT",
  AUDIT_HISTORY: "VIEW_AUDIT_HISTORY",
};
