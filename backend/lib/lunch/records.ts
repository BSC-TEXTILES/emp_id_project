/**
 * Lunch amount records: list with totals, detail with change history, manual
 * create, update (optimistic concurrency) and audited soft delete.
 */
import { z } from "zod";
import { query, execute, withTransaction } from "../../database/connection";
import type { SessionUser } from "../auth";
import { HttpError } from "../http";
import { broadcast } from "../realtime";
import {
  RECORD_FROM,
  employeeScopeSql,
  filterSql,
  ledgerEvent,
  loadLunchSettings,
  num,
  numOrNull,
  parseJsonColumn,
  todayIst,
  writeLunchAudit,
  type Executor,
  type LunchFilters,
} from "./common";
import { LUNCH_PERM, RECORD_STATUSES, deriveStatus, periodLabel, type LunchSettings, type RecordStatus } from "./constants";
import { daysInMonth } from "./parse";

export const RECORD_SELECT = `r.id, r.employeeId, r.periodYear, r.periodMonth, DATE_FORMAT(r.recordDate, '%Y-%m-%d') AS recordDate,
  r.locationId, r.lunchAmount, r.eligibleDays, r.amountPaid,
  CASE WHEN r.amountPaid IS NULL THEN NULL ELSE r.lunchAmount - r.amountPaid END AS remainingAmount,
  r.remarks, r.status, r.extraData, r.source, r.importId, r.version, r.createdAt, r.updatedAt, r.createdById, r.updatedById,
  e.employeeCode, e.fullName, e.statusCode AS employeeStatus, (e.photoPath IS NOT NULL AND e.photoPath <> '') AS hasPhoto,
  e.departmentId, d.name AS departmentName, des.name AS designationName,
  loc.code AS locationCode, loc.name AS locationName,
  cu.name AS createdByName, uu.name AS updatedByName`;

export const RECORD_JOINS = `LEFT JOIN departments d ON d.id = e.departmentId
  LEFT JOIN designations des ON des.id = e.designationId
  LEFT JOIN users cu ON cu.id = r.createdById
  LEFT JOIN users uu ON uu.id = r.updatedById`;

type RecordRow = Record<string, unknown>;

export function serializeRecord(r: RecordRow) {
  return {
    id: num(r.id),
    employeeId: num(r.employeeId),
    employeeCode: String(r.employeeCode ?? ""),
    fullName: String(r.fullName ?? ""),
    employeeStatus: String(r.employeeStatus ?? ""),
    hasPhoto: Boolean(num(r.hasPhoto)),
    departmentId: numOrNull(r.departmentId),
    departmentName: (r.departmentName as string | null) ?? null,
    designationName: (r.designationName as string | null) ?? null,
    locationId: numOrNull(r.locationId),
    locationCode: (r.locationCode as string | null) ?? null,
    locationName: (r.locationName as string | null) ?? null,
    periodYear: num(r.periodYear),
    periodMonth: num(r.periodMonth),
    periodLabel: periodLabel(num(r.periodYear), num(r.periodMonth)),
    recordDate: String(r.recordDate ?? ""),
    lunchAmount: num(r.lunchAmount),
    eligibleDays: numOrNull(r.eligibleDays),
    amountPaid: numOrNull(r.amountPaid),
    remainingAmount: numOrNull(r.remainingAmount),
    remarks: (r.remarks as string | null) ?? null,
    status: r.status as RecordStatus,
    extraData: parseJsonColumn<Record<string, string | number> | null>(r.extraData, null),
    source: r.source as "MANUAL" | "IMPORT",
    importId: numOrNull(r.importId),
    version: num(r.version),
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt ?? ""),
    updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt ?? ""),
    createdByName: (r.createdByName as string | null) ?? null,
    updatedByName: (r.updatedByName as string | null) ?? null,
  };
}

export type LunchRecord = ReturnType<typeof serializeRecord>;

