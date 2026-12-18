/**
 * Lunch Amount Management: settings, request filters → SQL (always inside the
 * user's data scope) and the module change history.
 */
import type { NextRequest } from "next/server";
import { query, execute } from "../../database/connection";
import type { SessionUser } from "../auth";
import { HttpError } from "../http";
import { recordAuditEvent } from "../audit-trail/ledger";
import { employeeScopeSql, todayIst, type Executor } from "../loans/recovery/common";
import { resolveClientIp } from "../security/client-ip";
import { DATE_PRESETS, DATE_PRESET_LABEL, RECORD_STATUSES, type CustomField, type DatePreset, type LunchSettings, type RecordStatus } from "./constants";

export { todayIst, employeeScopeSql, type Executor };

export const num = (value: unknown): number => {
  if (value === null || value === undefined) return 0;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};
export const numOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : num(value));

export function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function requestIp(req: NextRequest): string | null {
  const value = resolveClientIp(req);
  return value === "unknown" ? null : value;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

type SettingDef = { field: keyof LunchSettings; type: "integer" | "boolean" | "money" | "fields"; min?: number; max?: number; fallback: string; label: string };

export const SETTING_DEFS: Record<string, SettingDef> = {
  max_lunch_amount: { field: "maxLunchAmount", type: "money", min: 1, max: 10_000_000, fallback: "100000", label: "Maximum lunch amount per record (₹)" },
  max_eligible_days: { field: "maxEligibleDays", type: "integer", min: 1, max: 31, fallback: "31", label: "Maximum eligible days per month" },
  import_max_rows: { field: "importMaxRows", type: "integer", min: 10, max: 20000, fallback: "5000", label: "Maximum rows per Excel import" },
  require_eligible_days: { field: "requireEligibleDays", type: "boolean", fallback: "false", label: "Eligible days are required" },
  require_amount_paid: { field: "requireAmountPaid", type: "boolean", fallback: "false", label: "Amount paid is required" },
  require_location_match: { field: "requireLocationMatch", type: "boolean", fallback: "false", label: "Reject rows whose location differs from the employee master" },
  allow_future_periods: { field: "allowFuturePeriods", type: "boolean", fallback: "false", label: "Allow records for future months" },
  daily_rate: { field: "dailyRate", type: "money", min: 0, max: 100_000, fallback: "0", label: "Daily lunch rate used to suggest amounts (₹, 0 = off)" },
  custom_fields: { field: "customFields", type: "fields", fallback: "[]", label: "Additional fields" },
};

const CUSTOM_KEY = /^[a-z][a-z0-9_]{1,29}$/;

export function cleanCustomFields(value: unknown): CustomField[] {
  if (!Array.isArray(value)) throw new HttpError(422, "Additional fields must be a list");
  if (value.length > 10) throw new HttpError(422, "At most 10 additional fields can be configured");
  const keys = new Set<string>();
  return value.map((raw, i) => {
    const f = (raw ?? {}) as Record<string, unknown>;
    const label = String(f.label ?? "").trim().slice(0, 60);
    const key = String(f.key ?? label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")).slice(0, 30);
    if (!label) throw new HttpError(422, `Additional field ${i + 1} needs a label`);
    if (!CUSTOM_KEY.test(key)) throw new HttpError(422, `Additional field '${label}' needs a key of letters, digits and underscores`);
    if (keys.has(key)) throw new HttpError(422, `Additional field key '${key}' is used twice`);
    keys.add(key);
    const type = f.type === "number" ? "number" : "text";
    return { key, label, type, required: f.required === true };
  });
}

export async function loadLunchSettings(conn?: Executor): Promise<LunchSettings> {
  const rows = await query<{ key: string; value: string | null }[]>("SELECT `key`, `value` FROM lunch_settings", [], conn);
  const map = new Map(rows.map((r) => [r.key, r.value ?? ""]));
  const out: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(SETTING_DEFS)) {
    const raw = map.get(key) ?? def.fallback;
    if (def.type === "boolean") out[def.field] = raw === "true";
    else if (def.type === "fields") {
      try {
        out[def.field] = cleanCustomFields(JSON.parse(raw || "[]"));
      } catch {
        out[def.field] = [];
      }
    } else {
      const n = Number(raw);
      const ok = Number.isFinite(n) && n >= (def.min ?? 0) && n <= (def.max ?? 1e12) && (def.type === "money" || Number.isInteger(n));
      out[def.field] = ok ? n : Number(def.fallback);
    }
  }
  return out as LunchSettings;
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

export type LunchFilters = {
  q: string | null;
  locationId: number | null;
  departmentId: number | null;
  employeeId: number | null;
  year: number | null;
  month: number | null;
  preset: DatePreset | null;
  from: string | null;
  to: string | null;
  status: RecordStatus | null;
  source: "MANUAL" | "IMPORT" | null;
};

function intParam(sp: URLSearchParams, name: string, min: number, max: number): number | null {
  const raw = sp.get(name);
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(422, `Invalid ${name}`);
  return n;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isoParam(sp: URLSearchParams, name: string): string | null {
  const raw = sp.get(name)?.trim();
  if (!raw) return null;
  if (!ISO_DATE.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) throw new HttpError(422, `Invalid ${name} date`);
  return raw;
}

/** Reads list/report filters. A location outside the user's scope is rejected, never silently widened. */
export function parseFilters(sp: URLSearchParams, user: SessionUser): LunchFilters {
  const locationId = intParam(sp, "locationId", 1, 1e9);
  if (locationId && user.scopeLocationIds.length && !user.scopeLocationIds.includes(locationId)) {
    throw new HttpError(403, "That location is outside your access");
  }
  const presetRaw = sp.get("preset");
  const preset = presetRaw && (DATE_PRESETS as readonly string[]).includes(presetRaw) ? (presetRaw as DatePreset) : null;
  if (presetRaw && !preset) throw new HttpError(422, "Invalid date filter");
  const from = isoParam(sp, "from");
  const to = isoParam(sp, "to");
  if (preset === "custom" && (!from || !to)) throw new HttpError(422, "Choose both a start date and an end date");
  if (from && to && from > to) throw new HttpError(422, "The start date must be on or before the end date");
  const statusRaw = sp.get("status");
  const status = statusRaw && (RECORD_STATUSES as readonly string[]).includes(statusRaw) ? (statusRaw as RecordStatus) : null;
  const sourceRaw = sp.get("source");
  return {
    q: sp.get("q")?.trim().slice(0, 100) || null,
    locationId,
    departmentId: intParam(sp, "departmentId", 1, 1e9),
    employeeId: intParam(sp, "employeeId", 1, 1e9),
    year: intParam(sp, "year", 2000, 2100),
    month: intParam(sp, "month", 1, 12),
    preset,
    from,
    to,
    status,
    source: sourceRaw === "MANUAL" || sourceRaw === "IMPORT" ? sourceRaw : null,
  };
}

function shiftDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function previousPeriod(year: number, month: number) {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

/** Resolves a date preset against today (IST) into a record-date range or a period. */
export function resolvePreset(preset: DatePreset | null, from: string | null, to: string | null, today = todayIst()) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  switch (preset) {
    case "today":
      return { from: today, to: today, period: null };
    case "yesterday": {
      const y = shiftDays(today, -1);
      return { from: y, to: y, period: null };
    }
    case "last7":
      return { from: shiftDays(today, -6), to: today, period: null };
    case "last30":
      return { from: shiftDays(today, -29), to: today, period: null };
    case "currentMonth":
      return { from: null, to: null, period: { year, month } };
    case "previousMonth":
      return { from: null, to: null, period: previousPeriod(year, month) };
    case "custom":
      return { from, to, period: null };
    default:
      return { from, to, period: null };
  }
}

export type SqlWhere = { sql: string; params: unknown[] };

/**
 * WHERE clause over lunch_records r JOIN employees e (LEFT JOIN locations loc
 * on r.locationId). Always limited to live records inside the user's scope.
 * `ignore` drops filter groups (the dashboard's month cards ignore the date filters).
 */
export function filterSql(user: SessionUser, f: LunchFilters, ignore: { dates?: boolean } = {}): SqlWhere {
  const parts = ["r.deletedAt IS NULL"];
  const params: unknown[] = [];
  const scope = employeeScopeSql(user, "e");
  parts.push(scope.sql);
  params.push(...scope.params);
  if (f.q) {
    parts.push("(e.fullName LIKE ? OR e.employeeCode LIKE ? OR loc.name LIKE ? OR loc.code LIKE ?)");
    const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    params.push(like, like, like, like);
  }
  if (f.locationId) {
    parts.push("r.locationId = ?");
    params.push(f.locationId);
  }
  if (f.departmentId) {
    parts.push("e.departmentId = ?");
    params.push(f.departmentId);
  }
  if (f.employeeId) {
    parts.push("r.employeeId = ?");
    params.push(f.employeeId);
  }
  if (f.status) {
    parts.push("r.status = ?");
    params.push(f.status);
  }
  if (f.source) {
    parts.push("r.source = ?");
    params.push(f.source);
  }
  if (!ignore.dates) {
    if (f.year) {
      parts.push("r.periodYear = ?");
      params.push(f.year);
    }
    if (f.month) {
      parts.push("r.periodMonth = ?");
      params.push(f.month);
    }
    const range = resolvePreset(f.preset, f.from, f.to);
    if (range.period) {
      parts.push("r.periodYear = ? AND r.periodMonth = ?");
      params.push(range.period.year, range.period.month);
    }
    if (range.from) {
      parts.push("r.recordDate >= ?");
      params.push(range.from);
    }
    if (range.to) {
      parts.push("r.recordDate <= ?");
      params.push(range.to);
    }
  }
  return { sql: parts.join(" AND "), params };
}

export const RECORD_FROM = `lunch_records r
  JOIN employees e ON e.id = r.employeeId
  LEFT JOIN locations loc ON loc.id = r.locationId`;

/** Human-readable summary of the applied filters, printed on exports. */
export function describeFilters(f: LunchFilters, names: { location?: string | null; department?: string | null; employee?: string | null }): string {
  const parts: string[] = [];
  const range = resolvePreset(f.preset, f.from, f.to);
  if (f.preset && f.preset !== "custom") parts.push(DATE_PRESET_LABEL[f.preset]);
  if (range.from || range.to) parts.push(`Date ${range.from ?? "…"} to ${range.to ?? "…"}`);
  if (f.year) parts.push(`Year ${f.year}`);
  if (f.month) parts.push(`Month ${f.month}`);
  if (names.location) parts.push(`Location ${names.location}`);
  if (names.department) parts.push(`Department ${names.department}`);
  if (names.employee) parts.push(`Employee ${names.employee}`);
  if (f.status) parts.push(`Status ${f.status}`);
  if (f.q) parts.push(`Search "${f.q}"`);
  return parts.length ? parts.join(" · ") : "All records";
}

// ---------------------------------------------------------------------------
// Change history
// ---------------------------------------------------------------------------

export type LunchAuditEntry = {
  action: string;
  actor: Pick<SessionUser, "id" | "name" | "roleCode">;
  recordId?: number | null;
  importId?: number | null;
  employeeId?: number | null;
  before?: unknown;
  after?: unknown;
  changedFields?: string[] | null;
  reason?: string | null;
  ip?: string | null;
};

/** Writes a lunch_audit_logs row (call inside the transaction of the change). */
export async function writeLunchAudit(entry: LunchAuditEntry, conn?: Executor): Promise<void> {
  await execute(
    `INSERT INTO lunch_audit_logs (recordId, importId, employeeId, action, actorId, actorName, actorRole, beforeData, afterData, changedFields, reason, ip)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      entry.recordId ?? null,
      entry.importId ?? null,
      entry.employeeId ?? null,
      entry.action.slice(0, 40),
      entry.actor.id,
      entry.actor.name?.slice(0, 120) ?? null,
      entry.actor.roleCode?.slice(0, 40) ?? null,
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
      entry.changedFields ? JSON.stringify(entry.changedFields) : null,
      entry.reason?.slice(0, 255) ?? null,
      entry.ip?.slice(0, 64) ?? null,
    ],
    conn,
  );
}

/**
 * Mirrors an event into the system-wide audit ledger without amounts or
 * employee details: users of the audit module who are not authorised for
 * lunch amounts must not learn them there. Never throws.
 */
export async function ledgerEvent(eventType: string, description: string, entity: string, entityId: number | string | null, permission: string) {
  try {
    await recordAuditEvent({ eventType, description, entity, entityId, permission });
  } catch (error) {
    console.error("[lunch] audit ledger write failed", error);
  }
}
