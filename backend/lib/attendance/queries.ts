/**
 * Employee Scan & Attendance: dashboard counts, live tracking list, employee
 * history, scan log and alerts. Every query is limited to the user's scope.
 */
import { query } from "../../database/connection";
import type { SessionUser } from "../auth";
import { HttpError } from "../http";
import { todayIst } from "../date";
import { INACTIVE_STATUS_CODES, REJECTED_RESULTS, WORKING_STATUSES, deriveWorkingStatus, type WorkingStatus } from "./constants";
import { findExactEmployees } from "../exact-search";
import { employeeScopeSql, iso, likeParam, locationVisibleSql, num, scanScopeSql, workingStatusSql, type DateRange } from "./common";

const INACTIVE_SQL = `('${INACTIVE_STATUS_CODES.join("','")}')`;
const REJECTED_SQL = `('${REJECTED_RESULTS.join("','")}')`;

export type Counts = {
  totalRegistered: number;
  active: number;
  checkedIn: number;
  totalCheckIns: number;
  checkedOut: number;
  currentlyWorking: number;
  notCheckedIn: number;
  onLeave: number;
  inactive: number;
  disabled: number;
  unassigned: number;
  invalidScans: number;
};

const emptyCounts = (): Counts => ({
  totalRegistered: 0, active: 0, checkedIn: 0, totalCheckIns: 0, checkedOut: 0, currentlyWorking: 0,
  notCheckedIn: 0, onLeave: 0, inactive: 0, disabled: 0, unassigned: 0, invalidScans: 0,
});

/** Visible stores (BEL, DAV, SHI, …) for filters and the store breakdown. */
export async function visibleStores(user: SessionUser) {
  const params: unknown[] = [];
  let where = "isStore = 1";
  if (user.scopeLocationIds.length) {
    where += " AND id IN (?)";
    params.push(user.scopeLocationIds);
  }
  const rows = await query<{ id: number; code: string; name: string; isActive: number }[]>(
    `SELECT id, code, name, isActive FROM locations WHERE ${where} ORDER BY sortOrder, code`,
    params,
  );
  return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, isActive: Boolean(num(r.isActive)) }));
}

/**
 * Headline counts for the range, overall and per store, plus a per-day series.
 * "Currently working" is always as of now; "not checked in" means active
 * employees without any check-in in the range.
 */
