import { query } from "../db";
import type { SessionUser } from "../auth";
import { can } from "../auth";
import { HttpError } from "../http";
import { buildLifecycle, type LifecycleEvent, type LifecycleFacts } from "./lifecycle";
import { parseMaybeJson } from "./hash";
import type { LifecycleStepKey, StepStatus } from "./catalog";

/* ------------------------------------------------------------------ */
/* Access                                                               */
/* ------------------------------------------------------------------ */

export type AuditViewer = Pick<
  SessionUser,
  | "id"
  | "roleCode"
  | "permissions"
  | "employeeId"
  | "dataScope"
  | "scopeLocationIds"
  | "scopeDepartmentIds"
  | "scopeEmployeeIds"
  | "restricted"
  | "locationScoped"
>;

export const canViewAudit = (u: AuditViewer) => can(u as SessionUser, "audit_trail.view");
export const canSeeSensitive = (u: AuditViewer) => can(u as SessionUser, "audit_trail.sensitive");

type Sql = { clause: string; params: unknown[] };

/**
 * Row filter for the ledger (alias `a`), enforced on every audit query.
 * Unrestricted audit viewers see everything. Location- or record-scoped viewers
 * see events about employees/registrations in their scope, plus their own actions.
 */
export function ledgerScope(user: AuditViewer): Sql {
  if (user.roleCode === "SUPER_ADMIN" || !user.restricted) return { clause: "1=1", params: [] };
  const empConds: string[] = [];
  const empParams: unknown[] = [];
  if (user.scopeLocationIds.length) {
    empConds.push(`e.locationId IN (${user.scopeLocationIds.map(() => "?").join(",")})`);
    empParams.push(...user.scopeLocationIds);
  }
  if (user.dataScope === "DEPARTMENTS") {
    const ids = user.scopeDepartmentIds.length ? user.scopeDepartmentIds : [-1];
    empConds.push(`e.departmentId IN (${ids.map(() => "?").join(",")})`);
    empParams.push(...ids);
  }
  if (user.dataScope === "SELECTED") {
    const ids = user.scopeEmployeeIds.length ? user.scopeEmployeeIds : [-1];
    empConds.push(`e.id IN (${ids.map(() => "?").join(",")})`);
    empParams.push(...ids);
  }
  if (user.dataScope === "OWN") {
    empConds.push("e.id = ?");
    empParams.push(user.employeeId ?? -1);
  }
  const empWhere = empConds.join(" AND ") || "1=1";
  const parts = [`a.employeeId IN (SELECT e.id FROM employees e WHERE ${empWhere})`];
  const params: unknown[] = [...empParams];
  // Registrations not yet approved: location (and department) decide.
  if (user.dataScope === "ALL" || user.dataScope === "DEPARTMENTS") {
    const regConds: string[] = ["a.employeeId IS NULL"];
    if (user.scopeLocationIds.length) {
      regConds.push(`a.locationId IN (${user.scopeLocationIds.map(() => "?").join(",")})`);
      params.push(...user.scopeLocationIds);
    }
    if (user.dataScope === "DEPARTMENTS") {
      const ids = user.scopeDepartmentIds.length ? user.scopeDepartmentIds : [-1];
      regConds.push(`a.registrationId IN (SELECT r.id FROM employee_registrations r WHERE r.departmentId IN (${ids.map(() => "?").join(",")}))`);
      params.push(...ids);
    } else {
      regConds.push("a.registrationId IS NOT NULL");
    }
    parts.push(`(${regConds.join(" AND ")})`);
  }
  parts.push("a.actorUserId = ?");
  params.push(user.id);
  return { clause: `(${parts.join(" OR ")})`, params };
}

/** Throws 404 when the employee is outside the viewer's scope (IDOR protection). */
export async function assertEmployeeVisible(user: AuditViewer, employeeId: number) {
  const rows = await query<{ id: number; locationId: number | null; departmentId: number | null }[]>(
    "SELECT id, locationId, departmentId FROM employees WHERE id = ?",
    [employeeId],
  );
  const emp = rows[0];
  if (!emp) throw new HttpError(404, "Employee not found");
  if (user.roleCode === "SUPER_ADMIN") return emp;
  const isSelf = user.employeeId === emp.id;
  if (isSelf) return emp;
  if (user.scopeLocationIds.length && (emp.locationId == null || !user.scopeLocationIds.includes(emp.locationId))) {
    throw new HttpError(404, "Employee not found");
  }
  if (user.dataScope === "OWN") throw new HttpError(404, "Employee not found");
  if (user.dataScope === "SELECTED" && !user.scopeEmployeeIds.includes(emp.id)) throw new HttpError(404, "Employee not found");
  if (user.dataScope === "DEPARTMENTS" && (emp.departmentId == null || !user.scopeDepartmentIds.includes(emp.departmentId))) {
    throw new HttpError(404, "Employee not found");
  }
  return emp;
}

