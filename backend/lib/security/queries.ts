/**
 * Security Guard Dashboard, Entry & Exit Transactions, and Complete Scan Audit History.
 * Every query reads live MySQL records scoped strictly to the signed-in user, and
 * employee verification delegates directly to the centralized single-QR engine.
 */
import { query } from "../../database/connection";
import type { SessionUser } from "../auth";
import { todayIst } from "../date";
import { findExactEmployees } from "../exact-search";
import { QR_MODULES, REJECTED_RESULTS, type QrModule } from "../attendance/constants";
import { employeeScopeSql, iso, loadDuplicateScanInterval, num, scanScopeSql, type DateRange } from "../attendance/common";
import { visibleStores } from "../attendance/queries";
import { executeQrScan } from "../qr-engine";

const REJECTED_SQL = `('${REJECTED_RESULTS.join("','")}')`;

export type SecurityDashboardFilters = {
  locationId: number | null;
  guardId: number | null;
  q: string | null;
  module: QrModule | "ALL";
  scanType: "ALL" | "ENTRY" | "EXIT" | "VERIFY";
  verificationStatus: "ALL" | "SUCCESS" | "FAILED";
};

export async function securityDashboard(user: SessionUser, range: DateRange, filters: SecurityDashboardFilters) {
  const today = todayIst();
  const scope = employeeScopeSql(user, "e");
  const scanScope = scanScopeSql(user, "s", "e");
  const locClause = filters.locationId ? " AND e.locationId = ?" : "";
  const locParams = filters.locationId ? [filters.locationId] : [];

  // 1. Registered, active & currently inside organization (from actual DB state)
  const [empRow] = await query<Record<string, unknown>[]>(
    `SELECT COUNT(*) AS totalRegistered,
            SUM(e.statusCode = 'ACTIVE') AS totalActive,
            SUM(e.statusCode = 'ACTIVE' AND t.status = 'CHECKED_IN') AS currentlyInside
       FROM employees e
       LEFT JOIN attendance_records t ON t.employeeId = e.id AND t.attendanceDate = ?
      WHERE ${scope.sql}${locClause}`,
    [today, ...scope.params, ...locParams],
  );

  // Resolve exact employee filter if q is given
  let exactEmpId: number | null = null;
  let searchMeta: { matchedBy: string; ambiguous: boolean; message: string | null } = {
    matchedBy: "NONE",
    ambiguous: false,
    message: null,
  };
  if (filters.q) {
    const exact = await findExactEmployees(user, filters.q, { locationId: filters.locationId });
    searchMeta = { matchedBy: exact.matchedBy, ambiguous: exact.ambiguous, message: exact.message };
    exactEmpId = exact.employees.length === 1 ? exact.employees[0].id : -1;
  }

  // 2. Scan counts + Guard-wise / Location-wise / Module-wise breakdowns
  const txWhere = ["s.scanDate BETWEEN ? AND ?", scanScope.sql];
  const txParams: unknown[] = [range.from, range.to, ...scanScope.params];
  if (filters.locationId) {
    txWhere.push("s.scanLocationId = ?");
    txParams.push(filters.locationId);
  }
  if (filters.guardId) {
    txWhere.push("s.scannedById = ?");
    txParams.push(filters.guardId);
  }
  if (exactEmpId !== null) {
    txWhere.push("s.employeeId = ?");
    txParams.push(exactEmpId);
  }
  if (filters.module !== "ALL") {
    txWhere.push("COALESCE(s.module, 'ATTENDANCE') = ?");
    txParams.push(filters.module);
  }
  if (filters.scanType !== "ALL") {
    txWhere.push("s.scanType = ?");
    txParams.push(filters.scanType);
  }
  if (filters.verificationStatus !== "ALL") {
    txWhere.push("s.verificationStatus = ?");
    txParams.push(filters.verificationStatus);
  }

  const whereSql = txWhere.join(" AND ");

  const [scanStats] = await query<Record<string, unknown>[]>(
    `SELECT COUNT(*) AS totalScans,
            SUM(s.scanType = 'ENTRY' OR s.result = 'CHECKED_IN') AS enteredCount,
            SUM(s.scanType = 'EXIT' OR s.result = 'CHECKED_OUT') AS exitedCount,
            SUM(s.verificationStatus = 'SUCCESS' OR s.result IN ('CHECKED_IN', 'CHECKED_OUT', 'ALREADY_CHECKED_IN', 'ALREADY_CHECKED_OUT')) AS successfulScans,
            SUM(s.verificationStatus = 'FAILED' OR s.result IN ${REJECTED_SQL}) AS failedScans,
            SUM(s.result = 'UNAUTHORIZED') AS unauthorizedAttempts,
            SUM(s.employeeStatusCode = 'SUSPENDED') AS suspendedDetected,
            SUM(s.employeeStatusCode = 'TERMINATED') AS terminatedDetected
       FROM attendance_scans s
       LEFT JOIN employees e ON e.id = s.employeeId
      WHERE ${whereSql}`,
    txParams,
  );

  // Guard-wise activity
  const byGuardRows = await query<Record<string, unknown>[]>(
    `SELECT s.scannedById AS guardId, COALESCE(s.scannedByName, 'Unknown') AS guardName, s.scannedByRole AS guardRole,
            COUNT(*) AS totalScans,
            SUM(s.verificationStatus = 'SUCCESS') AS successfulScans,
            SUM(s.verificationStatus = 'FAILED') AS failedScans,
            SUM(s.scanType = 'ENTRY') AS entries,
            SUM(s.scanType = 'EXIT') AS exits,
            MAX(s.scannedAt) AS lastScannedAt
       FROM attendance_scans s
       LEFT JOIN employees e ON e.id = s.employeeId
      WHERE ${whereSql} AND s.scannedById IS NOT NULL
      GROUP BY s.scannedById, s.scannedByName, s.scannedByRole
      ORDER BY totalScans DESC, guardName ASC
      LIMIT 25`,
    txParams,
  );

  // Location-wise activity
  const byLocationRows = await query<Record<string, unknown>[]>(
    `SELECT s.scanLocationId AS locationId, COALESCE(loc.code, 'UNASSIGNED') AS storeCode, COALESCE(loc.name, 'Unassigned Gate') AS storeName,
            COUNT(*) AS totalScans,
            SUM(s.verificationStatus = 'SUCCESS') AS successfulScans,
            SUM(s.verificationStatus = 'FAILED') AS failedScans,
            SUM(s.scanType = 'ENTRY') AS entries,
            SUM(s.scanType = 'EXIT') AS exits
       FROM attendance_scans s
       LEFT JOIN employees e ON e.id = s.employeeId
       LEFT JOIN locations loc ON loc.id = s.scanLocationId
      WHERE ${whereSql}
      GROUP BY s.scanLocationId, loc.code, loc.name
      ORDER BY totalScans DESC, storeCode ASC`,
    txParams,
  );

  // Module-wise activity
  const byModuleRows = await query<Record<string, unknown>[]>(
    `SELECT COALESCE(s.module, 'ATTENDANCE') AS module,
            COUNT(*) AS totalScans,
            SUM(s.verificationStatus = 'SUCCESS') AS successfulScans,
            SUM(s.verificationStatus = 'FAILED') AS failedScans
       FROM attendance_scans s
       LEFT JOIN employees e ON e.id = s.employeeId
      WHERE ${whereSql}
      GROUP BY COALESCE(s.module, 'ATTENDANCE')
      ORDER BY totalScans DESC`,
    txParams,
  );

  // Latest scanning activities
  const latestScans = await query<Record<string, unknown>[]>(
    `SELECT s.id, COALESCE(s.transactionUid, CONCAT('SCN-', s.id)) AS transactionUid,
            COALESCE(s.module, 'ATTENDANCE') AS module, COALESCE(s.purpose, 'ATTENDANCE_SCAN') AS purpose, s.failureReason,
            s.scannedAt, DATE_FORMAT(s.scanDate, '%Y-%m-%d') AS scanDate,
            s.method, s.scanType, s.verificationStatus, s.result, s.message,
            s.employeeId, s.employeeCode, s.employeeName, s.employeeStatusCode,
            s.scannedById, s.scannedByName, s.scannedByRole, s.sessionId,
            s.device, s.ip, s.latitude, s.longitude, s.accuracyM, s.locationStatus,
            loc.code AS scanStoreCode, loc.name AS scanStoreName,
            al.code AS assignedStoreCode, al.name AS assignedStoreName
       FROM attendance_scans s
       LEFT JOIN employees e ON e.id = s.employeeId
       LEFT JOIN locations loc ON loc.id = s.scanLocationId
       LEFT JOIN locations al ON al.id = s.assignedLocationId
      WHERE ${whereSql}
      ORDER BY s.scannedAt DESC, s.id DESC
      LIMIT 25`,
    txParams,
  );

  const guards = await query<{ id: number; name: string; roleCode: string }[]>(
    `SELECT u.id, u.name, r.code AS roleCode
       FROM users u
       INNER JOIN roles r ON r.id = u.roleId
      WHERE u.status = 'ACTIVE'
        AND (r.code IN ('SECURITY_GUARD', 'HR_ADMIN', 'HR_EXECUTIVE', 'STORE_MANAGER', 'LOCATION_MANAGER', 'ADMIN', 'SUPER_ADMIN'))
      ORDER BY u.name ASC`,
  ).catch(() => []);

  const [stores, duplicateScanIntervalSeconds] = await Promise.all([
    visibleStores(user),
    loadDuplicateScanInterval(),
  ]);

  return {
    range: { preset: range.preset, from: range.from, to: range.to },
    today,
    counts: {
      totalRegistered: num(empRow?.totalRegistered),
      totalActive: num(empRow?.totalActive),
      currentlyInside: num(empRow?.currentlyInside),
      enteredCount: num(scanStats?.enteredCount),
      exitedCount: num(scanStats?.exitedCount),
      totalScans: num(scanStats?.totalScans),
      successfulScans: num(scanStats?.successfulScans),
      failedScans: num(scanStats?.failedScans),
      unauthorizedAttempts: num(scanStats?.unauthorizedAttempts),
      suspendedDetected: num(scanStats?.suspendedDetected),
      terminatedDetected: num(scanStats?.terminatedDetected),
    },
    byGuard: byGuardRows.map((r) => ({
      guardId: num(r.guardId),
      guardName: String(r.guardName),
      guardRole: (r.guardRole as string | null) ?? null,
      totalScans: num(r.totalScans),
      successfulScans: num(r.successfulScans),
      failedScans: num(r.failedScans),
      entries: num(r.entries),
      exits: num(r.exits),
      lastScannedAt: iso(r.lastScannedAt),
    })),
    byLocation: byLocationRows.map((r) => ({
      locationId: r.locationId != null ? num(r.locationId) : null,
      storeCode: String(r.storeCode),
      storeName: String(r.storeName),
      totalScans: num(r.totalScans),
      successfulScans: num(r.successfulScans),
      failedScans: num(r.failedScans),
      entries: num(r.entries),
      exits: num(r.exits),
    })),
    byModule: byModuleRows.map((r) => ({
      module: String(r.module),
      totalScans: num(r.totalScans),
      successfulScans: num(r.successfulScans),
      failedScans: num(r.failedScans),
    })),
    recentScans: latestScans.map(mapAuditScanRow),
    stores,
    guards,
    modules: [...QR_MODULES],
    duplicateScanIntervalSeconds,
    searchMeta,
  };
}