export async function summary(user: SessionUser, range: DateRange, locationId: number | null) {
  const scope = employeeScopeSql(user, "e");
  const locFilter = locationId ? " AND e.locationId = ?" : "";
  const locParams = locationId ? [locationId] : [];
  const today = todayIst();

  const perStore = await query<Record<string, unknown>[]>(
    `SELECT e.locationId,
            COUNT(*) AS totalRegistered,
            SUM(e.statusCode = 'ACTIVE') AS active,
            SUM(e.statusCode = 'ON_LEAVE') AS onLeave,
            SUM(e.statusCode IN ${INACTIVE_SQL}) AS inactive,
            SUM(e.statusCode IN ('DISABLED', 'TRANSFERRED') OR (e.locationId IS NOT NULL AND loc.isActive = 0)) AS disabled,
            SUM(e.locationId IS NULL) AS unassigned,
            SUM(rng.employeeId IS NOT NULL) AS checkedIn,
            SUM(COALESCE(rng.records, 0)) AS totalCheckIns,
            SUM(COALESCE(rng.checkedOut, 0)) AS checkedOut,
            SUM(e.statusCode = 'ACTIVE' AND rng.employeeId IS NULL) AS notCheckedIn,
            SUM(e.statusCode = 'ACTIVE' AND t.status = 'CHECKED_IN') AS currentlyWorking
       FROM employees e
       LEFT JOIN locations loc ON loc.id = e.locationId
       LEFT JOIN (
         SELECT employeeId, COUNT(*) AS records, SUM(status = 'CHECKED_OUT') AS checkedOut
           FROM attendance_records WHERE attendanceDate BETWEEN ? AND ? GROUP BY employeeId
       ) rng ON rng.employeeId = e.id
       LEFT JOIN attendance_records t ON t.employeeId = e.id AND t.attendanceDate = ?
      WHERE ${scope.sql}${locFilter}
      GROUP BY e.locationId`,
    [range.from, range.to, today, ...scope.params, ...locParams],
  );

  // Refused / invalid scans, by the store where they were scanned.
  const scanScope = scanScopeSql(user, "s", "e");
  const invalidByStore = await query<{ locationId: number | null; n: number }[]>(
    `SELECT s.scanLocationId AS locationId, COUNT(*) AS n
       FROM attendance_scans s LEFT JOIN employees e ON e.id = s.employeeId
      WHERE s.scanDate BETWEEN ? AND ? AND s.result IN ${REJECTED_SQL} AND ${scanScope.sql}${locationId ? " AND s.scanLocationId = ?" : ""}
      GROUP BY s.scanLocationId`,
    [range.from, range.to, ...scanScope.params, ...locParams],
  );

  const stores = await visibleStores(user);
  const totals = emptyCounts();
  const byLocation = new Map<number | null, Counts>();
  for (const r of perStore) {
    const c = emptyCounts();
    for (const k of Object.keys(c) as (keyof Counts)[]) if (k in r) c[k] = num(r[k]);
    byLocation.set((r.locationId as number | null) ?? null, c);
  }
  for (const r of invalidByStore) {
    const key = r.locationId ?? null;
    if (!byLocation.has(key)) byLocation.set(key, emptyCounts());
    byLocation.get(key)!.invalidScans = num(r.n);
  }
  for (const c of byLocation.values()) for (const k of Object.keys(totals) as (keyof Counts)[]) totals[k] += c[k];

  const storeRows = stores
    .filter((s) => !locationId || s.id === locationId)
    .map((s) => ({ ...s, counts: byLocation.get(s.id) ?? emptyCounts() }));
  const unassigned = byLocation.get(null);

  // Per-day series.
  const daily = await query<{ d: string; checkedIn: number; checkedOut: number }[]>(
    `SELECT DATE_FORMAT(a.attendanceDate, '%Y-%m-%d') AS d, COUNT(*) AS checkedIn, SUM(a.status = 'CHECKED_OUT') AS checkedOut
       FROM attendance_records a JOIN employees e ON e.id = a.employeeId
      WHERE a.attendanceDate BETWEEN ? AND ? AND ${scope.sql}${locationId ? " AND a.locationId = ?" : ""}
      GROUP BY a.attendanceDate`,
    [range.from, range.to, ...scope.params, ...locParams],
  );
  const dailyInvalid = await query<{ d: string; n: number }[]>(
    `SELECT DATE_FORMAT(s.scanDate, '%Y-%m-%d') AS d, COUNT(*) AS n
       FROM attendance_scans s LEFT JOIN employees e ON e.id = s.employeeId
      WHERE s.scanDate BETWEEN ? AND ? AND s.result IN ${REJECTED_SQL} AND ${scanScope.sql}${locationId ? " AND s.scanLocationId = ?" : ""}
      GROUP BY s.scanDate`,
    [range.from, range.to, ...scanScope.params, ...locParams],
  );
  const dMap = new Map(daily.map((r) => [r.d, r]));
  const iMap = new Map(dailyInvalid.map((r) => [r.d, num(r.n)]));
  const series = range.days.map((d) => {
    const r = dMap.get(d);
    const checkedIn = num(r?.checkedIn);
    return { date: d, checkedIn, checkedOut: num(r?.checkedOut), notCheckedIn: Math.max(0, totals.active - checkedIn), invalidScans: iMap.get(d) ?? 0 };
  });

  return {
    range: { preset: range.preset, from: range.from, to: range.to },
    today,
    totals,
    stores: storeRows,
    unassigned: unassigned ?? null,
    series,
  };
}

// ---------------------------------------------------------------------------
// Live employee tracking list
// ---------------------------------------------------------------------------

export type TrackingFilters = {
  q: string | null;
  locationId: number | null;
  workingStatus: WorkingStatus | null;
  statusCode: string | null;
  page: number;
  pageSize: number;
};