const SORTS: Record<string, string> = {
  employee: "e.fullName",
  code: "e.employeeCode",
  location: "loc.name",
  department: "d.name",
  period: "r.periodYear {dir}, r.periodMonth",
  amount: "r.lunchAmount",
  paid: "r.amountPaid",
  remaining: "remainingAmount",
  days: "r.eligibleDays",
  status: "r.status",
  recordDate: "r.recordDate",
  created: "r.createdAt",
  updated: "r.updatedAt",
};

export function orderBy(sort: string | null, dir: string | null): string {
  const d = dir === "asc" ? "ASC" : "DESC";
  const expr = SORTS[sort ?? ""] ?? SORTS.period;
  return `${expr.replace("{dir}", d)} ${d}, e.fullName ASC, r.id DESC`;
}

export async function listRecords(user: SessionUser, f: LunchFilters, opts: { page: number; pageSize: number; sort: string | null; dir: string | null }) {
  const where = filterSql(user, f);
  const [totals] = await query<RecordRow[]>(
    `SELECT COUNT(*) AS records, COUNT(DISTINCT r.employeeId) AS employees, COALESCE(SUM(r.lunchAmount), 0) AS lunchAmount,
            COALESCE(SUM(r.amountPaid), 0) AS amountPaid,
            COALESCE(SUM(CASE WHEN r.amountPaid IS NULL THEN 0 ELSE r.lunchAmount - r.amountPaid END), 0) AS remainingAmount,
            COALESCE(SUM(r.eligibleDays), 0) AS eligibleDays
       FROM ${RECORD_FROM} WHERE ${where.sql}`,
    where.params,
  );
  const rows = await query<RecordRow[]>(
    `SELECT ${RECORD_SELECT} FROM ${RECORD_FROM} ${RECORD_JOINS}
      WHERE ${where.sql} ORDER BY ${orderBy(opts.sort, opts.dir)} LIMIT ? OFFSET ?`,
    [...where.params, opts.pageSize, (opts.page - 1) * opts.pageSize],
  );
  return {
    total: num(totals?.records),
    page: opts.page,
    pageSize: opts.pageSize,
    totals: {
      records: num(totals?.records),
      employees: num(totals?.employees),
      lunchAmount: num(totals?.lunchAmount),
      amountPaid: num(totals?.amountPaid),
      remainingAmount: num(totals?.remainingAmount),
      eligibleDays: num(totals?.eligibleDays),
    },
    records: rows.map(serializeRecord),
  };
}

/** Loads one live record inside the user's scope (404 otherwise, like a missing record). */
export async function loadRecord(user: SessionUser, id: number, conn?: Executor, opts: { forUpdate?: boolean; includeDeleted?: boolean } = {}) {
  const scope = employeeScopeSql(user, "e");
  const [row] = await query<RecordRow[]>(
    `SELECT ${RECORD_SELECT}, r.deletedAt, r.deleteReason FROM ${RECORD_FROM} ${RECORD_JOINS}
      WHERE r.id = ? ${opts.includeDeleted ? "" : "AND r.deletedAt IS NULL"} AND ${scope.sql}${opts.forUpdate ? " FOR UPDATE" : ""}`,
    [id, ...scope.params],
    conn,
  );
  if (!row) throw new HttpError(404, "Lunch record not found");
  return { ...serializeRecord(row), deletedAt: row.deletedAt ? String(row.deletedAt instanceof Date ? row.deletedAt.toISOString() : row.deletedAt) : null, deleteReason: (row.deleteReason as string | null) ?? null };
}

export async function recordHistory(recordId: number) {
  const rows = await query<RecordRow[]>(
    `SELECT id, action, actorName, actorRole, beforeData, afterData, changedFields, reason, importId, createdAt
       FROM lunch_audit_logs WHERE recordId = ? ORDER BY id DESC LIMIT 200`,
    [recordId],
  );
  return rows.map((r) => ({
    id: num(r.id),
    action: String(r.action),
    actorName: (r.actorName as string | null) ?? null,
    actorRole: (r.actorRole as string | null) ?? null,
    before: parseJsonColumn<Record<string, unknown> | null>(r.beforeData, null),
    after: parseJsonColumn<Record<string, unknown> | null>(r.afterData, null),
    changedFields: parseJsonColumn<string[]>(r.changedFields, []),
    reason: (r.reason as string | null) ?? null,
    importId: numOrNull(r.importId),
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
  }));
}