export async function entryExitTransactions(
  user: SessionUser,
  range: DateRange,
  opts: { locationId: number | null; guardId: number | null; q: string | null; transactionType: "ALL" | "ENTRY" | "EXIT"; page: number; pageSize: number },
) {
  const scope = scanScopeSql(user, "t", "e");
  const where = ["t.transactionDate BETWEEN ? AND ?", scope.sql];
  const params: unknown[] = [range.from, range.to, ...scope.params];

  let searchMeta: { matchedBy: string; ambiguous: boolean; message: string | null } = {
    matchedBy: "NONE",
    ambiguous: false,
    message: null,
  };
  if (opts.q) {
    const exact = await findExactEmployees(user, opts.q, { locationId: opts.locationId });
    searchMeta = { matchedBy: exact.matchedBy, ambiguous: exact.ambiguous, message: exact.message };
    if (exact.employees.length !== 1) {
      return { total: 0, page: opts.page, pageSize: opts.pageSize, rows: [], searchMeta };
    }
    where.push("t.employeeId = ?");
    params.push(exact.employees[0].id);
  }
  if (opts.locationId) {
    where.push("t.locationId = ?");
    params.push(opts.locationId);
  }
  if (opts.guardId) {
    where.push("t.securityGuardId = ?");
    params.push(opts.guardId);
  }
  if (opts.transactionType !== "ALL") {
    where.push("t.transactionType = ?");
    params.push(opts.transactionType);
  }

  const [countRow] = await query<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM entry_exit_transactions t LEFT JOIN employees e ON e.id = t.employeeId WHERE ${where.join(" AND ")}`,
    params,
  );
  const rows = await query<Record<string, unknown>[]>(
    `SELECT t.id, t.transactionUid, COALESCE(t.module, 'SECURITY_GUARD') AS module, COALESCE(t.purpose, 'GATE_MOVEMENT') AS purpose,
            t.scanId, t.employeeId, t.employeeCode, t.employeeName, t.employeeStatusCode,
            t.securityGuardId, t.securityGuardName, t.loginSessionId, t.locationId,
            loc.code AS storeCode, loc.name AS storeName,
            t.transactionType, DATE_FORMAT(t.transactionDate, '%Y-%m-%d') AS transactionDate, t.transactionAt,
            t.device, t.ip, t.latitude, t.longitude, t.accuracyM, t.locationStatus, t.remarks
       FROM entry_exit_transactions t
       LEFT JOIN employees e ON e.id = t.employeeId
       LEFT JOIN locations loc ON loc.id = t.locationId
      WHERE ${where.join(" AND ")}
      ORDER BY t.transactionAt DESC, t.id DESC
      LIMIT ? OFFSET ?`,
    [...params, opts.pageSize, (opts.page - 1) * opts.pageSize],
  );

  return {
    total: num(countRow?.n),
    page: opts.page,
    pageSize: opts.pageSize,
    searchMeta,
    rows: rows.map((r) => ({
      id: num(r.id),
      transactionUid: String(r.transactionUid),
      module: String(r.module),
      purpose: String(r.purpose),
      scanId: num(r.scanId),
      employeeId: num(r.employeeId),
      employeeCode: String(r.employeeCode),
      employeeName: String(r.employeeName),
      employeeStatusCode: String(r.employeeStatusCode),
      securityGuardId: num(r.securityGuardId),
      securityGuardName: String(r.securityGuardName),
      loginSessionId: (r.loginSessionId as string | null) ?? null,
      locationId: r.locationId != null ? num(r.locationId) : null,
      storeCode: (r.storeCode as string | null) ?? null,
      storeName: (r.storeName as string | null) ?? null,
      transactionType: String(r.transactionType) as "ENTRY" | "EXIT",
      transactionDate: String(r.transactionDate),
      transactionAt: iso(r.transactionAt),
      device: (r.device as string | null) ?? null,
      ip: (r.ip as string | null) ?? null,
      geo: r.latitude != null ? { latitude: Number(r.latitude), longitude: Number(r.longitude), accuracy: r.accuracyM != null ? num(r.accuracyM) : null } : null,
      locationStatus: String(r.locationStatus ?? "OFF"),
      remarks: (r.remarks as string | null) ?? null,
    })),
  };
}

export async function scanAuditHistory(
  user: SessionUser,
  range: DateRange,
  opts: {
    locationId: number | null;
    guardId: number | null;
    q: string | null;
    module: QrModule | "ALL";
    scanType: "ALL" | "ENTRY" | "EXIT" | "VERIFY";
    verificationStatus: "ALL" | "SUCCESS" | "FAILED";
    page: number;
    pageSize: number;
  },
) {
  const scope = scanScopeSql(user, "s", "e");
  const where = ["s.scanDate BETWEEN ? AND ?", scope.sql];
  const params: unknown[] = [range.from, range.to, ...scope.params];

  let searchMeta: { matchedBy: string; ambiguous: boolean; message: string | null } = {
    matchedBy: "NONE",
    ambiguous: false,
    message: null,
  };
  if (opts.q) {
    const exact = await findExactEmployees(user, opts.q, { locationId: opts.locationId });
    searchMeta = { matchedBy: exact.matchedBy, ambiguous: exact.ambiguous, message: exact.message };
    if (exact.employees.length !== 1) {
      return { total: 0, page: opts.page, pageSize: opts.pageSize, rows: [], searchMeta };
    }
    where.push("s.employeeId = ?");
    params.push(exact.employees[0].id);
  }
  if (opts.locationId) {
    where.push("s.scanLocationId = ?");
    params.push(opts.locationId);
  }
  if (opts.guardId) {
    where.push("s.scannedById = ?");
    params.push(opts.guardId);
  }
  if (opts.module !== "ALL") {
    where.push("COALESCE(s.module, 'ATTENDANCE') = ?");
    params.push(opts.module);
  }
  if (opts.scanType !== "ALL") {
    where.push("s.scanType = ?");
    params.push(opts.scanType);
  }
  if (opts.verificationStatus !== "ALL") {
    where.push("s.verificationStatus = ?");
    params.push(opts.verificationStatus);
  }

  const [countRow] = await query<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM attendance_scans s LEFT JOIN employees e ON e.id = s.employeeId WHERE ${where.join(" AND ")}`,
    params,
  );
  const rows = await query<Record<string, unknown>[]>(
    `SELECT s.id, COALESCE(s.transactionUid, CONCAT('SCN-', s.id)) AS transactionUid,
            COALESCE(s.module, 'ATTENDANCE') AS module, COALESCE(s.purpose, 'ATTENDANCE_SCAN') AS purpose, s.failureReason,
            s.scannedAt, DATE_FORMAT(s.scanDate, '%Y-%m-%d') AS scanDate,
            s.method, s.scanType, s.verificationStatus, s.result, s.message,
            s.employeeId, s.employeeCode, s.employeeName, s.employeeStatusCode,
            s.scannedById, s.scannedByName, s.scannedByRole, s.sessionId,
            s.device, s.ip, s.latitude, s.longitude, s.accuracyM, s.locationStatus,
            loc.code AS scanStoreCode, loc.name AS scanStoreName,
            al.code AS assignedStoreCode, al.name AS assignedStoreName
       FROM attendance_scans s
       LEFT JOIN employees e ON e.id = s.employeeId
       LEFT JOIN locations loc ON loc.id = s.scanLocationId
       LEFT JOIN locations al ON al.id = s.assignedLocationId
      WHERE ${where.join(" AND ")}
      ORDER BY s.scannedAt DESC, s.id DESC
      LIMIT ? OFFSET ?`,
    [...params, opts.pageSize, (opts.page - 1) * opts.pageSize],
  );

  return {
    total: num(countRow?.n),
    page: opts.page,
    pageSize: opts.pageSize,
    searchMeta,
    rows: rows.map(mapAuditScanRow),
  };
}