export function parseTrackingFilters(sp: URLSearchParams, locationId: number | null): TrackingFilters {
  const ws = sp.get("workingStatus");
  if (ws && !(WORKING_STATUSES as readonly string[]).includes(ws)) throw new HttpError(422, "Invalid working status");
  const page = Number(sp.get("page") ?? 1);
  const pageSize = Number(sp.get("pageSize") ?? 25);
  if (!Number.isInteger(page) || page < 1 || page > 100000) throw new HttpError(422, "Invalid page");
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 200) throw new HttpError(422, "Invalid page size");
  const statusCode = sp.get("statusCode")?.trim().toUpperCase() || null;
  if (statusCode && !/^[A-Z_]{2,30}$/.test(statusCode)) throw new HttpError(422, "Invalid status");
  return { q: sp.get("q")?.trim().slice(0, 100) || null, locationId, workingStatus: (ws as WorkingStatus) || null, statusCode, page, pageSize };
}

function trackingBase(user: SessionUser, f: Omit<TrackingFilters, "page" | "pageSize"> & { employeeId?: number }) {
  const today = todayIst();
  const scope = employeeScopeSql(user, "e");
  const where = [scope.sql];
  const params: unknown[] = [today, ...scope.params];
  if (f.q) {
    where.push("(e.fullName LIKE ? OR e.employeeCode LIKE ?)");
    params.push(likeParam(f.q), likeParam(f.q));
  }
  if (f.locationId) {
    where.push("e.locationId = ?");
    params.push(f.locationId);
  }
  if (f.employeeId) {
    where.push("e.id = ?");
    params.push(f.employeeId);
  }
  if (f.statusCode) {
    where.push("e.statusCode = ?");
    params.push(f.statusCode);
  }
  const inner = `SELECT e.id, e.employeeCode, e.fullName, e.statusCode, st.name AS statusName, e.locationId,
           loc.code AS locationCode, loc.name AS locationName, d.name AS departmentName, sec.name AS sectionName,
           des.name AS designationName, (e.photoPath IS NOT NULL AND e.photoPath <> '') AS hasPhoto,
           t.id AS todayId, t.status AS todayStatus, t.checkInAt AS todayCheckIn, t.checkOutAt AS todayCheckOut,
           ${workingStatusSql("e", "t")} AS workingStatus
      FROM employees e
      LEFT JOIN employee_statuses st ON st.code = e.statusCode
      LEFT JOIN locations loc ON loc.id = e.locationId
      LEFT JOIN departments d ON d.id = e.departmentId
      LEFT JOIN employee_sections sec ON sec.id = e.sectionId
      LEFT JOIN designations des ON des.id = e.designationId
      LEFT JOIN attendance_records t ON t.employeeId = e.id AND t.attendanceDate = ?
     WHERE ${where.join(" AND ")}`;
  const outerWhere = f.workingStatus ? " WHERE x.workingStatus = ?" : "";
  if (f.workingStatus) params.push(f.workingStatus);
  return { sql: `SELECT x.* FROM (${inner}) x${outerWhere}`, params };
}

type TrackingRow = {
  id: number; employeeCode: string; fullName: string; statusCode: string; statusName: string | null; locationId: number | null;
  locationCode: string | null; locationName: string | null; departmentName: string | null; sectionName: string | null; designationName: string | null;
  hasPhoto: number; todayId: number | null; todayStatus: string | null; todayCheckIn: Date | null; todayCheckOut: Date | null; workingStatus: WorkingStatus;
};

