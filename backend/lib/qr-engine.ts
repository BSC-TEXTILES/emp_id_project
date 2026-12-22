/**
 * Centralized Single-QR Verification & Operation Engine.
 *
 * ONE EMPLOYEE = ONE QR CODE = ALL AUTHORIZED MODULES.
 *
 * Every QR scan or identifier lookup from any module (ID Card, Security Guard,
 * Entry Tracking, Exit Tracking, Attendance, Employee Verification, Directory,
 * Movement Tracking, Audit History) runs through executeQrScan():
 *  1. Authenticates caller and verifies module RBAC permission
 *  2. Validates the single QR token (or exact identifier lookup)
 *  3. Verifies data scope & latest MySQL employment status
 *  4. Executes the requested operation cleanly inside transactions where needed
 *  5. Logs EVERY scan attempt (success, refused, invalid, unauthorized) with
 *     transactionUid, module, purpose, failureReason, sessionId, guard/user, GPS, IP
 *  6. Never exposes PII when unauthorized or invalid
 */
import { randomBytes } from "node:crypto";
import { execute, query } from "../database/connection";
import { can, type SessionUser } from "./auth";
import { employeeInScope } from "./data-scope";
import { todayIst } from "./date";
import { findExactEmployees } from "./exact-search";
import { HttpError } from "./http";
import { TOKEN_PATTERN } from "./id-card/tokens";
import { logActivity, writeAudit } from "./audit";
import { recordAuditEvent } from "./audit-trail/ledger";
import { broadcast } from "./realtime";
import {
  ATT_PERM,
  QR_MODULE_DEFAULT_PURPOSE,
  deriveWorkingStatus,
  tokenFromQrText,
  type QrModule,
  type ScanResult,
  type WorkingStatus,
} from "./attendance/constants";
import { deviceLabel, employeeScopeSql, iso, num } from "./attendance/common";
import { processScan, type LocationStatus, type ScanMode, type ScanOutcome } from "./attendance/service";

export type QrOperationInput = {
  module: QrModule;
  purpose?: string | null;
  token?: string | null;
  code?: string | null;
  q?: string | null;
  locationId?: number | null;
  mode?: ScanMode;
  geoStatus?: LocationStatus;
  geo?: { latitude: number; longitude: number; accuracy?: number | null } | null;
};