export async function assertRegistrationVisible(user: AuditViewer, registrationId: number) {
  const rows = await query<{ id: number; locationId: number | null; departmentId: number | null; approvedEmployeeId: number | null }[]>(
    "SELECT id, locationId, departmentId, approvedEmployeeId FROM employee_registrations WHERE id = ?",
    [registrationId],
  );
  const reg = rows[0];
  if (!reg) throw new HttpError(404, "Registration not found");
  if (reg.approvedEmployeeId) {
    await assertEmployeeVisible(user, reg.approvedEmployeeId);
    return reg;
  }
  if (user.roleCode === "SUPER_ADMIN") return reg;
  if (user.scopeLocationIds.length && (reg.locationId == null || !user.scopeLocationIds.includes(reg.locationId))) {
    throw new HttpError(404, "Registration not found");
  }
  if (user.dataScope === "OWN" || user.dataScope === "SELECTED") throw new HttpError(404, "Registration not found");
  if (user.dataScope === "DEPARTMENTS" && (reg.departmentId == null || !user.scopeDepartmentIds.includes(reg.departmentId))) {
    throw new HttpError(404, "Registration not found");
  }
  return reg;
}

/* ------------------------------------------------------------------ */
/* Filters                                                              */
/* ------------------------------------------------------------------ */

export type AuditFilters = {
  employeeCode?: string;
  employeeName?: string;
  employeeId?: number;
  username?: string;
  role?: string;
  locationId?: number;
  category?: string;
  eventType?: string;
  result?: string;
  from?: string; // YYYY-MM-DD (IST)
  to?: string; // YYYY-MM-DD (IST)
  at?: string; // YYYY-MM-DDTHH:mm[:ss] (IST) exact minute or second
  ip?: string;
  transactionId?: string;
  q?: string;
  categories?: string[];
  eventTypes?: string[];
  /** Only events with a location capture attempt or location consent events. */
  locationOnly?: boolean;
  /** Only events about an employee or registration. */
  subjectOnly?: boolean;
};

const IST_OFFSET_MS = 330 * 60_000;

/** Converts an IST calendar date (start of day) to the UTC instant. */
export function istDayStartUtc(date: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() - IST_OFFSET_MS);
}