export async function getRecordDetail(user: SessionUser, id: number) {
  const record = await loadRecord(user, id, undefined, { includeDeleted: true });
  const history = await recordHistory(id);
  let importInfo: { id: number; importCode: string; fileName: string } | null = null;
  if (record.importId) {
    const [imp] = await query<RecordRow[]>("SELECT id, importCode, fileName FROM lunch_imports WHERE id = ?", [record.importId]);
    if (imp) importInfo = { id: num(imp.id), importCode: String(imp.importCode), fileName: String(imp.fileName) };
  }
  return { record, history, import: importInfo };
}

// ---------------------------------------------------------------------------
// Create / update / delete
// ---------------------------------------------------------------------------

const money = z.coerce.number().finite().min(0, "Amount cannot be negative");

export const recordInputSchema = z.object({
  employeeId: z.coerce.number().int().positive("Select an employee"),
  periodYear: z.coerce.number().int().min(2000, "Year must be 2000 or later").max(2100, "Year must be 2100 or earlier"),
  periodMonth: z.coerce.number().int().min(1, "Select a month").max(12, "Select a month"),
  lunchAmount: money,
  eligibleDays: z.coerce.number().int().min(0, "Eligible days cannot be negative").nullable().optional(),
  amountPaid: money.nullable().optional(),
  remarks: z.string().trim().max(500, "Remarks can be at most 500 characters").nullable().optional(),
  recordDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").nullable().optional(),
  dateMode: z.enum(["AUTO", "MANUAL"]).optional(),
  locationId: z.coerce.number().int().positive().nullable().optional(),
  status: z.enum(["AUTO", ...RECORD_STATUSES]).optional(),
  extraData: z.record(z.string(), z.union([z.string(), z.number()])).nullable().optional(),
});

export type RecordInput = z.infer<typeof recordInputSchema>;

/** Rupees → paise, rejecting more than two decimals. */
function toPaise(rupees: number, label: string): number {
  const paise = Math.round(rupees * 100);
  if (Math.abs(rupees * 100 - paise) > 1e-6) throw new HttpError(422, `${label}: use at most two decimal places`);
  return paise;
}

type Values = {
  employeeId: number;
  periodYear: number;
  periodMonth: number;
  recordDate: string;
  locationId: number | null;
  lunchAmount: number;
  eligibleDays: number | null;
  amountPaid: number | null;
  remarks: string | null;
  status: RecordStatus;
  extraData: Record<string, string | number> | null;
};

