/**
 * Employee Scan & Check-In: scan processing, employment status changes,
 * administrator corrections and the missed check-in sweep.
 *
 * Rules:
 *  - The QR on the ID card holds only a random token (employee_qr_tokens).
 *  - One attendance record per employee per IST day; the UNIQUE key and a row
 *    lock make duplicate check-ins impossible.
 *  - Disabled, transferred, inactive and on-leave employees never get a new
 *    check-in; their earlier attendance is kept.
 *  - Every attempt is logged in attendance_scans, valid or not.
 */
import { randomBytes } from "node:crypto";
import { execute, query, withTransaction } from "../../database/connection";
import type { SessionUser } from "../auth";
import { can } from "../auth";
import { HttpError } from "../http";
import { employeeInScope } from "../data-scope";
import { broadcast } from "../realtime";
import { recordAuditEvent } from "../audit-trail/ledger";
import { logActivity } from "../audit";
import { TOKEN_PATTERN } from "../id-card/tokens";
import { formatDisplayDateTime, timeIst, todayIst } from "../date";
import {
  ATT_PERM,
  INACTIVE_STATUS_CODES,
  NOTIFICATION_TYPES,
  SCAN_RESULT_LABEL,
  SETTABLE_STATUS_CODES,
  deriveWorkingStatus,
  type QrModule,
  type ScanResult,
  type WorkingStatus,
} from "./constants";
import { deviceLabel, iso, loadAttendanceSettings, loadDuplicateScanInterval, num, type Executor } from "./common";
import { publishAttendanceAlerts, storeLabel, type AlertEmployee, type AttendanceAlert } from "./alerts";

// ---------------------------------------------------------------------------
// Employee lookup
// ---------------------------------------------------------------------------

export type ScanEmployee = {
  id: number;
  employeeCode: string;
  fullName: string;
  statusCode: string;
  statusName: string | null;
  locationId: number | null;
  locationCode: string | null;
  locationName: string | null;
  locationActive: boolean;
  departmentId: number | null;
  departmentName: string | null;
  sectionName: string | null;
  designationName: string | null;
};

const EMPLOYEE_SELECT = `SELECT e.id, e.employeeCode, e.fullName, e.statusCode, st.name AS statusName, e.locationId,
       loc.code AS locationCode, loc.name AS locationName, loc.isActive AS locationActive,
       e.departmentId, d.name AS departmentName, sec.name AS sectionName, des.name AS designationName
  FROM employees e
  LEFT JOIN employee_statuses st ON st.code = e.statusCode
  LEFT JOIN locations loc ON loc.id = e.locationId
  LEFT JOIN departments d ON d.id = e.departmentId
  LEFT JOIN employee_sections sec ON sec.id = e.sectionId
  LEFT JOIN designations des ON des.id = e.designationId`;

type EmployeeRow = Omit<ScanEmployee, "locationActive"> & { locationActive: number | null };

const toEmployee = (r: EmployeeRow): ScanEmployee => ({ ...r, locationActive: r.locationId == null ? false : Boolean(num(r.locationActive)) });

export async function loadScanEmployee(where: { id?: number; code?: string }, conn?: Executor): Promise<ScanEmployee | null> {
  const rows = where.id
    ? await query<EmployeeRow[]>(`${EMPLOYEE_SELECT} WHERE e.id = ?`, [where.id], conn)
    : await query<EmployeeRow[]>(`${EMPLOYEE_SELECT} WHERE e.employeeCode = ?`, [where.code], conn);
  return rows[0] ? toEmployee(rows[0]) : null;
}

const alertEmployee = (e: ScanEmployee): AlertEmployee => ({
  id: e.id,
  employeeCode: e.employeeCode,
  fullName: e.fullName,
  locationId: e.locationId,
  departmentId: e.departmentId,
  storeLabel: e.locationCode ? `${e.locationCode} – ${e.locationName}` : null,
});

// ---------------------------------------------------------------------------
// Scan
// ---------------------------------------------------------------------------

export type ScanMode = "AUTO" | "CHECK_IN" | "CHECK_OUT" | "VERIFY";
export type LocationStatus = "GRANTED" | "DENIED" | "UNAVAILABLE" | "OFF";

export type ScanInput = {
  token?: string | null;
  code?: string | null;
  locationId?: number | null;
  mode?: ScanMode;
  module?: QrModule;
  purpose?: string | null;
  geoStatus?: LocationStatus;
  geo?: { latitude: number; longitude: number; accuracy?: number | null } | null;
};

export type ScanMeta = { ip: string | null; userAgent: string | null };

export type ScanOutcome = {
  ok: boolean;
  result: ScanResult;
  title: string;
  message: string;
  failureReason: string | null;
  scanId: number;
  transactionUid: string;
  module: QrModule;
  purpose: string;
  scanType: "ENTRY" | "EXIT" | "VERIFY";
  verificationStatus: "SUCCESS" | "FAILED";
  scannedAt: string;
  store: { id: number; code: string; name: string };
  scannedBy: { id: number; name: string; roleCode: string; sessionId: string | null };
  device: string | null;
  ip: string | null;
  locationStatus: LocationStatus;
  geo: { latitude: number; longitude: number; accuracy: number | null } | null;
  employee: {
    id: number;
    employeeCode: string;
    fullName: string;
    designation: string | null;
    department: string | null;
    section: string | null;
    storeCode: string | null;
    storeName: string | null;
    statusCode: string;
    statusName: string | null;
    photoUrl: string;
    qrVerified: boolean;
  } | null;
  workingStatus: WorkingStatus | null;
  attendance: { date: string; status: string; checkInAt: string | null; checkOutAt: string | null } | null;
  verification: "VERIFIED" | "REFUSED" | "INVALID";
};

type Store = { id: number; code: string; name: string; isActive: number; isStore: number };