/** Converts "YYYY-MM-DDTHH:mm[:ss]" in IST into a [start, end) UTC range. */
export function istInstantRange(value: string): [Date, Date] | null {
  const m = value.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const base = new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4] ?? "00"}.000Z`);
  if (Number.isNaN(base.getTime())) return null;
  const start = new Date(base.getTime() - IST_OFFSET_MS);
  return [start, new Date(start.getTime() + (m[4] ? 1000 : 60_000))];
}

export function startOfTodayIstUtc(now = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const day = ist.toISOString().slice(0, 10);
  return istDayStartUtc(day)!;
}

const like = (v: string) => `%${v.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function filterSql(f: AuditFilters): Sql {
  const conds: string[] = [];
  const params: unknown[] = [];
  const add = (c: string, ...p: unknown[]) => {
    conds.push(c);
    params.push(...p);
  };
  if (f.employeeId) add("a.employeeId = ?", f.employeeId);
  if (f.employeeCode) add("a.employeeCode LIKE ?", like(f.employeeCode));
  if (f.employeeName) add("a.employeeName LIKE ?", like(f.employeeName));
  if (f.username) add("a.actorName LIKE ?", like(f.username));
  if (f.role) add("a.actorRole = ?", f.role);
  if (f.locationId) add("a.locationId = ?", f.locationId);
  if (f.category) add("a.category = ?", f.category);
  if (f.categories?.length) add(`a.category IN (${f.categories.map(() => "?").join(",")})`, ...f.categories);
  if (f.eventType) add("a.eventType = ?", f.eventType);
  if (f.eventTypes?.length) add(`a.eventType IN (${f.eventTypes.map(() => "?").join(",")})`, ...f.eventTypes);
  if (f.result) add("a.result = ?", f.result);
  if (f.from) {
    const d = istDayStartUtc(f.from);
    if (d) add("a.occurredAt >= ?", d);
  }
  if (f.to) {
    const d = istDayStartUtc(f.to);
    if (d) add("a.occurredAt < ?", new Date(d.getTime() + 86_400_000));
  }
  if (f.at) {
    const r = istInstantRange(f.at);
    if (r) add("a.occurredAt >= ? AND a.occurredAt < ?", r[0], r[1]);
  }
  if (f.ip) add("a.ip LIKE ?", like(f.ip));
  if (f.locationOnly) add("(a.locationCaptureStatus <> 'NOT_REQUESTED' OR a.category = 'LOCATION')");
  if (f.subjectOnly) add("(a.employeeId IS NOT NULL OR a.registrationId IS NOT NULL)");
  if (f.transactionId) add("a.transactionId = ?", f.transactionId);
  if (f.q) {
    const v = like(f.q);
    add(
      "(a.description LIKE ? OR a.employeeCode LIKE ? OR a.employeeName LIKE ? OR a.actorName LIKE ? OR a.eventType LIKE ? OR a.transactionId LIKE ?)",
      v,
      v,
      v,
      v,
      v,
      v,
    );
  }
  return { clause: conds.length ? conds.join(" AND ") : "1=1", params };
}

export function parseFilters(sp: URLSearchParams): AuditFilters {
  const s = (k: string) => {
    const v = sp.get(k)?.trim();
    return v ? v.slice(0, 120) : undefined;
  };
  const n = (k: string) => {
    const v = Number(sp.get(k));
    return Number.isInteger(v) && v > 0 ? v : undefined;
  };
  return {
    employeeCode: s("employeeCode"),
    employeeName: s("employeeName"),
    employeeId: n("employeeId"),
    username: s("username"),
    role: s("role"),
    locationId: n("locationId"),
    category: s("category"),
    eventType: s("eventType"),
    result: s("result"),
    from: s("from"),
    to: s("to"),
    at: s("at"),
    ip: s("ip"),
    transactionId: s("transactionId"),
    q: s("q"),
    categories: (sp.get("categories") ?? "")
      .split(",")
      .map((c) => c.trim())
      .filter((c) => /^[A-Z_]{2,30}$/.test(c))
      .slice(0, 20),
    locationOnly: sp.get("locationOnly") === "1",
    subjectOnly: sp.get("subjectOnly") === "1",
  };
}

/* ------------------------------------------------------------------ */
/* Rows                                                                 */
/* ------------------------------------------------------------------ */

export type LedgerRow = {
  id: number;
  eventUid: string;
  transactionId: string;
  occurredAt: Date;
  timezone: string;
  category: string;
  eventType: string;
  description: string;
  result: string;
  actorUserId: number | null;
  actorName: string | null;
  actorRole: string | null;
  actorPermissions: string | null;
  employeeId: number | null;
  employeeCode: string | null;
  employeeName: string | null;
  registrationId: number | null;
  locationId: number | null;
  locationCode: string | null;
  entity: string | null;
  entityId: string | null;
  ip: string | null;
  deviceType: string | null;
  browser: string | null;
  os: string | null;
  httpMethod: string | null;
  requestPath: string | null;
  locationCaptureStatus: string;
  previousData: unknown;
  updatedData: unknown;
  remarks: string | null;
  hash: string;
  prevHash: string;
};

const SELECT_COLUMNS = `a.id, a.eventUid, a.transactionId, a.occurredAt, a.timezone, a.category, a.eventType, a.description,
  a.result, a.actorUserId, a.actorName, a.actorRole, a.actorPermissions, a.employeeId, a.employeeCode, a.employeeName,
  a.registrationId, a.locationId, a.locationCode, a.entity, a.entityId, a.ip, a.deviceType, a.browser, a.os,
  a.httpMethod, a.requestPath, a.locationCaptureStatus, a.previousData, a.updatedData, a.remarks, a.hash, a.prevHash`;

export function maskIp(ip: string | null): string | null {
  if (!ip) return ip;
  if (ip.includes(".")) return ip.replace(/\.\d+$/, ".xxx");
  return ip.replace(/(:[0-9a-f]*){2}$/i, ":xxxx:xxxx");
}

/** Shapes a row for the API, masking what the viewer may not see. */
export function presentRow(row: LedgerRow, viewer: AuditViewer, opts: { limited?: boolean } = {}) {
  const sensitive = canSeeSensitive(viewer);
  const base = {
    id: Number(row.id),
    transactionId: row.transactionId,
    occurredAt: new Date(row.occurredAt).toISOString(),
    timezone: "Asia/Kolkata",
    category: row.category,
    eventType: row.eventType,
    description: row.description,
    result: row.result,
    actorName: row.actorName,
    actorRole: row.actorRole,
    employeeId: row.employeeId,
    employeeCode: row.employeeCode,
    employeeName: row.employeeName,
    registrationId: row.registrationId,
    locationCode: row.locationCode,
    remarks: row.remarks,
  };
  if (opts.limited) return base;
  return {
    ...base,
    eventUid: row.eventUid,
    actorUserId: row.actorUserId,
    actorPermissions: row.actorPermissions,
    entity: row.entity,
    entityId: row.entityId,
    ip: sensitive ? row.ip : maskIp(row.ip),
    deviceType: row.deviceType,
    browser: row.browser,
    os: row.os,
    httpMethod: row.httpMethod,
    requestPath: row.requestPath,
    locationCaptureStatus: row.locationCaptureStatus,
    previousData: parseMaybeJson(row.previousData),
    updatedData: parseMaybeJson(row.updatedData),
    hash: row.hash,
  };
}

const SORTS: Record<string, string> = {
  occurredAt: "a.occurredAt",
  eventType: "a.eventType",
  actorName: "a.actorName",
  employeeCode: "a.employeeCode",
  result: "a.result",
  category: "a.category",
  locationCode: "a.locationCode",
};

export async function listEvents(
  viewer: AuditViewer,
  filters: AuditFilters,
  opts: { page?: number; pageSize?: number; sort?: string; dir?: string } = {},
) {
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const pageSize = Math.min(100, Math.max(5, Math.floor(opts.pageSize ?? 25)));
  const sortCol = SORTS[opts.sort ?? "occurredAt"] ?? "a.occurredAt";
  const dir = opts.dir === "asc" ? "ASC" : "DESC";
  const scope = ledgerScope(viewer);
  const f = filterSql(filters);
  const where = `${scope.clause} AND ${f.clause}`;
  const params = [...scope.params, ...f.params];

  const [rows, totals] = await Promise.all([
    query<LedgerRow[]>(
      `SELECT ${SELECT_COLUMNS} FROM audit_transaction_logs a WHERE ${where} ORDER BY ${sortCol} ${dir}, a.id ${dir} LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize],
    ),
    query<{ n: number }[]>(`SELECT COUNT(*) AS n FROM audit_transaction_logs a WHERE ${where}`, params),
  ]);
  const total = Number(totals[0]?.n ?? 0);
  return {
    rows: rows.map((r) => presentRow(r, viewer)),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** All rows for a report (capped), oldest first. */
export async function fetchEventsForReport(viewer: AuditViewer, filters: AuditFilters, limit = 50_000) {
  const scope = ledgerScope(viewer);
  const f = filterSql(filters);
  return query<(LedgerRow & { captureStatus: string | null; latitude: number | null; longitude: number | null; accuracyMeters: number | null })[]>(
    `SELECT ${SELECT_COLUMNS}, l.captureStatus, l.latitude, l.longitude, l.accuracyMeters
       FROM audit_transaction_logs a
       LEFT JOIN location_activity_logs l ON l.id = (
         SELECT MAX(l2.id) FROM location_activity_logs l2
          WHERE l2.eventId = a.id
             OR (a.category = 'LOCATION' AND l2.transactionId = a.transactionId AND l2.userId <=> a.actorUserId)
       )
      WHERE ${scope.clause} AND ${f.clause}
      ORDER BY a.occurredAt ASC, a.id ASC
      LIMIT ?`,
    [...scope.params, ...f.params, limit],
  );
}

export async function getEventDetail(viewer: AuditViewer, eventId: number) {
  const scope = ledgerScope(viewer);
  const rows = await query<LedgerRow[]>(
    `SELECT ${SELECT_COLUMNS} FROM audit_transaction_logs a WHERE a.id = ? AND ${scope.clause}`,
    [eventId, ...scope.params],
  );
  const row = rows[0];
  if (!row) throw new HttpError(404, "Event not found");
  const [metadata, locations, exportRows, importRows, related] = await Promise.all([
    query<{ metaKey: string; metaValue: string | null }[]>("SELECT metaKey, metaValue FROM audit_event_metadata WHERE eventId = ? ORDER BY id", [eventId]),
    query<Record<string, unknown>[]>(
      `SELECT purpose, captureStatus, latitude, longitude, accuracyMeters, ipApproxLocation, assignedLocationCode,
              userOfficeLocationCode, capturedAt FROM location_activity_logs WHERE eventId = ? OR (transactionId = ? AND userId <=> ?) ORDER BY id`,
      [eventId, row.transactionId, row.actorUserId],
    ),
    query<Record<string, unknown>[]>("SELECT * FROM export_activity_logs WHERE eventId = ?", [eventId]),
    query<Record<string, unknown>[]>("SELECT * FROM import_activity_logs WHERE eventId = ?", [eventId]),
    query<LedgerRow[]>(
      `SELECT ${SELECT_COLUMNS} FROM audit_transaction_logs a WHERE a.transactionId = ? AND a.id <> ? AND ${scope.clause} ORDER BY a.id LIMIT 50`,
      [row.transactionId, eventId, ...scope.params],
    ),
  ]);
  const sensitive = canSeeSensitive(viewer);
  return {
    event: presentRow(row, viewer),
    metadata: Object.fromEntries(metadata.map((m) => [m.metaKey, parseMaybeJson(m.metaValue)])),
    locations: locations.map((l) =>
      sensitive ? l : { ...l, latitude: l.latitude == null ? null : "restricted", longitude: l.longitude == null ? null : "restricted" },
    ),
    export: exportRows[0] ?? null,
    import: importRows[0] ?? null,
    related: related.map((r) => presentRow(r, viewer, { limited: true })),
  };
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                            */
/* ------------------------------------------------------------------ */

export async function getSummary(viewer: AuditViewer) {
  const scope = ledgerScope(viewer);
  const today = startOfTodayIstUtc();
  const ev = await query<Record<string, number | string | null>[]>(
    `SELECT
       COUNT(*) AS total,
       SUM(a.occurredAt >= ?) AS today,
       SUM(a.eventType = 'REGISTRATION_SUBMITTED') AS registrations,
       SUM(a.eventType = 'REGISTRATION_APPROVED') AS approvals,
       SUM(a.eventType = 'REGISTRATION_REJECT') AS rejections,
       SUM(a.eventType = 'ID_CARD_GENERATED') AS cardsGenerated,
       SUM(a.eventType = 'ID_CARD_DOWNLOADED') AS cardsDownloaded,
       SUM(a.category = 'IMPORT' AND a.eventType <> 'IMPORT_STARTED') AS imports,
       SUM(a.eventType IN ('EXPORT_GENERATED', 'AUDIT_REPORT_EXPORTED')) AS exports,
       SUM(a.result = 'FAILED') AS failed,
       SUM(a.category = 'SECURITY') AS security
     FROM audit_transaction_logs a WHERE ${scope.clause}`,
    [today, ...scope.params],
  );
  // Live queue counts come from the registrations themselves.
  const regScope: string[] = [];
  const regParams: unknown[] = [];
  if (viewer.roleCode !== "SUPER_ADMIN" && viewer.scopeLocationIds.length) {
    regScope.push(`locationId IN (${viewer.scopeLocationIds.map(() => "?").join(",")})`);
    regParams.push(...viewer.scopeLocationIds);
  }
  if (viewer.roleCode !== "SUPER_ADMIN" && viewer.dataScope === "DEPARTMENTS") {
    const ids = viewer.scopeDepartmentIds.length ? viewer.scopeDepartmentIds : [-1];
    regScope.push(`departmentId IN (${ids.map(() => "?").join(",")})`);
    regParams.push(...ids);
  }
  if (viewer.roleCode !== "SUPER_ADMIN" && (viewer.dataScope === "OWN" || viewer.dataScope === "SELECTED")) regScope.push("1=0");
  const regs = await query<{ statusCode: string; n: number }[]>(
    `SELECT statusCode, COUNT(*) AS n FROM employee_registrations ${regScope.length ? `WHERE ${regScope.join(" AND ")}` : ""} GROUP BY statusCode`,
    regParams,
  );
  const reg = (code: string) => Number(regs.find((r) => r.statusCode === code)?.n ?? 0);
  const e = ev[0] ?? {};
  const num = (k: string) => Number(e[k] ?? 0);
  return {
    totalActivities: num("total"),
    todaysActivities: num("today"),
    employeeRegistrations: num("registrations"),
    pendingHrApprovals: reg("PENDING"),
    correctionRequested: reg("CORRECTION_REQUESTED"),
    completedApprovals: num("approvals"),
    rejectedRegistrations: num("rejections"),
    approvedRegistrationsOnRecord: reg("APPROVED"),
    rejectedRegistrationsOnRecord: reg("REJECTED"),
    idCardsGenerated: num("cardsGenerated"),
    idCardsDownloaded: num("cardsDownloaded"),
    excelImports: num("imports"),
    exports: num("exports"),
    failedOperations: num("failed"),
    securityAlerts: num("security"),
  };
}

/* ------------------------------------------------------------------ */
/* Employee timeline & lifecycle                                        */
/* ------------------------------------------------------------------ */

const SELF_VISIBLE_CATEGORIES = ["REGISTRATION", "HR_VERIFICATION", "MANAGEMENT_APPROVAL", "ID_CARD"];

export async function getTimeline(viewer: AuditViewer, subject: { employeeId?: number; registrationId?: number }) {
  let employeeId = subject.employeeId ?? null;
  let registrationIds: number[] = [];
  if (employeeId) {
    await assertEmployeeVisible(viewer, employeeId);
    const regs = await query<{ id: number }[]>("SELECT id FROM employee_registrations WHERE approvedEmployeeId = ?", [employeeId]);
    registrationIds = regs.map((r) => r.id);
  } else if (subject.registrationId) {
    const reg = await assertRegistrationVisible(viewer, subject.registrationId);
    registrationIds = [reg.id];
    employeeId = reg.approvedEmployeeId;
  } else {
    throw new HttpError(422, "Choose an employee or registration");
  }

  const isSelfOnly = !canViewAudit(viewer) && !can(viewer as SessionUser, "lifecycle.view");
  const conds = ["a.employeeId = ?"];
  const params: unknown[] = [employeeId ?? -1];
  if (registrationIds.length) {
    const marks = registrationIds.map(() => "?").join(",");
    conds.push(`a.registrationId IN (${marks})`);
    params.push(...registrationIds);
    // The form-open event precedes the registration row; it shares the submission's transaction ID.
    conds.push(
      `(a.eventType = 'REGISTRATION_FORM_OPENED' AND a.transactionId IN (SELECT t.transactionId FROM audit_transaction_logs t WHERE t.registrationId IN (${marks}) AND t.eventType = 'REGISTRATION_SUBMITTED'))`,
    );
    params.push(...registrationIds);
  }
  let categoryFilter = "";
  if (isSelfOnly) {
    categoryFilter = ` AND a.category IN (${SELF_VISIBLE_CATEGORIES.map(() => "?").join(",")})`;
    params.push(...SELF_VISIBLE_CATEGORIES);
  }
  const rows = await query<(LedgerRow & { step: string | null; stepStatus: string | null })[]>(
    `SELECT ${SELECT_COLUMNS}, le.step, le.stepStatus
       FROM audit_transaction_logs a
       LEFT JOIN employee_lifecycle_events le ON le.eventId = a.id
      WHERE (${conds.join(" OR ")})${categoryFilter}
      ORDER BY a.occurredAt ASC, a.id ASC
      LIMIT 2000`,
    params,
  );

  const facts: LifecycleFacts = {};
  if (registrationIds.length) {
    const regs = await query<{ id: number; referenceNo: string; statusCode: string; createdAt: Date; reviewedAt: Date | null; reviewedByName: string | null; hrRemarks: string | null }[]>(
      `SELECT r.id, r.referenceNo, r.statusCode, r.createdAt, r.reviewedAt, u.name AS reviewedByName, r.hrRemarks
         FROM employee_registrations r LEFT JOIN users u ON u.id = r.reviewedById
        WHERE r.id IN (${registrationIds.map(() => "?").join(",")}) ORDER BY r.id DESC LIMIT 1`,
      registrationIds,
    );
    facts.registration = regs[0] ?? null;
  }
  let profile: Record<string, unknown> | null = null;
  if (employeeId) {
    const emps = await query<{ id: number; employeeCode: string; fullName: string; createdAt: Date; createdByName: string | null; statusCode: string; locationCode: string | null; locationName: string | null; departmentName: string | null; designationName: string | null }[]>(
      `SELECT e.id, e.employeeCode, e.fullName, e.createdAt, u.name AS createdByName, e.statusCode,
              l.code AS locationCode, l.name AS locationName, d.name AS departmentName, g.name AS designationName
         FROM employees e
         LEFT JOIN users u ON u.id = e.createdById
         LEFT JOIN locations l ON l.id = e.locationId
         LEFT JOIN departments d ON d.id = e.departmentId
         LEFT JOIN designations g ON g.id = e.designationId
        WHERE e.id = ?`,
      [employeeId],
    );
    const emp = emps[0];
    if (emp) {
      facts.employee = { id: emp.id, employeeCode: emp.employeeCode, createdAt: emp.createdAt, createdByName: emp.createdByName };
      profile = { ...emp };
    }
    const qr = await query<{ createdAt: Date; isActive: number }[]>(
      "SELECT createdAt, isActive FROM employee_qr_tokens WHERE employeeId = ? ORDER BY isActive DESC, id DESC LIMIT 1",
      [employeeId],
    );
    if (qr[0]) facts.qr = { createdAt: qr[0].createdAt, isActive: Boolean(qr[0].isActive) };
  } else if (subject.registrationId) {
    const regs = await query<{ fullName: string; referenceNo: string; statusCode: string; locationCode: string | null; locationName: string | null }[]>(
      `SELECT r.fullName, r.referenceNo, r.statusCode, l.code AS locationCode, l.name AS locationName
         FROM employee_registrations r LEFT JOIN locations l ON l.id = r.locationId WHERE r.id = ?`,
      [subject.registrationId],
    );
    profile = regs[0] ? { ...regs[0] } : null;
  }

  const lifecycleEvents: LifecycleEvent[] = rows.map((r) => ({
    id: Number(r.id),
    eventType: r.eventType,
    step: (r.step as LifecycleStepKey) ?? null,
    stepStatus: (r.stepStatus as StepStatus) ?? null,
    occurredAt: new Date(r.occurredAt),
    actorName: r.actorName,
    actorRole: r.actorRole,
    description: r.description,
    remarks: r.remarks,
    result: r.result,
    transactionId: r.transactionId,
  }));

  return {
    subject: { employeeId, registrationIds, profile, registration: facts.registration ?? null },
    diagram: buildLifecycle(lifecycleEvents, facts),
    events: rows.map((r) => ({
      ...presentRow(r, viewer, { limited: isSelfOnly }),
      step: r.step,
      stepStatus: r.stepStatus,
    })),
    limited: isSelfOnly,
  };
}

/** Distinct values for filter dropdowns (within the viewer's scope). */
export async function getFilterOptions(viewer: AuditViewer) {
  const scope = ledgerScope(viewer);
  const [types, roles, locations] = await Promise.all([
    query<{ eventType: string; category: string }[]>(
      `SELECT DISTINCT a.eventType, a.category FROM audit_transaction_logs a WHERE ${scope.clause} ORDER BY a.eventType LIMIT 500`,
      scope.params,
    ),
    query<{ actorRole: string }[]>(
      `SELECT DISTINCT a.actorRole FROM audit_transaction_logs a WHERE a.actorRole IS NOT NULL AND a.actorRole <> '' AND ${scope.clause} ORDER BY a.actorRole`,
      scope.params,
    ),
    query<{ id: number; code: string; name: string }[]>(
      viewer.roleCode !== "SUPER_ADMIN" && viewer.scopeLocationIds.length
        ? `SELECT id, code, name FROM locations WHERE id IN (${viewer.scopeLocationIds.map(() => "?").join(",")}) ORDER BY name`
        : "SELECT id, code, name FROM locations WHERE isActive = 1 ORDER BY name",
      viewer.roleCode !== "SUPER_ADMIN" && viewer.scopeLocationIds.length ? viewer.scopeLocationIds : [],
    ),
  ]);
  return { eventTypes: types, roles: roles.map((r) => r.actorRole), locations };
}