async function enrichTracking(rows: TrackingRow[]) {
  const ids = rows.map((r) => r.id);
  const last = new Map<number, { scannedAt: Date; result: string; scanLocationCode: string | null }>();
  const lastRec = new Map<number, { date: string; checkInAt: Date; checkOutAt: Date | null; status: string }>();
  const qr = new Set<number>();
  if (ids.length) {
    const scans = await query<{ employeeId: number; scannedAt: Date; result: string; code: string | null }[]>(
      `SELECT s.employeeId, s.scannedAt, s.result, loc.code
         FROM attendance_scans s
         JOIN (SELECT employeeId, MAX(id) AS id FROM attendance_scans WHERE employeeId IN (?) GROUP BY employeeId) m ON m.id = s.id
         LEFT JOIN locations loc ON loc.id = s.scanLocationId`,
      [ids],
    );
    for (const s of scans) last.set(s.employeeId, { scannedAt: s.scannedAt, result: s.result, scanLocationCode: s.code });
    const recs = await query<{ employeeId: number; d: string; checkInAt: Date; checkOutAt: Date | null; status: string }[]>(
      `SELECT a.employeeId, DATE_FORMAT(a.attendanceDate, '%Y-%m-%d') AS d, a.checkInAt, a.checkOutAt, a.status
         FROM attendance_records a
         JOIN (SELECT employeeId, MAX(attendanceDate) AS md FROM attendance_records WHERE employeeId IN (?) GROUP BY employeeId) m
           ON m.employeeId = a.employeeId AND m.md = a.attendanceDate`,
      [ids],
    );
    for (const r of recs) lastRec.set(r.employeeId, { date: r.d, checkInAt: r.checkInAt, checkOutAt: r.checkOutAt, status: r.status });
    const tokens = await query<{ employeeId: number }[]>("SELECT DISTINCT employeeId FROM employee_qr_tokens WHERE isActive = 1 AND employeeId IN (?)", [ids]);
    for (const t of tokens) qr.add(t.employeeId);
  }
  return rows.map((r) => {
    const l = last.get(r.id);
    const lr = lastRec.get(r.id);
    return {
      id: r.id,
      employeeCode: r.employeeCode,
      fullName: r.fullName,
      statusCode: r.statusCode,
      statusName: r.statusName,
      locationId: r.locationId,
      storeCode: r.locationCode,
      storeName: r.locationName,
      department: r.departmentName,
      section: r.sectionName,
      designation: r.designationName,
      hasPhoto: Boolean(num(r.hasPhoto)),
      workingStatus: r.workingStatus,
      today: r.todayId ? { status: r.todayStatus, checkInAt: iso(r.todayCheckIn), checkOutAt: iso(r.todayCheckOut) } : null,
      lastScan: l ? { scannedAt: iso(l.scannedAt), result: l.result, storeCode: l.scanLocationCode } : null,
      lastAttendance: lr ? { date: lr.date, status: lr.status, checkInAt: iso(lr.checkInAt), checkOutAt: iso(lr.checkOutAt) } : null,
      qrActive: qr.has(r.id),
    };
  });
}

export async function trackingList(user: SessionUser, f: TrackingFilters) {
  let effectiveFilter = f;
  if (f.q) {
    const exact = await findExactEmployees(user, f.q, { locationId: f.locationId, statusCode: f.statusCode });
    if (exact.employees.length === 0) {
      return {
        total: 0,
        page: f.page,
        pageSize: f.pageSize,
        rows: [],
        searchMeta: { matchedBy: exact.matchedBy, ambiguous: exact.ambiguous, message: exact.message },
      };
    }
    const base = trackingBase(user, { ...f, q: null, employeeId: exact.employees[0].id });
    const [countRow] = await query<{ n: number }[]>(`SELECT COUNT(*) AS n FROM (${base.sql}) c`, base.params);
    const rows = await query<TrackingRow[]>(`${base.sql} LIMIT ? OFFSET ?`, [...base.params, f.pageSize, (f.page - 1) * f.pageSize]);
    return {
      total: num(countRow?.n),
      page: f.page,
      pageSize: f.pageSize,
      rows: await enrichTracking(rows),
      searchMeta: { matchedBy: exact.matchedBy, ambiguous: false, message: null },
    };
  }
  const base = trackingBase(user, effectiveFilter);
  const [countRow] = await query<{ n: number }[]>(`SELECT COUNT(*) AS n FROM (${base.sql}) c`, base.params);
  const rows = await query<TrackingRow[]>(
    `${base.sql} ORDER BY FIELD(x.workingStatus, 'WORKING', 'CHECKED_OUT', 'NOT_WORKING', 'ON_LEAVE', 'TRANSFERRED', 'DISABLED', 'INACTIVE'), x.locationCode, x.fullName LIMIT ? OFFSET ?`,
    [...base.params, f.pageSize, (f.page - 1) * f.pageSize],
  );
  return { total: num(countRow?.n), page: f.page, pageSize: f.pageSize, rows: await enrichTracking(rows) };
}