/** Validates a manual entry with the same limits the importer applies. */
async function resolveValues(user: SessionUser, input: RecordInput, settings: LunchSettings, conn: Executor): Promise<Values> {
  const today = todayIst();
  const fieldErrors: Record<string, string> = {};

  const scope = employeeScopeSql(user, "e");
  const [employee] = await query<RecordRow[]>(`SELECT e.id, e.locationId FROM employees e WHERE e.id = ? AND ${scope.sql}`, [input.employeeId, ...scope.params], conn);
  if (!employee) fieldErrors.employeeId = "Employee not found in the employee master within your access";

  const current = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7));
  if (!settings.allowFuturePeriods && input.periodYear * 12 + input.periodMonth > current) fieldErrors.periodMonth = "This month is in the future";

  const lunchAmount = toPaise(input.lunchAmount, "Lunch amount");
  if (lunchAmount > settings.maxLunchAmount * 100) fieldErrors.lunchAmount = `More than the allowed maximum of ₹${settings.maxLunchAmount.toLocaleString("en-IN")}`;
  const amountPaid = input.amountPaid === null || input.amountPaid === undefined ? null : toPaise(input.amountPaid, "Amount paid");
  if (amountPaid === null && settings.requireAmountPaid) fieldErrors.amountPaid = "Amount paid is required";
  if (amountPaid !== null && amountPaid > lunchAmount) fieldErrors.amountPaid = "Cannot be more than the lunch amount";

  const eligibleDays = input.eligibleDays ?? null;
  if (eligibleDays === null && settings.requireEligibleDays) fieldErrors.eligibleDays = "Eligible days are required";
  const dayLimit = Math.min(settings.maxEligibleDays, daysInMonth(input.periodYear, input.periodMonth));
  if (eligibleDays !== null && eligibleDays > dayLimit) fieldErrors.eligibleDays = `Cannot be more than ${dayLimit}`;

  const recordDate = input.dateMode === "AUTO" ? today : (input.recordDate || today);
  const [rdYear, rdMonth, rdDay] = recordDate.split("-").map(Number);
  const recordDateObj = new Date(Date.UTC(rdYear, rdMonth - 1, rdDay));
  const recordDateValid =
    !Number.isNaN(recordDateObj.getTime()) &&
    recordDateObj.getUTCFullYear() === rdYear &&
    recordDateObj.getUTCMonth() === rdMonth - 1 &&
    recordDateObj.getUTCDate() === rdDay;
  if (!recordDateValid) fieldErrors.recordDate = "Use a valid date";
  else if (recordDate > today) fieldErrors.recordDate = "The record date cannot be in the future";

  let locationId = input.locationId ?? (employee ? numOrNull(employee.locationId) : null);
  if (input.locationId) {
    const [loc] = await query<RecordRow[]>("SELECT id FROM locations WHERE id = ?", [input.locationId], conn);
    if (!loc) fieldErrors.locationId = "Select a valid location";
    else if (user.scopeLocationIds.length && !user.scopeLocationIds.includes(input.locationId)) fieldErrors.locationId = "This location is outside your access";
    else if (settings.requireLocationMatch && employee && employee.locationId && num(employee.locationId) !== input.locationId) {
      fieldErrors.locationId = "Must match the employee's location in the employee master";
    }
  }
  if (!locationId) locationId = null;

  const extra: Record<string, string | number> = {};
  if (input.extraData?.brand !== undefined && input.extraData?.brand !== null) {
    const brandText = String(input.extraData.brand).trim();
    if (brandText) extra.brand = brandText.slice(0, 120);
  }
  for (const field of settings.customFields) {
    const raw = input.extraData?.[field.key];
    const text = raw === undefined || raw === null ? "" : String(raw).trim();
    if (!text) {
      if (field.required) fieldErrors[`extraData.${field.key}`] = `${field.label} is required`;
      continue;
    }
    if (field.type === "number") {
      const n = Number(text.replace(/,/g, ""));
      if (!Number.isFinite(n)) fieldErrors[`extraData.${field.key}`] = `${field.label} must be a number`;
      else extra[field.key] = n;
    } else extra[field.key] = text.slice(0, 200);
  }

  if (Object.keys(fieldErrors).length) {
    throw new HttpError(422, "Please correct the highlighted fields", { fieldErrors });
  }
  const status: RecordStatus = input.status && input.status !== "AUTO" ? input.status : deriveStatus(lunchAmount, amountPaid);
  return {
    employeeId: input.employeeId,
    periodYear: input.periodYear,
    periodMonth: input.periodMonth,
    recordDate,
    locationId,
    lunchAmount,
    eligibleDays,
    amountPaid,
    remarks: input.remarks?.trim() || null,
    status,
    extraData: Object.keys(extra).length ? extra : null,
  };
}

const activeKeyOf = (v: Pick<Values, "employeeId" | "periodYear" | "periodMonth">) => `${v.employeeId}:${v.periodYear}-${v.periodMonth}`;