/** The store this scanner works at: explicit, or the user's only store. Must be inside the user's scope. */
export async function resolveScanStore(user: SessionUser, locationId: number | null | undefined): Promise<Store> {
  let id = locationId ?? null;
  if (!id && user.scopeLocationIds.length === 1) id = user.scopeLocationIds[0];
  if (!id) throw new HttpError(422, "Select the store this scanner is at");
  if (user.scopeLocationIds.length && !user.scopeLocationIds.includes(id)) throw new HttpError(403, "That store is outside your access");
  const rows = await query<Store[]>("SELECT id, code, name, isActive, isStore FROM locations WHERE id = ?", [id]);
  const store = rows[0];
  if (!store) throw new HttpError(422, "Unknown store");
  if (!num(store.isActive)) throw new HttpError(422, `${store.code} – ${store.name} is disabled. Scanning is not available for this store.`);
  return store;
}

const MESSAGE: Partial<Record<ScanResult, string>> = {
  INVALID_QR: "This QR code is not a valid BSC employee ID card.",
  NOT_FOUND: "No employee is registered with this ID.",
  INACTIVE: "This employee is not active. Entry and check-in refused.",
  SUSPENDED: "SECURITY ALERT: This employee is SUSPENDED. Entry and check-in refused.",
  PENDING: "This employee is pending verification. Entry and check-in refused.",
  DISABLED: "This employee has been disabled by an administrator. Entry and check-in refused.",
  TRANSFERRED: "This employee has been transferred. Entry refused until HR activates the new assignment.",
  ON_LEAVE: "This employee is on leave. Entry and check-in refused.",
  NO_STORE: "This employee has no assigned store. Ask HR to assign a store before check-in.",
  UNAUTHORIZED: "This employee is outside your access. Entry and check-in refused.",
};