function mapAuditScanRow(r: Record<string, unknown>) {
  return {
    id: num(r.id),
    transactionUid: String(r.transactionUid),
    module: String(r.module ?? "ATTENDANCE"),
    purpose: String(r.purpose ?? "ATTENDANCE_SCAN"),
    failureReason: (r.failureReason as string | null) ?? null,
    scannedAt: iso(r.scannedAt),
    scanDate: String(r.scanDate),
    method: String(r.method),
    scanType: String(r.scanType ?? "VERIFY") as "ENTRY" | "EXIT" | "VERIFY",
    verificationStatus: String(r.verificationStatus ?? "FAILED") as "SUCCESS" | "FAILED",
    result: String(r.result),
    message: (r.message as string | null) ?? null,
    employeeId: r.employeeId != null ? num(r.employeeId) : null,
    employeeCode: (r.employeeCode as string | null) ?? null,
    employeeName: (r.employeeName as string | null) ?? null,
    employeeStatusCode: (r.employeeStatusCode as string | null) ?? null,
    scannedById: r.scannedById != null ? num(r.scannedById) : null,
    scannedByName: (r.scannedByName as string | null) ?? null,
    scannedByRole: (r.scannedByRole as string | null) ?? null,
    sessionId: (r.sessionId as string | null) ?? null,
    scanStoreCode: (r.scanStoreCode as string | null) ?? null,
    scanStoreName: (r.scanStoreName as string | null) ?? null,
    assignedStoreCode: (r.assignedStoreCode as string | null) ?? null,
    assignedStoreName: (r.assignedStoreName as string | null) ?? null,
    device: (r.device as string | null) ?? null,
    ip: (r.ip as string | null) ?? null,
    locationStatus: String(r.locationStatus ?? "OFF"),
    geo: r.latitude != null ? { latitude: Number(r.latitude), longitude: Number(r.longitude), accuracy: r.accuracyM != null ? num(r.accuracyM) : null } : null,
    photoUrl: r.employeeId != null ? `/api/attendance/scans/${r.id}/photo` : null,
  };
}