async function assertNoDuplicate(v: Values, conn: Executor, exceptId?: number) {
  const [dup] = await query<RecordRow[]>(
    "SELECT id FROM lunch_records WHERE activeKey = ? AND (? IS NULL OR id <> ?) FOR UPDATE",
    [activeKeyOf(v), exceptId ?? null, exceptId ?? null],
    conn,
  );
  if (dup) {
    throw new HttpError(409, `A lunch record for this employee in ${periodLabel(v.periodYear, v.periodMonth)} already exists. Open it and edit it instead.`, {
      existingId: num(dup.id),
    });
  }
}

/** Snapshot stored in the change history (amounts in paise). */
function snapshot(v: Values | LunchRecord) {
  return {
    employeeId: v.employeeId,
    periodYear: v.periodYear,
    periodMonth: v.periodMonth,
    recordDate: v.recordDate,
    locationId: v.locationId,
    lunchAmount: v.lunchAmount,
    eligibleDays: v.eligibleDays,
    amountPaid: v.amountPaid,
    remarks: v.remarks,
    status: v.status,
    extraData: v.extraData,
  };
}

function changedFields(before: ReturnType<typeof snapshot>, after: ReturnType<typeof snapshot>): string[] {
  return (Object.keys(after) as (keyof typeof after)[]).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
}

function notify(type: string, payload: Record<string, unknown>) {
  broadcast(type, payload, null, { permission: [LUNCH_PERM.view] });
}

export async function createRecord(user: SessionUser, input: RecordInput, ip: string | null) {
  const settings = await loadLunchSettings();
  const id = await withTransaction(async (conn) => {
    const v = await resolveValues(user, input, settings, conn);
    await assertNoDuplicate(v, conn);
    const res = await execute(
      `INSERT INTO lunch_records (employeeId, periodYear, periodMonth, recordDate, locationId, lunchAmount, eligibleDays, amountPaid, remarks,
          status, extraData, source, activeKey, createdById, updatedById)
       VALUES (?,?,?,?,?,?,?,?,?,?,?, 'MANUAL', ?,?,?)`,
      [
        v.employeeId, v.periodYear, v.periodMonth, v.recordDate, v.locationId, v.lunchAmount, v.eligibleDays, v.amountPaid, v.remarks,
        v.status, v.extraData ? JSON.stringify(v.extraData) : null, activeKeyOf(v), user.id, user.id,
      ],
      conn,
    );
    await writeLunchAudit({ action: "CREATED", actor: user, recordId: res.insertId, employeeId: v.employeeId, after: snapshot(v), ip }, conn);
    return res.insertId;
  });
  await ledgerEvent("LUNCH_RECORD_CREATED", `Lunch amount record #${id} added`, "lunch_record", id, LUNCH_PERM.create);
  notify("LUNCH_UPDATED", { recordId: id });
  return loadRecord(user, id);
}

export async function updateRecord(user: SessionUser, id: number, input: RecordInput & { version: number }, ip: string | null) {
  const settings = await loadLunchSettings();
  const changed = await withTransaction(async (conn) => {
    const before = await loadRecord(user, id, conn, { forUpdate: true });
    if (before.version !== input.version) {
      throw new HttpError(409, "Someone else changed this record while you were editing it. Reload it to see the latest values.");
    }
    const v = await resolveValues(user, input, settings, conn);
    // A record keeps its location when it was not changed and the form did not send one.
    if (!input.locationId && before.locationId && v.employeeId === before.employeeId) v.locationId = before.locationId;
    await assertNoDuplicate(v, conn, id);
    const fields = changedFields(snapshot(before), snapshot(v));
    if (!fields.length) return [];
    const res = await execute(
      `UPDATE lunch_records SET employeeId = ?, periodYear = ?, periodMonth = ?, recordDate = ?, locationId = ?, lunchAmount = ?, eligibleDays = ?,
          amountPaid = ?, remarks = ?, status = ?, extraData = ?, activeKey = ?, updatedById = ?, version = version + 1
        WHERE id = ? AND version = ? AND deletedAt IS NULL`,
      [
        v.employeeId, v.periodYear, v.periodMonth, v.recordDate, v.locationId, v.lunchAmount, v.eligibleDays, v.amountPaid, v.remarks, v.status,
        v.extraData ? JSON.stringify(v.extraData) : null, activeKeyOf(v), user.id, id, input.version,
      ],
      conn,
    );
    if (res.affectedRows !== 1) throw new HttpError(409, "Someone else changed this record while you were editing it. Reload it to see the latest values.");
    await writeLunchAudit(
      { action: "UPDATED", actor: user, recordId: id, employeeId: v.employeeId, before: snapshot(before), after: snapshot(v), changedFields: fields, ip },
      conn,
    );
    return fields;
  });
  if (changed.length) {
    await ledgerEvent("LUNCH_RECORD_UPDATED", `Lunch amount record #${id} changed (${changed.join(", ")})`, "lunch_record", id, LUNCH_PERM.edit);
    notify("LUNCH_UPDATED", { recordId: id });
  }
  return { record: await loadRecord(user, id), changedFields: changed };
}