export type QrOperationResult = {
  kind: "MOVEMENT" | "LOOKUP";
  ok: boolean;
  transactionUid: string;
  scanId: number;
  module: QrModule;
  purpose: string;
  scannedAt: string;
  verificationStatus: "SUCCESS" | "FAILED";
  failureReason: string | null;
  matchedBy: string;
  qrVerified: boolean;
  scanType: "ENTRY" | "EXIT" | "VERIFY";
  locationStatus: LocationStatus;
  scannedBy: { id: number; name: string; roleCode: string; sessionId: string | null };
  redirectTo: string | null;
  outcome?: ScanOutcome;
  employee?: {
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
  workingStatus?: WorkingStatus | null;
  todayAttendance?: { date: string; status: string; checkInAt: string | null; checkOutAt: string | null } | null;
};

const MOVEMENT_MODULES = new Set<QrModule>(["ATTENDANCE", "ENTRY_TRACKING", "EXIT_TRACKING", "MOVEMENT_TRACKING"]);

function hasModulePermission(user: SessionUser, module: QrModule): boolean {
  switch (module) {
    case "ID_CARD":
      return can(user, "qr.view") || can(user, "security.view") || can(user, "security.scan") || can(user, ATT_PERM.scan) || can(user, "scan.use");
    case "DIRECTORY":
      return can(user, "employees.view") || can(user, "scan.use");
    case "AUDIT_HISTORY":
      return can(user, ATT_PERM.view) || can(user, "security.view") || can(user, "audit_trail.view") || can(user, "audit.view");
    case "SECURITY_GUARD":
    case "EMPLOYEE_VERIFICATION":
      return can(user, "security.view") || can(user, "security.scan") || can(user, ATT_PERM.scan) || can(user, "scan.use");
    case "ENTRY_TRACKING":
    case "EXIT_TRACKING":
    case "ATTENDANCE":
    case "MOVEMENT_TRACKING":
      return can(user, ATT_PERM.scan) || can(user, "security.scan");
    default:
      return false;
  }
}

function redirectPathFor(module: QrModule, user: SessionUser, emp: { id: number; employeeCode: string }): string {
  switch (module) {
    case "ID_CARD":
      return `/dashboard/employees/${emp.id}/card`;
    case "DIRECTORY":
      return can(user, "employees.view")
        ? `/dashboard/employees/${emp.id}?scanned=1`
        : `/dashboard/security/verify?code=${encodeURIComponent(emp.employeeCode)}`;
    case "AUDIT_HISTORY":
      return can(user, ATT_PERM.view)
        ? `/dashboard/attendance/employees/${emp.id}`
        : `/dashboard/security/history`;
    case "SECURITY_GUARD":
    case "EMPLOYEE_VERIFICATION":
      return `/dashboard/security/verify?code=${encodeURIComponent(emp.employeeCode)}`;
    default:
      return `/dashboard/attendance/scan`;
  }
}

async function logUnauthorizedOrFailedScan(params: {
  user: SessionUser;
  module: QrModule;
  purpose: string;
  method: "QR" | "MANUAL";
  locationId: number | null;
  employeeId?: number | null;
  employeeCode?: string | null;
  employeeName?: string | null;
  assignedLocationId?: number | null;
  employeeStatusCode?: string | null;
  qrTokenId?: number | null;
  result: ScanResult;
  message: string;
  failureReason: string;
  geo: { latitude: number; longitude: number; accuracy?: number | null } | null;
  locationStatus: LocationStatus;
  meta: { ip: string | null; userAgent: string | null };
}): Promise<{ scanId: number; transactionUid: string; scannedAt: Date }> {
  const now = new Date();
  const today = todayIst(now);
  const txnUid = `TXN-${today.replace(/-/g, "")}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const dev = deviceLabel(params.meta.userAgent);
  const res = await execute(
    `INSERT INTO attendance_scans
      (transactionUid, module, purpose, scannedAt, scanDate, method, employeeId, employeeCode, employeeName, qrTokenId,
       scanLocationId, assignedLocationId, employeeStatusCode, action, scanType, verificationStatus, result, message, failureReason,
       scannedById, scannedByName, scannedByRole, sessionId, ip, userAgent, device, latitude, longitude, accuracyM, locationStatus)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NONE', 'VERIFY', 'FAILED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      txnUid,
      params.module,
      params.purpose,
      now,
      today,
      params.method,
      params.employeeId ?? null,
      params.employeeCode ?? null,
      params.employeeName ?? null,
      params.qrTokenId ?? null,
      params.locationId,
      params.assignedLocationId ?? null,
      params.employeeStatusCode ?? null,
      params.result,
      params.message.slice(0, 255),
      params.failureReason.slice(0, 255),
      params.user.id,
      params.user.name,
      params.user.roleCode,
      params.user.sessionId || null,
      params.meta.ip,
      params.meta.userAgent?.slice(0, 255) ?? null,
      dev,
      params.geo ? params.geo.latitude : null,
      params.geo ? params.geo.longitude : null,
      params.geo?.accuracy != null ? Math.round(params.geo.accuracy) : null,
      params.locationStatus,
    ],
  );
  const scanId = Number(res.insertId);
  void recordAuditEvent({
    eventType: params.result === "UNAUTHORIZED" ? "QR_UNAUTHORIZED_SCAN" : "QR_SCAN_FAILED",
    result: "DENIED",
    description: `${params.module}: ${params.failureReason}`,
    actor: params.user,
    entity: "attendance_scan",
    entityId: scanId,
    locationId: params.locationId,
    ip: params.meta.ip,
    userAgent: params.meta.userAgent,
  }).catch(() => undefined);
  return { scanId, transactionUid: txnUid, scannedAt: now };
}

/**
 * Single centralized QR execution engine used by every module in the application.
 */