/** Same rows without paging, for reports (capped). */
export async function trackingAll(user: SessionUser, f: Omit<TrackingFilters, "page" | "pageSize">, limit = 5000) {
  const base = trackingBase(user, f);
  const rows = await query<TrackingRow[]>(`${base.sql} ORDER BY x.locationCode, x.fullName LIMIT ?`, [...base.params, limit]);
  return enrichTracking(rows);
}

// ---------------------------------------------------------------------------
// One employee: attendance, scans and status history
// ---------------------------------------------------------------------------

export async function employeeTracking(user: SessionUser, employeeId: number, range: DateRange) {
  const base = trackingBase(user, { q: null, locationId: null, workingStatus: null, statusCode: null, employeeId });
  const [row] = await query<TrackingRow[]>(base.sql, base.params);
  if (!row) throw new HttpError(404, "Employee not found");
  const [profile] = await enrichTracking([row]);

  const records = await query<{ id: number; d: string; status: string; checkInAt: Date; checkOutAt: Date | null; closedBy: string | null; remarks: string | null; code: string | null; outCode: string | null }[]>(
    `SELECT a.id, DATE_FORMAT(a.attendanceDate, '%Y-%m-%d') AS d, a.status, a.checkInAt, a.checkOutAt, a.closedBy, a.remarks,
            loc.code, lo.code AS outCode
       FROM attendance_records a
       LEFT JOIN locations loc ON loc.id = a.locationId
       LEFT JOIN locations lo ON lo.id = a.checkOutLocationId
      WHERE a.employeeId = ? AND a.attendanceDate BETWEEN ? AND ?
      ORDER BY a.attendanceDate DESC`,
    [employeeId, range.from, range.to],
  );
  const scans = await scanRows(user, { from: range.from, to: range.to, employeeId, locationId: null, group: "all", q: null }, 500, 0);
  const history = await statusHistory(user, { employeeId, from: null, to: null }, 200);

  const worked = records.reduce((sum, r) => sum + (r.checkOutAt ? (new Date(r.checkOutAt).getTime() - new Date(r.checkInAt).getTime()) / 60_000 : 0), 0);
  return {
    employee: profile,
    range: { preset: range.preset, from: range.from, to: range.to },
    stats: {
      daysPresent: records.length,
      daysInRange: range.days.length,
      minutesWorked: Math.round(worked),
      refusedScans: scans.filter((s) => (REJECTED_RESULTS as string[]).includes(s.result)).length,
    },
    attendance: records.map((r) => ({
      id: r.id,
      date: r.d,
      status: r.status,
      checkInAt: iso(r.checkInAt),
      checkOutAt: iso(r.checkOutAt),
      storeCode: r.code,
      checkOutStoreCode: r.outCode,
      closedBy: r.closedBy,
      remarks: r.remarks,
      minutes: r.checkOutAt ? Math.round((new Date(r.checkOutAt).getTime() - new Date(r.checkInAt).getTime()) / 60_000) : null,
    })),
    scans,
    statusHistory: history,
  };
}

// ---------------------------------------------------------------------------
// Scan log
// ---------------------------------------------------------------------------

export type ScanFilters = { from: string; to: string; employeeId: number | null; locationId: number | null; group: "all" | "accepted" | "rejected"; q: string | null };

function scanWhere(user: SessionUser, f: ScanFilters) {
  const scope = scanScopeSql(user, "s", "e");
  const where = ["s.scanDate BETWEEN ? AND ?", scope.sql];
  const params: unknown[] = [f.from, f.to, ...scope.params];
  if (f.employeeId) {
    where.push("s.employeeId = ?");
    params.push(f.employeeId);
  }
  if (f.locationId) {
    where.push("s.scanLocationId = ?");
    params.push(f.locationId);
  }
  if (f.group === "accepted") where.push("s.result IN ('CHECKED_IN', 'CHECKED_OUT')");
  if (f.group === "rejected") where.push(`s.result IN ${REJECTED_SQL}`);
  if (f.q) {
    where.push("(s.employeeName LIKE ? OR s.employeeCode LIKE ?)");
    params.push(likeParam(f.q), likeParam(f.q));
  }
  return { sql: where.join(" AND "), params };
}