export async function deleteRecord(user: SessionUser, id: number, reason: string, ip: string | null) {
  const text = reason.trim();
  if (text.length < 3) throw new HttpError(422, "Give a reason for deleting this record");
  await withTransaction(async (conn) => {
    const before = await loadRecord(user, id, conn, { forUpdate: true });
    await execute(
      "UPDATE lunch_records SET deletedAt = CURRENT_TIMESTAMP(3), deletedById = ?, deleteReason = ?, activeKey = NULL, updatedById = ?, version = version + 1 WHERE id = ? AND deletedAt IS NULL",
      [user.id, text.slice(0, 255), user.id, id],
      conn,
    );
    await writeLunchAudit({ action: "DELETED", actor: user, recordId: id, employeeId: before.employeeId, before: snapshot(before), reason: text, ip }, conn);
  });
  await ledgerEvent("LUNCH_RECORD_DELETED", `Lunch amount record #${id} deleted`, "lunch_record", id, LUNCH_PERM.delete);
  notify("LUNCH_UPDATED", { recordId: id });
}

// ---------------------------------------------------------------------------
// Employee lookup (for the entry form)
// ---------------------------------------------------------------------------

export async function lookupEmployees(user: SessionUser, q: string | null, id: number | null) {
  const scope = employeeScopeSql(user, "e");
  const parts = [scope.sql];
  const params: unknown[] = [...scope.params];
  if (id) {
    parts.push("e.id = ?");
    params.push(id);
  } else if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    parts.push("(e.fullName LIKE ? OR e.employeeCode LIKE ?)");
    params.push(like, like);
  }
  const rows = await query<RecordRow[]>(
    `SELECT e.id, e.employeeCode, e.fullName, e.statusCode, e.locationId, loc.code AS locationCode, loc.name AS locationName,
            e.departmentId, d.name AS departmentName, des.name AS designationName, (e.photoPath IS NOT NULL AND e.photoPath <> '') AS hasPhoto
       FROM employees e
       LEFT JOIN locations loc ON loc.id = e.locationId
       LEFT JOIN departments d ON d.id = e.departmentId
       LEFT JOIN designations des ON des.id = e.designationId
      WHERE ${parts.join(" AND ")}
      ORDER BY (e.statusCode = 'ACTIVE') DESC, e.fullName ASC LIMIT 20`,
    params,
  );
  return rows.map((r) => ({
    id: num(r.id),
    employeeCode: String(r.employeeCode),
    fullName: String(r.fullName),
    statusCode: String(r.statusCode),
    locationId: numOrNull(r.locationId),
    locationCode: (r.locationCode as string | null) ?? null,
    locationName: (r.locationName as string | null) ?? null,
    departmentName: (r.departmentName as string | null) ?? null,
    designationName: (r.designationName as string | null) ?? null,
    hasPhoto: Boolean(num(r.hasPhoto)),
  }));
}