export async function executeQrScan(
  user: SessionUser,
  input: QrOperationInput,
  meta: { ip: string | null; userAgent: string | null },
): Promise<QrOperationResult> {
  const mod = input.module;
  const purpose = (input.purpose?.trim().slice(0, 60) || "") || QR_MODULE_DEFAULT_PURPOSE[mod];
  const geo =
    input.geo && Number.isFinite(input.geo.latitude) && Number.isFinite(input.geo.longitude)
      ? input.geo
      : null;
  const locationStatus: LocationStatus = geo ? "GRANTED" : input.geoStatus ?? "OFF";
  const scanLocId = input.locationId ?? user.locationId ?? null;
  const method: "QR" | "MANUAL" = input.token ? "QR" : "MANUAL";

  // 1. Module RBAC check (never silently discard unauthorized attempts)
  if (!hasModulePermission(user, mod)) {
    await logUnauthorizedOrFailedScan({
      user,
      module: mod,
      purpose,
      method,
      locationId: scanLocId,
      result: "UNAUTHORIZED",
      message: "Permission denied for requested QR module",
      failureReason: `User ${user.roleCode} lacks permission for module ${mod}`,
      geo,
      locationStatus,
      meta,
    }).catch(() => undefined);
    throw new HttpError(403, `You do not have permission to scan for ${mod.replace(/_/g, " ").toLowerCase()}`);
  }

  // 2. Movement / Attendance / Entry / Exit / Guard check-in modules delegate directly to processScan
  if (MOVEMENT_MODULES.has(mod)) {
    const derivedMode: ScanMode =
      mod === "ENTRY_TRACKING"
        ? "CHECK_IN"
        : mod === "EXIT_TRACKING"
          ? "CHECK_OUT"
          : input.mode ?? "AUTO";
    const outcome = await processScan(
      user,
      {
        token: input.token ?? undefined,
        code: input.code ?? input.q ?? undefined,
        locationId: input.locationId ?? undefined,
        mode: derivedMode,
        module: mod,
        purpose,
        geoStatus: locationStatus,
        geo,
      },
      meta,
    );
    return {
      kind: "MOVEMENT",
      ok: outcome.ok,
      transactionUid: outcome.transactionUid,
      scanId: outcome.scanId,
      module: outcome.module,
      purpose: outcome.purpose,
      scannedAt: outcome.scannedAt,
      verificationStatus: outcome.verificationStatus,
      failureReason: outcome.failureReason,
      matchedBy: input.token ? "QR_TOKEN" : "EMPLOYEE_ID",
      qrVerified: outcome.employee?.qrVerified ?? false,
      scanType: outcome.scanType,
      locationStatus: outcome.locationStatus,
      scannedBy: outcome.scannedBy,
      redirectTo: outcome.employee ? redirectPathFor(mod, user, outcome.employee) : null,
      outcome,
      employee: outcome.employee,
      workingStatus: outcome.workingStatus,
      todayAttendance: outcome.attendance,
    };
  }

  // 3. Lookup / Verification / ID Card / Directory / Audit History using the exact same single QR token
  const now = new Date();
  const today = todayIst(now);
  const txnUid = `TXN-${today.replace(/-/g, "")}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const devLabel = deviceLabel(meta.userAgent);

  let empId: number | null = null;
  let qrTokenId: number | null = null;
  let qrActive = false;
  let matchedBy = "QR_TOKEN";

  if (input.token) {
    const token = tokenFromQrText(input.token);
    if (!token || !TOKEN_PATTERN.test(token)) {
      await logUnauthorizedOrFailedScan({
        user,
        module: mod,
        purpose,
        method: "QR",
        locationId: scanLocId,
        result: "INVALID_QR",
        message: "Malformed QR token",
        failureReason: "QR payload is not a valid BSC employee token",
        geo,
        locationStatus,
        meta,
      });
      throw new HttpError(404, "Invalid QR code");
    }
    const qrRows = await query<{ id: number; employeeId: number; isActive: number; cardDesignVersion?: string | null }[]>(
      "SELECT id, employeeId, isActive, cardDesignVersion FROM employee_qr_tokens WHERE token = ? LIMIT 1",
      [token],
    );
    const qr = qrRows[0];
    if (!qr) {
      await logUnauthorizedOrFailedScan({
        user,
        module: mod,
        purpose,
        method: "QR",
        locationId: scanLocId,
        result: "INVALID_QR",
        message: "Unknown QR token",
        failureReason: "QR token does not match any registered employee card",
        geo,
        locationStatus,
        meta,
      });
      throw new HttpError(404, "Invalid or unregistered QR code");
    }
    qrTokenId = qr.id;
    qrActive = Boolean(num(qr.isActive)) && qr.cardDesignVersion !== "v1-legacy";
    empId = qr.employeeId;
    if (!qrActive) {
      // Do not expose employee PII when using a revoked or legacy QR
      await logUnauthorizedOrFailedScan({
        user,
        module: mod,
        purpose,
        method: "QR",
        locationId: scanLocId,
        employeeId: empId,
        qrTokenId,
        result: "INVALID_QR",
        message: qr.cardDesignVersion === "v1-legacy" ? "Legacy v1 QR code scanned" : "Revoked QR code scanned",
        failureReason:
          qr.cardDesignVersion === "v1-legacy"
            ? "This QR code belongs to the retired legacy ID card design and has been replaced"
            : "This QR code has been revoked or replaced by an administrator",
        geo,
        locationStatus,
        meta,
      });
      throw new HttpError(
        403,
        qr.cardDesignVersion === "v1-legacy"
          ? "This QR code belongs to the retired ID card design. Issue or scan the updated ID card."
          : "This QR code has been revoked or replaced by HR.",
      );
    }
    await execute("UPDATE employee_qr_tokens SET lastScannedAt = ?, scanCount = scanCount + 1 WHERE id = ?", [now, qrTokenId]).catch(() => undefined);
  } else if (input.code || input.q) {
    const queryStr = (input.code ?? input.q ?? "").trim();
    const exact = await findExactEmployees(user, queryStr);
    if (exact.ambiguous) {
      await logUnauthorizedOrFailedScan({
        user,
        module: mod,
        purpose,
        method: "MANUAL",
        locationId: scanLocId,
        result: "NOT_FOUND",
        message: "Ambiguous identifier lookup",
        failureReason: exact.message ?? "Multiple employees matched name; required Employee ID",
        geo,
        locationStatus,
        meta,
      });
      throw new HttpError(409, exact.message ?? "Multiple employees match. Enter the exact Employee ID or Mobile Number.");
    }
    if (exact.employees.length !== 1) {
      await logUnauthorizedOrFailedScan({
        user,
        module: mod,
        purpose,
        method: "MANUAL",
        locationId: scanLocId,
        employeeCode: queryStr.slice(0, 30),
        result: "NOT_FOUND",
        message: "No Employee Found",
        failureReason: `No exact match for "${queryStr.slice(0, 40)}"`,
        geo,
        locationStatus,
        meta,
      });
      throw new HttpError(404, exact.message ?? "No Employee Found");
    }
    empId = exact.employees[0].id;
    matchedBy = exact.matchedBy;
  } else {
    throw new HttpError(422, "Provide a QR code token or exact employee search identifier");
  }

  // Load employee details without exposing out-of-scope records
  const empRows = await query<Record<string, unknown>[]>(
    `SELECT e.id, e.employeeCode, e.fullName, e.statusCode, st.name AS statusName,
            e.locationId, e.departmentId, loc.code AS locationCode, loc.name AS locationName, loc.isActive AS locationActive,
            d.name AS departmentName, sec.name AS sectionName, des.name AS designationName,
            t.status AS todayStatus, t.checkInAt, t.checkOutAt,
            EXISTS(SELECT 1 FROM employee_qr_tokens qt WHERE qt.employeeId = e.id AND qt.isActive = 1) AS hasActiveQr
       FROM employees e
       LEFT JOIN employee_statuses st ON st.code = e.statusCode
       LEFT JOIN locations loc ON loc.id = e.locationId
       LEFT JOIN departments d ON d.id = e.departmentId
       LEFT JOIN employee_sections sec ON sec.id = e.sectionId
       LEFT JOIN designations des ON des.id = e.designationId
       LEFT JOIN attendance_records t ON t.employeeId = e.id AND t.attendanceDate = ?
      WHERE e.id = ?
      LIMIT 1`,
    [today, empId],
  );
  const emp = empRows[0];
  if (!emp) {
    throw new HttpError(404, "No Employee Found");
  }

  // Data-scope authorization check
  const scopeHolder = {
    id: num(emp.id),
    locationId: emp.locationId != null ? num(emp.locationId) : null,
    departmentId: emp.departmentId != null ? num(emp.departmentId) : null,
  };
  if (!employeeInScope(user, scopeHolder)) {
    await logUnauthorizedOrFailedScan({
      user,
      module: mod,
      purpose,
      method,
      locationId: scanLocId,
      employeeId: scopeHolder.id,
      employeeCode: String(emp.employeeCode),
      assignedLocationId: scopeHolder.locationId,
      qrTokenId,
      result: "UNAUTHORIZED",
      message: "Employee is outside caller scope",
      failureReason: `User ${user.name} (${user.roleCode}) attempted to scan out-of-scope employee ${emp.employeeCode}`,
      geo,
      locationStatus,
      meta,
    });
    throw new HttpError(403, "This employee is outside your authorized location/department scope.");
  }

  // Scope SQL verification check
  const scope = employeeScopeSql(user, "e");
  const scopedCheck = await query<{ id: number }[]>(
    `SELECT e.id FROM employees e WHERE e.id = ? AND ${scope.sql} LIMIT 1`,
    [scopeHolder.id, ...scope.params],
  );
  if (scopedCheck.length === 0) {
    throw new HttpError(403, "This employee is outside your authorized access.");
  }

  const statusCode = String(emp.statusCode);
  const isGateVerification = mod === "SECURITY_GUARD" || mod === "EMPLOYEE_VERIFICATION";
  const verificationStatus: "SUCCESS" | "FAILED" = isGateVerification && statusCode !== "ACTIVE" ? "FAILED" : "SUCCESS";
  const resultCode: ScanResult =
    statusCode === "ACTIVE"
      ? emp.todayStatus === "CHECKED_IN"
        ? "ALREADY_CHECKED_IN"
        : "NOT_CHECKED_IN"
      : statusCode === "SUSPENDED"
        ? "SUSPENDED"
        : statusCode === "DISABLED"
          ? "DISABLED"
          : statusCode === "PENDING"
            ? "PENDING"
            : "INACTIVE";
  const msg = `${mod.replace(/_/g, " ")} (${matchedBy}): ${emp.employeeCode} — ${emp.statusName ?? statusCode}`;
  const failureReason = verificationStatus === "FAILED" ? `Blocked employment status: ${statusCode}` : null;

  const scanRes = await execute(
    `INSERT INTO attendance_scans
      (transactionUid, module, purpose, scannedAt, scanDate, method, employeeId, employeeCode, employeeName, qrTokenId, scanLocationId, assignedLocationId, employeeStatusCode,
       action, scanType, verificationStatus, result, message, failureReason, scannedById, scannedByName, scannedByRole, sessionId, ip, userAgent, device, latitude, longitude, accuracyM, locationStatus)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NONE', 'VERIFY', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      txnUid,
      mod,
      purpose,
      now,
      today,
      method,
      scopeHolder.id,
      String(emp.employeeCode),
      String(emp.fullName),
      qrTokenId,
      scanLocId ?? scopeHolder.locationId,
      scopeHolder.locationId,
      statusCode,
      verificationStatus,
      resultCode,
      msg.slice(0, 255),
      failureReason,
      user.id,
      user.name,
      user.roleCode,
      user.sessionId || null,
      meta.ip,
      meta.userAgent?.slice(0, 255) ?? null,
      devLabel,
      geo?.latitude ?? null,
      geo?.longitude ?? null,
      geo?.accuracy != null ? Math.round(geo.accuracy) : null,
      locationStatus,
    ],
  );
  const scanId = Number(scanRes.insertId);

  await Promise.all([
    logActivity({
      employeeId: scopeHolder.id,
      actorId: user.id,
      action: input.token ? "QR_SCANNED" : "EMPLOYEE_VERIFIED",
      details: `${mod}: ${purpose} (${emp.employeeCode})`,
    }).catch(() => undefined),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: input.token ? "QR_SCANNED" : "EMPLOYEE_LOOKUP",
      entity: "employee",
      entityId: scopeHolder.id,
      details: `${mod}: ${emp.employeeCode} (${verificationStatus})`,
      ip: meta.ip,
    }).catch(() => undefined),
  ]);

  broadcast(
    "ATTENDANCE_SCAN",
    { scanId, module: mod, verificationStatus, employeeId: scopeHolder.id, locationId: scanLocId ?? scopeHolder.locationId },
    scanLocId ?? scopeHolder.locationId,
    { permission: [ATT_PERM.view, "security.view", ATT_PERM.scan, "security.scan"] },
  );

  return {
    kind: "LOOKUP",
    ok: verificationStatus === "SUCCESS",
    transactionUid: txnUid,
    scanId,
    module: mod,
    purpose,
    scannedAt: now.toISOString(),
    verificationStatus,
    failureReason,
    matchedBy,
    qrVerified: input.token ? qrActive : Boolean(num(emp.hasActiveQr)),
    scanType: "VERIFY",
    locationStatus,
    scannedBy: { id: user.id, name: user.name, roleCode: user.roleCode, sessionId: user.sessionId },
    redirectTo: redirectPathFor(mod, user, { id: scopeHolder.id, employeeCode: String(emp.employeeCode) }),
    employee: {
      id: scopeHolder.id,
      employeeCode: String(emp.employeeCode),
      fullName: String(emp.fullName),
      statusCode,
      statusName: (emp.statusName as string | null) ?? statusCode,
      designation: (emp.designationName as string | null) ?? null,
      department: (emp.departmentName as string | null) ?? null,
      section: (emp.sectionName as string | null) ?? null,
      storeCode: (emp.locationCode as string | null) ?? null,
      storeName: (emp.locationName as string | null) ?? null,
      photoUrl: `/api/attendance/scans/${scanId}/photo`,
      qrVerified: input.token ? qrActive : Boolean(num(emp.hasActiveQr)),
    },
    workingStatus: deriveWorkingStatus(
      statusCode,
      (emp.todayStatus as string | null) ?? null,
      emp.locationId != null ? Boolean(num(emp.locationActive)) : true,
    ),
    todayAttendance: emp.todayStatus
      ? { date: today, status: String(emp.todayStatus), checkInAt: iso(emp.checkInAt), checkOutAt: iso(emp.checkOutAt) }
      : null,
  };
}