export async function scanRows(user: SessionUser, f: ScanFilters, limit: number, offset: number) {
  const w = scanWhere(user, f);
  const rows = await query<Record<string, unknown>[]>(
    `SELECT s.id, s.scannedAt, DATE_FORMAT(s.scanDate, '%Y-%m-%d') AS scanDate, s.method, s.employeeId, s.employeeCode, s.employeeName,
            s.action, s.result, s.message, s.employeeStatusCode, s.scannedByName, s.device, s.ip, s.latitude, s.longitude, s.accuracyM,
            sl.code AS scanStoreCode, sl.name AS scanStoreName, al.code AS assignedStoreCode
       FROM attendance_scans s
       LEFT JOIN employees e ON e.id = s.employeeId
       LEFT JOIN locations sl ON sl.id = s.scanLocationId
       LEFT JOIN locations al ON al.id = s.assignedLocationId
      WHERE ${w.sql}
      ORDER BY s.id DESC LIMIT ? OFFSET ?`,
    [...w.params, limit, offset],
  );
  return rows.map((r) => ({
    id: num(r.id),
    scannedAt: iso(r.scannedAt),
    scanDate: r.scanDate as string,
    method: r.method as string,
    employeeId: (r.employeeId as number | null) ?? null,
    employeeCode: (r.employeeCode as string | null) ?? null,
    employeeName: (r.employeeName as string | null) ?? null,
    action: r.action as string,
    result: r.result as string,
    message: (r.message as string | null) ?? null,
    employeeStatusCode: (r.employeeStatusCode as string | null) ?? null,
    scannedBy: (r.scannedByName as string | null) ?? null,
    device: (r.device as string | null) ?? null,
    scanStoreCode: (r.scanStoreCode as string | null) ?? null,
    scanStoreName: (r.scanStoreName as string | null) ?? null,
    assignedStoreCode: (r.assignedStoreCode as string | null) ?? null,
    gps: r.latitude != null && r.longitude != null ? { latitude: Number(r.latitude), longitude: Number(r.longitude), accuracyM: r.accuracyM == null ? null : num(r.accuracyM) } : null,
  }));
}