export async function processScan(user: SessionUser, input: ScanInput, meta: ScanMeta): Promise<ScanOutcome> {
  const store = await resolveScanStore(user, input.locationId);
  const [settings, duplicateIntervalSec] = await Promise.all([
    loadAttendanceSettings(),
    loadDuplicateScanInterval(),
  ]);
  const mode: ScanMode = input.mode ?? "AUTO";
  const now = new Date();
  const today = todayIst(now);
  const storeLbl = `${store.code} – ${store.name}`;
  const method = input.token ? "QR" : "MANUAL";
  if (method === "MANUAL" && !can(user, ATT_PERM.status)) {
    throw new HttpError(403, "Manual check-in by employee ID is limited to HR and Admin. Scan the ID card QR code.");
  }
  const geo =
    input.geo && settings.captureLocation !== "off" && Number.isFinite(input.geo.latitude) && Number.isFinite(input.geo.longitude) &&
    Math.abs(input.geo.latitude) <= 90 && Math.abs(input.geo.longitude) <= 180
      ? input.geo
      : null;
  const locationStatus: LocationStatus =
    settings.captureLocation === "off"
      ? "OFF"
      : geo
        ? "GRANTED"
        : input.geoStatus ?? "UNAVAILABLE";
  const devLabel = deviceLabel(meta.userAgent);
  const txnUid = `TXN-${today.replace(/-/g, "")}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const scanModule: QrModule =
    input.module ??
    (mode === "CHECK_IN" ? "ENTRY_TRACKING" : mode === "CHECK_OUT" ? "EXIT_TRACKING" : mode === "VERIFY" ? "EMPLOYEE_VERIFICATION" : "ATTENDANCE");
  const scanPurpose =
    (input.purpose?.trim().slice(0, 60) || "") ||
    (mode === "CHECK_IN" ? "RECORD_ENTRY" : mode === "CHECK_OUT" ? "RECORD_EXIT" : mode === "VERIFY" ? "VERIFY_STATUS" : "ATTENDANCE_SCAN");

  const logScan = async (
    fields: {
      employee?: ScanEmployee | null;
      qrTokenId?: number | null;
      action: "CHECK_IN" | "CHECK_OUT" | "NONE";
      scanType?: "ENTRY" | "EXIT" | "VERIFY";
      verificationStatus?: "SUCCESS" | "FAILED";
      result: ScanResult;
      message: string;
      failureReason?: string | null;
      attendanceId?: number | null;
    },
    conn?: Executor,
  ): Promise<number> => {
    const scanType = fields.scanType ?? (fields.action === "CHECK_IN" ? "ENTRY" : fields.action === "CHECK_OUT" ? "EXIT" : "VERIFY");
    const verStatus =
      fields.verificationStatus ??
      (fields.result === "CHECKED_IN" || fields.result === "CHECKED_OUT" || fields.result === "ALREADY_CHECKED_IN" || fields.result === "ALREADY_CHECKED_OUT"
        ? "SUCCESS"
        : "FAILED");
    const failureReason =
      verStatus === "FAILED" ? (fields.failureReason ?? fields.message).slice(0, 255) : null;
    const res = await execute(
      `INSERT INTO attendance_scans
        (transactionUid, module, purpose, scannedAt, scanDate, method, employeeId, employeeCode, employeeName, qrTokenId, scanLocationId, assignedLocationId, employeeStatusCode,
         action, scanType, verificationStatus, result, message, failureReason, attendanceId, scannedById, scannedByName, scannedByRole, sessionId, ip, userAgent, device, latitude, longitude, accuracyM, locationStatus)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        txnUid, scanModule, scanPurpose, now, today, method,
        fields.employee?.id ?? null, fields.employee?.employeeCode ?? (input.code ? input.code.slice(0, 30) : null), fields.employee?.fullName ?? null,
        fields.qrTokenId ?? null, store.id, fields.employee?.locationId ?? null, fields.employee?.statusCode ?? null,
        fields.action, scanType, verStatus, fields.result, fields.message.slice(0, 255), failureReason, fields.attendanceId ?? null,
        user.id, user.name, user.roleCode, user.sessionId || null, meta.ip, meta.userAgent?.slice(0, 255) ?? null, devLabel,
        geo ? geo.latitude : null, geo ? geo.longitude : null, geo?.accuracy != null ? Math.round(geo.accuracy) : null, locationStatus,
      ],
      conn,
    );
    return Number(res.insertId);
  };

  const outcome = (
    scanId: number,
    result: ScanResult,
    message: string,
    employee: ScanEmployee | null,
    attendance: ScanOutcome["attendance"],
    opts: { showEmployee?: boolean; qrVerified?: boolean; scanType?: "ENTRY" | "EXIT" | "VERIFY" } = {},
  ): ScanOutcome => {
    const ok = result === "CHECKED_IN" || result === "CHECKED_OUT";
    const show = employee && opts.showEmployee !== false;
    const verified =
      ok || result === "ALREADY_CHECKED_IN" || result === "ALREADY_CHECKED_OUT" || result === "NOT_CHECKED_IN" || result === "DUPLICATE_SCAN";
    const scanType = opts.scanType ?? (result === "CHECKED_IN" ? "ENTRY" : result === "CHECKED_OUT" ? "EXIT" : "VERIFY");
    const verificationStatus: "SUCCESS" | "FAILED" = verified ? "SUCCESS" : "FAILED";
    return {
      ok,
      result,
      title: SCAN_RESULT_LABEL[result],
      message,
      failureReason: verificationStatus === "FAILED" ? message : null,
      scanId,
      transactionUid: txnUid,
      module: scanModule,
      purpose: scanPurpose,
      scanType,
      verificationStatus,
      scannedAt: now.toISOString(),
      store: { id: store.id, code: store.code, name: store.name },
      scannedBy: { id: user.id, name: user.name, roleCode: user.roleCode, sessionId: user.sessionId || null },
      device: devLabel,
      ip: meta.ip,
      locationStatus,
      geo: geo ? { latitude: geo.latitude, longitude: geo.longitude, accuracy: geo.accuracy ?? null } : null,
      employee: show
        ? {
            id: employee.id,
            employeeCode: employee.employeeCode,
            fullName: employee.fullName,
            designation: employee.designationName,
            department: employee.departmentName,
            section: employee.sectionName,
            storeCode: employee.locationCode,
            storeName: employee.locationName,
            statusCode: employee.statusCode,
            statusName: employee.statusName,
            photoUrl: `/api/attendance/scans/${scanId}/photo`,
            qrVerified: opts.qrVerified ?? Boolean(qrTokenId),
          }
        : null,
      workingStatus: employee
        ? deriveWorkingStatus(
            employee.statusCode,
            attendance?.status ?? null,
            employee.locationId == null ? true : employee.locationActive,
          )
        : null,
      attendance,
      verification: verified ? "VERIFIED" : employee ? "REFUSED" : "INVALID",
    };
  };

  const refuse = async (result: ScanResult, employee: ScanEmployee | null, message: string, alert: AttendanceAlert | null, opts: { qrTokenId?: number | null; showEmployee?: boolean } = {}) => {
    const scanId = await logScan({ employee, qrTokenId: opts.qrTokenId, action: "NONE", result, message });
    if (alert) await publishAttendanceAlerts([{ ...alert, at: now }]);
    void recordAuditEvent({
      eventType: "ATTENDANCE_SCAN_REFUSED",
      result: "DENIED",
      description: `${SCAN_RESULT_LABEL[result]} at ${storeLbl}${employee ? `: ${employee.employeeCode}` : ""}`,
      actor: user,
      permission: ATT_PERM.scan,
      employeeId: employee?.id ?? null,
      employeeCode: employee?.employeeCode ?? null,
      employeeName: employee?.fullName ?? null,
      locationId: store.id,
      entity: "attendance_scan",
      entityId: scanId,
      metadata: { result, method },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    const att = employee ? await todayRecord(employee.id, today) : null;
    broadcast("ATTENDANCE_SCAN", { scanId, result, employeeId: employee?.id ?? null, locationId: store.id }, store.id, { permission: [ATT_PERM.view, ATT_PERM.scan] });
    return outcome(scanId, result, message, employee, att, { showEmployee: opts.showEmployee });
  };

  // 1. Identify the employee.
  let employee: ScanEmployee | null = null;
  let qrTokenId: number | null = null;
  if (input.token) {
    const token = input.token.trim();
    const minute = Math.floor(now.getTime() / (5 * 60_000));
    const invalidAlert: AttendanceAlert = {
      type: NOTIFICATION_TYPES.invalidQr,
      severity: "WARNING",
      description: "An invalid or revoked QR code was scanned",
      locationId: store.id,
      locationLabel: storeLbl,
      // At most one alert per store every five minutes; every attempt is still logged.
      dedupeKey: `att:invalidqr:${store.id}:${minute}`,
      link: "/dashboard/attendance?tab=scans&result=rejected",
    };
    if (!TOKEN_PATTERN.test(token)) return refuse("INVALID_QR", null, MESSAGE.INVALID_QR!, invalidAlert);
    const rows = await query<{ id: number; employeeId: number; isActive: number; cardDesignVersion?: string | null }[]>(
      "SELECT id, employeeId, isActive, cardDesignVersion FROM employee_qr_tokens WHERE token = ? LIMIT 1",
      [token],
    );
    const qr = rows[0];
    if (!qr) return refuse("INVALID_QR", null, MESSAGE.INVALID_QR!, invalidAlert);
    if (!num(qr.isActive) || qr.cardDesignVersion === "v1-legacy") {
      const revokedEmployee = await loadScanEmployee({ id: qr.employeeId });
      const isLegacy = qr.cardDesignVersion === "v1-legacy";
      return refuse(
        "INVALID_QR",
        revokedEmployee,
        isLegacy
          ? "This ID card's QR code is from the previous card design and has been replaced. Use the updated ID card."
          : "This ID card's QR code has been revoked or replaced. Ask HR for a new card.",
        {
          ...invalidAlert,
          description: isLegacy ? "A retired legacy ID card QR code was scanned" : "A revoked or replaced ID card QR code was scanned",
          employee: revokedEmployee ? alertEmployee(revokedEmployee) : null,
          dedupeKey: `att:revokedqr:${qr.id}:${today}`,
        },
        { qrTokenId: qr.id, showEmployee: false },
      );
    }
    qrTokenId = qr.id;
    await execute("UPDATE employee_qr_tokens SET lastScannedAt = ?, scanCount = scanCount + 1 WHERE id = ?", [now, qr.id]);
    employee = await loadScanEmployee({ id: qr.employeeId });
  } else if (input.code) {
    employee = await loadScanEmployee({ code: input.code.trim().toUpperCase() });
  } else {
    throw new HttpError(422, "Scan an ID card QR code or enter an employee ID");
  }
  if (!employee) return refuse("NOT_FOUND", null, MESSAGE.NOT_FOUND!, null, { qrTokenId });

  const emp = employee;
  const ae = alertEmployee(emp);
  const keyBase = `${today}:${emp.id}`;

  // 2. Employment status (always live from DB; blocked statuses never produce new entries).
  const status = emp.statusCode.toUpperCase();
  if (status === "SUSPENDED") {
    return refuse("SUSPENDED", emp, MESSAGE.SUSPENDED!, { type: NOTIFICATION_TYPES.inactive, severity: "CRITICAL", description: `SUSPENDED employee (${emp.employeeCode}) scanned at ${storeLbl}`, employee: ae, locationId: store.id, locationLabel: storeLbl, dedupeKey: `att:suspended:${keyBase}` }, { qrTokenId });
  }
  if (status === "DISABLED") {
    return refuse("DISABLED", emp, MESSAGE.DISABLED!, { type: NOTIFICATION_TYPES.disabled, severity: "CRITICAL", description: `Disabled employee tried to check in at ${storeLbl}`, employee: ae, locationId: store.id, locationLabel: storeLbl, dedupeKey: `att:disabled:${keyBase}` }, { qrTokenId });
  }
  if ((INACTIVE_STATUS_CODES as readonly string[]).includes(status)) {
    const msg = status === "TERMINATED" ? "SECURITY ALERT: This employee is TERMINATED. Entry and check-in refused." : MESSAGE.INACTIVE!;
    return refuse("INACTIVE", emp, msg, { type: NOTIFICATION_TYPES.inactive, severity: "CRITICAL", description: `${status === "TERMINATED" ? "TERMINATED" : "Inactive"} employee (${emp.statusName ?? status}) scanned their ID at ${storeLbl}`, employee: ae, locationId: store.id, locationLabel: storeLbl, dedupeKey: `att:inactive:${keyBase}` }, { qrTokenId });
  }
  if (status === "PENDING") {
    return refuse("PENDING", emp, MESSAGE.PENDING!, null, { qrTokenId });
  }
  if (status === "TRANSFERRED") {
    return refuse("TRANSFERRED", emp, MESSAGE.TRANSFERRED!, { type: NOTIFICATION_TYPES.inactive, severity: "WARNING", description: `Transferred employee scanned their ID at ${storeLbl}`, employee: ae, locationId: store.id, locationLabel: storeLbl, dedupeKey: `att:transferred:${keyBase}` }, { qrTokenId });
  }
  if (status === "ON_LEAVE") return refuse("ON_LEAVE", emp, MESSAGE.ON_LEAVE!, null, { qrTokenId });
  if (status !== "ACTIVE") return refuse("INACTIVE", emp, MESSAGE.INACTIVE!, null, { qrTokenId });

  // 3. Store assignment.
  if (!emp.locationId) return refuse("NO_STORE", emp, MESSAGE.NO_STORE!, null, { qrTokenId });
  if (!emp.locationActive) {
    return refuse("DISABLED", emp, `The employee's assigned store (${emp.locationCode}) is disabled. Check-in refused.`, { type: NOTIFICATION_TYPES.disabled, severity: "WARNING", description: `Employee of disabled store ${emp.locationCode} tried to check in at ${storeLbl}`, employee: ae, locationId: store.id, locationLabel: storeLbl, dedupeKey: `att:storedisabled:${keyBase}` }, { qrTokenId });
  }
  if (settings.enforceStoreMatch && emp.locationId !== store.id) {
    return refuse(
      "WRONG_STORE",
      emp,
      `Assigned to ${emp.locationCode} – ${emp.locationName}, not ${storeLbl}. Check-in refused.`,
      { type: NOTIFICATION_TYPES.wrongStore, severity: "WARNING", description: `Scanned at ${storeLbl} but assigned to ${emp.locationCode} – ${emp.locationName}`, employee: ae, locationId: store.id, locationLabel: storeLbl, dedupeKey: `att:wrongstore:${keyBase}:${store.id}` },
      { qrTokenId },
    );
  }

  // 4. Data scope (e.g. a department-limited user).
  if (!employeeInScope(user, emp)) return refuse("UNAUTHORIZED", emp, MESSAGE.UNAUTHORIZED!, null, { qrTokenId, showEmployee: false });

  // Verification-only scan (Security spot check without entry/exit mutation).
  if (mode === "VERIFY") {
    const att = await todayRecord(emp.id, today);
    const scanId = await logScan({
      employee: emp,
      qrTokenId,
      action: "NONE",
      scanType: "VERIFY",
      verificationStatus: "SUCCESS",
      result: att?.status === "CHECKED_IN" ? "ALREADY_CHECKED_IN" : att?.status === "CHECKED_OUT" ? "ALREADY_CHECKED_OUT" : "NOT_CHECKED_IN",
      message: `ID card verified for ${emp.employeeCode} (${emp.statusName ?? emp.statusCode}) at ${storeLbl}.`,
    });
    return outcome(
      scanId,
      att?.status === "CHECKED_IN" ? "ALREADY_CHECKED_IN" : att?.status === "CHECKED_OUT" ? "ALREADY_CHECKED_OUT" : "NOT_CHECKED_IN",
      `Verified: ${emp.fullName} (${emp.employeeCode}) — ${emp.statusName ?? emp.statusCode}.`,
      emp,
      att,
      { qrVerified: true, scanType: "VERIFY" },
    );
  }

  // 5. Entry / Exit (check in / check out) inside a transaction holding the day's row lock.
  type Done = { scanId: number; result: ScanResult; message: string; action: "CHECK_IN" | "CHECK_OUT" | "NONE"; attendanceId: number | null };
  const run = () =>
    withTransaction(async (conn): Promise<Done> => {
      const rows = await query<{ id: number; status: string; checkInAt: Date; checkOutAt: Date | null }[]>(
        "SELECT id, status, checkInAt, checkOutAt FROM attendance_records WHERE employeeId = ? AND attendanceDate = ? FOR UPDATE",
        [emp.id, today],
        conn,
      );
      const lastTxns = await query<{ transactionType: "ENTRY" | "EXIT"; transactionAt: Date }[]>(
        "SELECT transactionType, transactionAt FROM entry_exit_transactions WHERE employeeId = ? AND transactionDate = ? ORDER BY transactionAt DESC, id DESC LIMIT 1",
        [emp.id, today],
        conn,
      ).catch(() => []);
      const lastTxn = lastTxns[0] ?? null;
      const sinceLastTxnSec = lastTxn ? (now.getTime() - new Date(lastTxn.transactionAt).getTime()) / 1000 : Infinity;

      const rec = rows[0];
      let action: Done["action"] = "NONE";
      let result: ScanResult;
      let message: string;
      if (!rec) {
        if (mode === "CHECK_OUT") {
          result = "NOT_CHECKED_IN";
          message = "There is no entry/check-in for today, so there is nothing to check out.";
        } else {
          action = "CHECK_IN";
          result = "CHECKED_IN";
          message = `Entry recorded at ${timeIst(now)} (${storeLbl}).`;
        }
      } else if (rec.status === "CHECKED_OUT") {
        if (mode === "CHECK_IN" && sinceLastTxnSec >= duplicateIntervalSec) {
          action = "CHECK_IN";
          result = "CHECKED_IN";
          message = `Re-entry recorded at ${timeIst(now)} (${storeLbl}).`;
        } else if (mode === "CHECK_IN" && sinceLastTxnSec < duplicateIntervalSec) {
          result = "DUPLICATE_SCAN";
          message = `Duplicate scan blocked (wait ${duplicateIntervalSec}s between scans).`;
        } else {
          result = "ALREADY_CHECKED_OUT";
          message = `Already checked out today at ${rec.checkOutAt ? timeIst(new Date(rec.checkOutAt)) : "—"}.`;
        }
      } else {
        const minutes = (now.getTime() - new Date(rec.checkInAt).getTime()) / 60_000;
        const secSinceLastActivity = Math.min(minutes * 60, sinceLastTxnSec);
        if (mode === "CHECK_IN") {
          result = "ALREADY_CHECKED_IN";
          message = `Already checked in today at ${timeIst(new Date(rec.checkInAt))}.`;
        } else if (secSinceLastActivity < duplicateIntervalSec || minutes < settings.minMinutesBeforeCheckOut) {
          result = "ALREADY_CHECKED_IN";
          message = `Checked in at ${timeIst(new Date(rec.checkInAt))}. A check-out is accepted ${settings.minMinutesBeforeCheckOut} minute(s) after check-in.`;
        } else {
          action = "CHECK_OUT";
          result = "CHECKED_OUT";
          message = `Exit / check-out recorded at ${timeIst(now)} (${storeLbl}).`;
        }
      }
      const scanId = await logScan({ employee: emp, qrTokenId, action, result, message, attendanceId: rec?.id ?? null }, conn);
      let attendanceId = rec?.id ?? null;
      if (action === "CHECK_IN") {
        if (!rec) {
          const ins = await execute(
            "INSERT INTO attendance_records (employeeId, attendanceDate, locationId, status, checkInAt, checkInScanId) VALUES (?, ?, ?, 'CHECKED_IN', ?, ?)",
            [emp.id, today, store.id, now, scanId],
            conn,
          );
          attendanceId = Number(ins.insertId);
        } else {
          await execute(
            "UPDATE attendance_records SET status = 'CHECKED_IN', checkOutAt = NULL, closedBy = NULL WHERE id = ?",
            [rec.id],
            conn,
          );
        }
        await execute("UPDATE attendance_scans SET attendanceId = ? WHERE id = ?", [attendanceId, scanId], conn);
      } else if (action === "CHECK_OUT" && rec) {
        await execute(
          "UPDATE attendance_records SET status = 'CHECKED_OUT', checkOutAt = ?, checkOutScanId = ?, checkOutLocationId = ?, closedBy = 'SCAN' WHERE id = ?",
          [now, scanId, store.id, rec.id],
          conn,
        );
      }
      if (action === "CHECK_IN" || action === "CHECK_OUT") {
        await execute(
          `INSERT INTO entry_exit_transactions
            (transactionUid, module, purpose, scanId, employeeId, employeeCode, employeeName, employeeStatusCode, securityGuardId, securityGuardName,
             loginSessionId, locationId, transactionType, transactionDate, transactionAt, device, ip, latitude, longitude, accuracyM, locationStatus, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            txnUid, scanModule, scanPurpose, scanId, emp.id, emp.employeeCode, emp.fullName, emp.statusCode, user.id, user.name,
            user.sessionId || null, store.id, action === "CHECK_IN" ? "ENTRY" : "EXIT", today, now,
            devLabel, meta.ip, geo ? geo.latitude : null, geo ? geo.longitude : null, geo?.accuracy != null ? Math.round(geo.accuracy) : null, locationStatus, message.slice(0, 255),
          ],
          conn,
        ).catch(() => undefined);
      }
      return { scanId, result, message, action, attendanceId };
    });

  let done: Done;
  try {
    done = await run();
  } catch (error) {
    // Two scanners checked the same employee in at the same moment: the UNIQUE
    // key (or a lock wait) stopped the second one. Re-run: it now sees the record.
    const code = (error as { code?: string }).code;
    if (code === "ER_DUP_ENTRY" || code === "ER_LOCK_DEADLOCK") done = await run();
    else throw error;
  }

  const attendance = await todayRecord(emp.id, today);
  if (done.action !== "NONE") {
    void recordAuditEvent({
      eventType: done.action === "CHECK_IN" ? "ATTENDANCE_CHECK_IN" : "ATTENDANCE_CHECK_OUT",
      description: `${emp.employeeCode} ${done.action === "CHECK_IN" ? "checked in" : "checked out"} at ${storeLbl}`,
      actor: user,
      permission: ATT_PERM.scan,
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      employeeName: emp.fullName,
      locationId: store.id,
      entity: "attendance_record",
      entityId: done.attendanceId,
      metadata: { method, scanId: done.scanId, gps: geo ? true : false },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }
  broadcast(
    "ATTENDANCE_SCAN",
    {
      scanId: done.scanId,
      result: done.result,
      employeeId: emp.id,
      locationId: store.id,
      workingStatus: deriveWorkingStatus(emp.statusCode, attendance?.status ?? null, emp.locationActive),
    },
    store.id,
    { permission: [ATT_PERM.view, ATT_PERM.scan] },
  );
  return outcome(done.scanId, done.result, done.message, emp, attendance);
}

async function todayRecord(employeeId: number, date: string, conn?: Executor): Promise<ScanOutcome["attendance"]> {
  const rows = await query<{ date: string; status: string; checkInAt: Date; checkOutAt: Date | null }[]>(
    "SELECT DATE_FORMAT(attendanceDate, '%Y-%m-%d') AS date, status, checkInAt, checkOutAt FROM attendance_records WHERE employeeId = ? AND attendanceDate = ?",
    [employeeId, date],
    conn,
  );
  const r = rows[0];
  return r ? { date: r.date, status: r.status, checkInAt: iso(r.checkInAt), checkOutAt: iso(r.checkOutAt) } : null;
}

// ---------------------------------------------------------------------------
// Employment status changes and transfers
// ---------------------------------------------------------------------------

const BLOCKING = new Set<string>(["DISABLED", "TRANSFERRED", "ON_LEAVE", ...INACTIVE_STATUS_CODES]);

/** Closes today's open check-in (if any) when an employee may no longer be working. */
async function closeOpenAttendance(employeeId: number, reason: string, conn?: Executor): Promise<boolean> {
  const res = await execute(
    "UPDATE attendance_records SET status = 'CHECKED_OUT', checkOutAt = ?, closedBy = 'STATUS_CHANGE', remarks = ? WHERE employeeId = ? AND status = 'CHECKED_IN'",
    [new Date(), reason.slice(0, 255), employeeId],
    conn,
  );
  return res.affectedRows > 0;
}

/**
 * Side effects of an employment status change that has just been saved:
 * status history, closing an open check-in, alerts and live update.
 * Used by both the employee status API and the attendance screens.
 */
export async function afterEmployeeStatusChange(params: {
  user: SessionUser;
  employeeId: number;
  fromStatus: string | null;
  toStatus: string;
  reason?: string | null;
  conn?: Executor;
}): Promise<void> {
  const { user, employeeId, fromStatus, toStatus, conn } = params;
  const employee = await loadScanEmployee({ id: employeeId }, conn);
  if (!employee) return;
  await execute(
    `INSERT INTO employee_status_history (employeeId, fromStatus, toStatus, fromLocationId, toLocationId, source, reason, changedById, changedByName)
     VALUES (?, ?, ?, ?, ?, 'STATUS', ?, ?, ?)`,
    [employeeId, fromStatus, toStatus, employee.locationId, employee.locationId, params.reason?.slice(0, 500) ?? null, user.id, user.name],
    conn,
  );
  let closed = false;
  if (BLOCKING.has(toStatus)) closed = await closeOpenAttendance(employeeId, `Closed: status changed to ${toStatus}`, conn);

  const ae = alertEmployee(employee);
  const stamp = Date.now();
  const alerts: AttendanceAlert[] = [
    {
      type: NOTIFICATION_TYPES.statusChanged,
      severity: "INFO",
      description: `Status changed from ${fromStatus ?? "—"} to ${toStatus} by ${user.name}${params.reason ? ` (${params.reason})` : ""}${closed ? ". Open check-in closed" : ""}`,
      employee: ae,
      dedupeKey: `att:status:${employeeId}:${stamp}`,
    },
  ];
  if ((INACTIVE_STATUS_CODES as readonly string[]).includes(toStatus) || toStatus === "DISABLED") {
    alerts.push({
      type: NOTIFICATION_TYPES.markedInactive,
      severity: "WARNING",
      description: `Marked ${toStatus === "DISABLED" ? "disabled" : "inactive"} (${toStatus}) by ${user.name}. New check-ins are refused; attendance history is kept`,
      employee: ae,
      dedupeKey: `att:inactive-mark:${employeeId}:${stamp}`,
    });
  }
  if (toStatus === "TRANSFERRED") {
    alerts.push({
      type: NOTIFICATION_TYPES.transferred,
      severity: "INFO",
      description: `Marked transferred by ${user.name}. Check-ins are refused until the new assignment is activated`,
      employee: ae,
      dedupeKey: `att:transfer-mark:${employeeId}:${stamp}`,
    });
  }
  await publishAttendanceAlerts(alerts, conn);
  broadcast("ATTENDANCE_STATUS", { employeeId, statusCode: toStatus, locationId: employee.locationId }, employee.locationId, { permission: [ATT_PERM.view] });
}

/** Called by the transfer API after an employee's store changed. */
export async function afterEmployeeStoreTransfer(params: {
  user: SessionUser;
  employeeId: number;
  fromLocationId: number | null;
  toLocationId: number | null;
  reason?: string | null;
}): Promise<void> {
  try {
    const { user, employeeId, fromLocationId, toLocationId } = params;
    const employee = await loadScanEmployee({ id: employeeId });
    if (!employee) return;
    await execute(
      `INSERT INTO employee_status_history (employeeId, fromStatus, toStatus, fromLocationId, toLocationId, source, reason, changedById, changedByName)
       VALUES (?, ?, ?, ?, ?, 'TRANSFER', ?, ?, ?)`,
      [employeeId, employee.statusCode, employee.statusCode, fromLocationId, toLocationId, params.reason?.slice(0, 500) ?? null, user.id, user.name],
    );
    const closed = await closeOpenAttendance(employeeId, "Closed: transferred to another store");
    const [fromLbl, toLbl] = await Promise.all([storeLabel(fromLocationId), storeLabel(toLocationId)]);
    const ae = alertEmployee(employee);
    const stamp = Date.now();
    const base: AttendanceAlert = {
      type: NOTIFICATION_TYPES.transferred,
      severity: "INFO",
      description: `Transferred from ${fromLbl ?? "no store"} to ${toLbl ?? "no store"} by ${user.name}${params.reason ? ` (${params.reason})` : ""}${closed ? ". Open check-in closed" : ""}`,
      employee: ae,
      dedupeKey: `att:transfer:${employeeId}:${stamp}`,
    };
    // Both stores' managers hear about it: the new store through the employee, the old one through the location.
    await publishAttendanceAlerts([base, { ...base, locationId: fromLocationId, locationLabel: fromLbl, dedupeKey: `att:transfer-from:${employeeId}:${stamp}` }]);
    broadcast("ATTENDANCE_STATUS", { employeeId, locationId: toLocationId }, toLocationId, { permission: [ATT_PERM.view] });
  } catch (error) {
    console.error("[attendance] transfer follow-up failed", error);
  }
}

/** Called when an administrator disables or re-enables a store location. */
export async function afterStoreStatusChange(params: {
  user: SessionUser;
  locationId: number;
  isActive: boolean;
}): Promise<void> {
  try {
    const { user, locationId, isActive } = params;
    const lbl = await storeLabel(locationId);
    if (!isActive) {
      const res = await execute(
        "UPDATE attendance_records SET status = 'CHECKED_OUT', checkOutAt = ?, closedBy = 'STATUS_CHANGE', remarks = ? WHERE locationId = ? AND status = 'CHECKED_IN'",
        [new Date(), "Closed: store disabled by administrator", locationId],
      );
      await publishAttendanceAlerts([
        {
          type: NOTIFICATION_TYPES.statusChanged,
          severity: "WARNING",
          description: `Store disabled by ${user.name}${res.affectedRows ? `. Closed ${res.affectedRows} open check-in(s)` : ""}`,
          locationId,
          locationLabel: lbl,
          dedupeKey: `att:storedisabled:${locationId}:${Date.now()}`,
          link: `/dashboard/attendance?tab=employees&locationId=${locationId}`,
        },
      ]);
    }
    broadcast("ATTENDANCE_STATUS", { locationId, storeActive: isActive }, locationId, { permission: [ATT_PERM.view, ATT_PERM.scan] });
  } catch (error) {
    console.error("[attendance] store status follow-up failed", error);
  }
}

/** Status change from the attendance screens (attendance.status permission). */
export async function changeEmployeeStatus(user: SessionUser, employeeId: number, toStatus: string, reason: string | null, meta: ScanMeta) {
  const code = toStatus.trim().toUpperCase();
  if (!(SETTABLE_STATUS_CODES as readonly string[]).includes(code)) throw new HttpError(422, "Choose a valid status");
  if (code !== "ACTIVE" && !reason?.trim()) throw new HttpError(422, "Enter the reason for this status change");
  const statusRow = await query<{ code: string }[]>("SELECT code FROM employee_statuses WHERE code = ?", [code]);
  if (!statusRow.length) throw new HttpError(422, "That status is not configured");
  if (user.employeeId === employeeId) throw new HttpError(403, "You cannot change your own employment status");

  const result = await withTransaction(async (conn) => {
    const rows = await query<{ id: number; employeeCode: string; fullName: string; statusCode: string; locationId: number | null; departmentId: number | null }[]>(
      "SELECT id, employeeCode, fullName, statusCode, locationId, departmentId FROM employees WHERE id = ? FOR UPDATE",
      [employeeId],
      conn,
    );
    const emp = rows[0];
    if (!emp || !employeeInScope(user, emp)) throw new HttpError(404, "Employee not found");
    if (emp.statusCode === code) throw new HttpError(422, `The employee is already ${code}`);
    await execute("UPDATE employees SET statusCode = ? WHERE id = ?", [code, employeeId], conn);
    await afterEmployeeStatusChange({ user, employeeId, fromStatus: emp.statusCode, toStatus: code, reason, conn });
    return { from: emp.statusCode, employeeCode: emp.employeeCode, fullName: emp.fullName, locationId: emp.locationId };
  });
  await recordAuditEvent({
    eventType: "ATTENDANCE_STATUS_CHANGED",
    description: `${result.employeeCode}: ${result.from} → ${code}`,
    actor: user,
    permission: ATT_PERM.status,
    employeeId,
    employeeCode: result.employeeCode,
    employeeName: result.fullName,
    locationId: result.locationId,
    entity: "employee",
    entityId: employeeId,
    previousData: { statusCode: result.from },
    updatedData: { statusCode: code },
    remarks: reason,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  await logActivity({ employeeId, actorId: user.id, action: "STATUS_CHANGED", details: `${result.from} → ${code}${reason ? ` — ${reason}` : ""}` });
  return { employeeId, statusCode: code, previousStatus: result.from };
}

/** Closes an open check-in by hand (forgotten check-out), with a reason. */
export async function adminCheckOut(user: SessionUser, recordId: number, reason: string, meta: ScanMeta, at?: Date) {
  if (!reason.trim()) throw new HttpError(422, "Enter the reason for closing this check-in");
  const now = new Date();
  const when = at ?? now;
  if (when.getTime() > now.getTime() + 60_000) throw new HttpError(422, "The check-out time cannot be in the future");
  const done = await withTransaction(async (conn) => {
    const rows = await query<{ id: number; employeeId: number; status: string; checkInAt: Date; locationId: number | null; attendanceDate: string }[]>(
      "SELECT id, employeeId, status, checkInAt, locationId, DATE_FORMAT(attendanceDate, '%Y-%m-%d') AS attendanceDate FROM attendance_records WHERE id = ? FOR UPDATE",
      [recordId],
      conn,
    );
    const rec = rows[0];
    if (!rec) throw new HttpError(404, "Attendance record not found");
    const emp = await loadScanEmployee({ id: rec.employeeId }, conn);
    if (!emp || !employeeInScope(user, emp)) throw new HttpError(404, "Attendance record not found");
    if (rec.status !== "CHECKED_IN") throw new HttpError(422, "This check-in is already closed");
    if (when.getTime() < new Date(rec.checkInAt).getTime()) throw new HttpError(422, "The check-out time must be after the check-in time");
    const scan = await execute(
      `INSERT INTO attendance_scans (scannedAt, scanDate, method, employeeId, employeeCode, employeeName, scanLocationId, assignedLocationId, employeeStatusCode,
         action, result, message, attendanceId, scannedById, scannedByName, ip, userAgent, device)
       VALUES (?, ?, 'ADMIN', ?, ?, ?, ?, ?, ?, 'CHECK_OUT', 'CHECKED_OUT', ?, ?, ?, ?, ?, ?, ?)`,
      [now, todayIst(now), emp.id, emp.employeeCode, emp.fullName, rec.locationId, emp.locationId, emp.statusCode,
        `Closed by ${user.name}: ${reason}`.slice(0, 255), rec.id, user.id, user.name, meta.ip, meta.userAgent?.slice(0, 255) ?? null, deviceLabel(meta.userAgent)],
      conn,
    );
    await execute(
      "UPDATE attendance_records SET status = 'CHECKED_OUT', checkOutAt = ?, checkOutScanId = ?, closedBy = 'ADMIN', remarks = ? WHERE id = ?",
      [when, Number(scan.insertId), reason.slice(0, 255), rec.id],
      conn,
    );
    return { rec, emp };
  });
  const { rec, emp } = done;
  await recordAuditEvent({
    eventType: "ATTENDANCE_ADMIN_CHECK_OUT",
    description: `${emp.employeeCode}: check-in of ${rec.attendanceDate} closed at ${formatDisplayDateTime(when)}`,
    actor: user,
    permission: ATT_PERM.status,
    employeeId: emp.id,
    employeeCode: emp.employeeCode,
    employeeName: emp.fullName,
    locationId: rec.locationId,
    entity: "attendance_record",
    entityId: rec.id,
    remarks: reason,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  broadcast("ATTENDANCE_STATUS", { employeeId: emp.id, locationId: rec.locationId }, rec.locationId, { permission: [ATT_PERM.view] });
  return { id: rec.id, status: "CHECKED_OUT", checkOutAt: when.toISOString() };
}

// ---------------------------------------------------------------------------
// Missed check-in sweep
// ---------------------------------------------------------------------------

const sweepState = globalThis as unknown as { __attSweepAt?: number; __attSweep?: Promise<number> | null };

/**
 * After the configured deadline, raises one alert per store listing the active
 * employees who have not checked in today. Idempotent (one alert per store and
 * day per recipient); throttled to once every 5 minutes unless forced.
 */
export function runMissedCheckInSweep(options: { force?: boolean; now?: Date } = {}): Promise<number> {
  const nowMs = (options.now ?? new Date()).getTime();
  if (!options.force && sweepState.__attSweepAt && nowMs - sweepState.__attSweepAt < 5 * 60_000) return Promise.resolve(0);
  if (sweepState.__attSweep) return sweepState.__attSweep;
  sweepState.__attSweepAt = nowMs;
  sweepState.__attSweep = sweep(options.now ?? new Date()).finally(() => {
    sweepState.__attSweep = null;
  });
  return sweepState.__attSweep;
}

async function sweep(now: Date): Promise<number> {
  try {
    const settings = await loadAttendanceSettings();
    if (!settings.missedCheckInAlerts) return 0;
    if (timeIst(now).slice(0, 5) < settings.checkInDeadline) return 0;
    const today = todayIst(now);
    const rows = await query<{ locationId: number; code: string; name: string; employeeCode: string; fullName: string }[]>(
      `SELECT loc.id AS locationId, loc.code, loc.name, e.employeeCode, e.fullName
         FROM employees e
         JOIN locations loc ON loc.id = e.locationId AND loc.isActive = 1
         LEFT JOIN attendance_records a ON a.employeeId = e.id AND a.attendanceDate = ?
        WHERE e.statusCode = 'ACTIVE' AND a.id IS NULL
        ORDER BY loc.sortOrder, loc.code, e.employeeCode`,
      [today],
    );
    // A store that has never used the scanner would raise a daily alert for
    // everyone; only stores with at least one check-in on record are checked.
    const used = new Set(
      (await query<{ locationId: number }[]>("SELECT DISTINCT locationId FROM attendance_records WHERE locationId IS NOT NULL")).map((r) => r.locationId),
    );
    const byStore = new Map<number, typeof rows>();
    for (const r of rows) {
      if (!used.has(r.locationId)) continue;
      if (!byStore.has(r.locationId)) byStore.set(r.locationId, []);
      byStore.get(r.locationId)!.push(r);
    }
    const alerts: AttendanceAlert[] = [];
    for (const [locationId, list] of byStore) {
      const names = list.slice(0, 15).map((r) => `${r.fullName} (${r.employeeCode})`).join(", ");
      const more = list.length > 15 ? ` and ${list.length - 15} more` : "";
      alerts.push({
        type: NOTIFICATION_TYPES.missedCheckIn,
        severity: "WARNING",
        description: `${list.length} active employee(s) had not checked in by ${settings.checkInDeadline}: ${names}${more}`,
        locationId,
        locationLabel: `${list[0].code} – ${list[0].name}`,
        dedupeKey: `att:missed:${today}:${locationId}`,
        link: `/dashboard/attendance?tab=employees&locationId=${locationId}&workingStatus=NOT_WORKING`,
        at: now,
      });
    }
    return await publishAttendanceAlerts(alerts);
  } catch (error) {
    console.error("[attendance] missed check-in sweep failed", error);
    return 0;
  }
}