/**
 * Employee Verification Desk delegates directly to the centralized single-QR engine.
 */
export async function verifyEmployeeIdentity(
  user: SessionUser,
  input: { token?: string; q?: string; locationId?: number | null; geo?: { latitude: number; longitude: number; accuracy?: number | null } | null; geoStatus?: "GRANTED" | "DENIED" | "UNAVAILABLE" | "OFF" },
  meta: { ip: string | null; userAgent: string | null },
) {
  const res = await executeQrScan(
    user,
    {
      module: "EMPLOYEE_VERIFICATION",
      purpose: "VERIFY_STATUS",
      token: input.token,
      q: input.q,
      locationId: input.locationId,
      geoStatus: input.geoStatus,
      geo: input.geo,
    },
    meta,
  );
  return {
    transactionUid: res.transactionUid,
    scanId: res.scanId,
    module: res.module,
    purpose: res.purpose,
    scannedAt: res.scannedAt,
    matchedBy: res.matchedBy,
    qrVerified: res.qrVerified,
    verificationStatus: res.verificationStatus,
    failureReason: res.failureReason,
    locationStatus: res.locationStatus,
    scannedBy: res.scannedBy,
    employee: res.employee!,
    workingStatus: res.workingStatus!,
    todayAttendance: res.todayAttendance
      ? { status: res.todayAttendance.status, checkInAt: res.todayAttendance.checkInAt, checkOutAt: res.todayAttendance.checkOutAt }
      : null,
  };
}