export async function scanCount(user: SessionUser, f: ScanFilters): Promise<number> {
  const w = scanWhere(user, f);
  const [row] = await query<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM attendance_scans s LEFT JOIN employees e ON e.id = s.employeeId WHERE ${w.sql}`,
    w.params,
  );
  return num(row?.n);
}

// ---------------------------------------------------------------------------
// Status history
// ---------------------------------------------------------------------------

export async function statusHistory(user: SessionUser, f: { employeeId: number | null; from: string | null; to: string | null; locationId?: number | null }, limit = 5000) {
  const scope = employeeScopeSql(user, "e");
  const where = [scope.sql];
  const params: unknown[] = [...scope.params];
  if (f.employeeId) {
    where.push("h.employeeId = ?");
    params.push(f.employeeId);
  }
  if (f.from && f.to) {
    where.push("h.createdAt >= ? AND h.createdAt < DATE_ADD(?, INTERVAL 1 DAY)");
    // Range in IST: shift the UTC bounds by 5h30.
    params.push(new Date(`${f.from}T00:00:00+05:30`), new Date(`${f.to}T00:00:00+05:30`));
  }
  if (f.locationId) {
    where.push("(h.fromLocationId = ? OR h.toLocationId = ? OR e.locationId = ?)");
    params.push(f.locationId, f.locationId, f.locationId);
  }
  const rows = await query<Record<string, unknown>[]>(
    `SELECT h.id, h.employeeId, e.employeeCode, e.fullName, h.fromStatus, h.toStatus, h.source, h.reason, h.changedByName, h.createdAt,
            fl.code AS fromStore, tl.code AS toStore
       FROM employee_status_history h
       JOIN employees e ON e.id = h.employeeId
       LEFT JOIN locations fl ON fl.id = h.fromLocationId
       LEFT JOIN locations tl ON tl.id = h.toLocationId
      WHERE ${where.join(" AND ")}
      ORDER BY h.id DESC LIMIT ?`,
    [...params, limit],
  );
  return rows.map((r) => ({
    id: num(r.id),
    employeeId: num(r.employeeId),
    employeeCode: r.employeeCode as string,
    employeeName: r.fullName as string,
    fromStatus: (r.fromStatus as string | null) ?? null,
    toStatus: (r.toStatus as string | null) ?? null,
    fromStore: (r.fromStore as string | null) ?? null,
    toStore: (r.toStore as string | null) ?? null,
    source: r.source as string,
    reason: (r.reason as string | null) ?? null,
    changedBy: (r.changedByName as string | null) ?? null,
    createdAt: iso(r.createdAt),
  }));
}

// ---------------------------------------------------------------------------
// Alerts (the user's own attendance notifications)
// ---------------------------------------------------------------------------

export async function alerts(user: SessionUser, opts: { unreadOnly: boolean; locationId: number | null; limit: number }) {
  const where = ["n.userId = ?", "n.type LIKE 'ATTENDANCE\\_%'"];
  const params: unknown[] = [user.id];
  if (opts.unreadOnly) where.push("n.isRead = 0");
  if (opts.locationId) {
    where.push("n.locationId = ?");
    params.push(opts.locationId);
  }
  const rows = await query<Record<string, unknown>[]>(
    `SELECT n.id, n.type, n.title, n.message, n.link, n.isRead, n.createdAt, n.severity, n.employeeId, n.locationId, loc.code AS storeCode
       FROM notifications n LEFT JOIN locations loc ON loc.id = n.locationId
      WHERE ${where.join(" AND ")}
      ORDER BY n.id DESC LIMIT ?`,
    [...params, opts.limit],
  );
  const [unread] = await query<{ n: number }[]>("SELECT COUNT(*) AS n FROM notifications WHERE userId = ? AND isRead = 0 AND type LIKE 'ATTENDANCE\\_%'", [user.id]);
  return {
    unreadCount: num(unread?.n),
    alerts: rows.map((r) => ({
      id: num(r.id),
      type: r.type as string,
      title: r.title as string,
      message: (r.message as string | null) ?? null,
      link: (r.link as string | null) ?? null,
      isRead: Boolean(num(r.isRead)),
      createdAt: iso(r.createdAt),
      severity: (r.severity as string | null) ?? "INFO",
      employeeId: (r.employeeId as number | null) ?? null,
      storeCode: (r.storeCode as string | null) ?? null,
    })),
  };
}

// ---------------------------------------------------------------------------
// Self-service
// ---------------------------------------------------------------------------

export async function myAttendance(employeeId: number, range: DateRange) {
  const today = todayIst();
  const [emp] = await query<{ employeeCode: string; fullName: string; statusCode: string; code: string | null; name: string | null; locActive: number | null; tStatus: string | null }[]>(
    `SELECT e.employeeCode, e.fullName, e.statusCode, loc.code, loc.name, loc.isActive AS locActive, t.status AS tStatus
       FROM employees e LEFT JOIN locations loc ON loc.id = e.locationId
       LEFT JOIN attendance_records t ON t.employeeId = e.id AND t.attendanceDate = ?
      WHERE e.id = ?`,
    [today, employeeId],
  );
  if (!emp) throw new HttpError(404, "Your employee record was not found");
  const records = await query<{ d: string; status: string; checkInAt: Date; checkOutAt: Date | null; code: string | null }[]>(
    `SELECT DATE_FORMAT(a.attendanceDate, '%Y-%m-%d') AS d, a.status, a.checkInAt, a.checkOutAt, loc.code
       FROM attendance_records a LEFT JOIN locations loc ON loc.id = a.locationId
      WHERE a.employeeId = ? AND a.attendanceDate BETWEEN ? AND ? ORDER BY a.attendanceDate DESC`,
    [employeeId, range.from, range.to],
  );
  return {
    employee: { id: employeeId, employeeCode: emp.employeeCode, fullName: emp.fullName, storeCode: emp.code, storeName: emp.name, statusCode: emp.statusCode },
    workingStatus: deriveWorkingStatus(emp.statusCode, emp.tStatus, emp.code ? Boolean(num(emp.locActive)) : true),
    range: { preset: range.preset, from: range.from, to: range.to },
    attendance: records.map((r) => ({ date: r.d, status: r.status, checkInAt: iso(r.checkInAt), checkOutAt: iso(r.checkOutAt), storeCode: r.code })),
  };
}

export { locationVisibleSql };
