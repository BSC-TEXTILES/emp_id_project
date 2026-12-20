/**
 * Employee Scan & Attendance: settings, request parsing and SQL scope helpers.
 */
import type { NextRequest } from "next/server";
import { query } from "../../database/connection";
import type { SessionUser } from "../auth";
import { HttpError } from "../http";
import { resolveClientIp } from "../security/client-ip";
import { employeeScopeSql, type Executor } from "../loans/recovery/common";
import { isValidIsoDate, resolveDatePresetRange, shiftIsoDays, todayIst } from "../date";
import { RANGE_PRESETS, type AttendanceSettings, type RangePreset } from "./constants";

export { employeeScopeSql, todayIst, type Executor };

export const num = (value: unknown): number => {
  if (value === null || value === undefined) return 0;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

export function requestIp(req: NextRequest): string | null {
  const value = resolveClientIp(req);
  return value === "unknown" ? null : value;
}

export const iso = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const DEFAULTS: Record<string, string> = {
  check_in_deadline: "10:30",
  missed_check_in_alerts: "true",
  min_minutes_before_check_out: "5",
  enforce_store_match: "true",
  capture_location: "optional",
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function settingsFromMap(map: Map<string, string>): AttendanceSettings {
  const get = (k: string) => map.get(k) ?? DEFAULTS[k];
  const deadline = get("check_in_deadline");
  const minutes = Number(get("min_minutes_before_check_out"));
  return {
    checkInDeadline: HHMM.test(deadline) ? deadline : DEFAULTS.check_in_deadline,
    missedCheckInAlerts: get("missed_check_in_alerts") === "true",
    minMinutesBeforeCheckOut: Number.isInteger(minutes) && minutes >= 0 && minutes <= 240 ? minutes : 5,
    enforceStoreMatch: get("enforce_store_match") !== "false",
    captureLocation: get("capture_location") === "off" ? "off" : "optional",
  };
}

export async function loadAttendanceSettings(conn?: Executor): Promise<AttendanceSettings> {
  const rows = await query<{ key: string; value: string | null }[]>("SELECT `key`, `value` FROM attendance_settings", [], conn).catch(() => []);
  return settingsFromMap(new Map(rows.map((r) => [r.key, r.value ?? ""])));
}

/** Configurable duplicate-scan prevention interval (seconds, default 120s). */
export async function loadDuplicateScanInterval(conn?: Executor): Promise<number> {
  const rows = await query<{ value: string | null }[]>(
    "SELECT `value` FROM attendance_settings WHERE `key` = 'duplicate_scan_interval_seconds' LIMIT 1",
    [],
    conn,
  ).catch(() => []);
  const n = Number(rows[0]?.value);
  return Number.isInteger(n) && n >= 0 && n <= 86400 ? n : 120;
}

/** Validates a settings update; returns the key/value rows to store. */
export function validateSettings(body: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  if (body.checkInDeadline !== undefined) {
    const v = String(body.checkInDeadline).trim();
    if (!HHMM.test(v)) throw new HttpError(422, "Enter the check-in deadline as HH:MM (24-hour)");
    out.check_in_deadline = v;
  }
  if (body.missedCheckInAlerts !== undefined) out.missed_check_in_alerts = body.missedCheckInAlerts === true ? "true" : "false";
  if (body.minMinutesBeforeCheckOut !== undefined) {
    const n = Number(body.minMinutesBeforeCheckOut);
    if (!Number.isInteger(n) || n < 0 || n > 240) throw new HttpError(422, "Minimum minutes before check-out must be a whole number from 0 to 240");
    out.min_minutes_before_check_out = String(n);
  }
  if (body.enforceStoreMatch !== undefined) out.enforce_store_match = body.enforceStoreMatch === false ? "false" : "true";
  if (body.captureLocation !== undefined) {
    if (body.captureLocation !== "off" && body.captureLocation !== "optional") throw new HttpError(422, "Invalid location capture setting");
    out.capture_location = String(body.captureLocation);
  }
  if (body.duplicateScanIntervalSeconds !== undefined) {
    const s = Number(body.duplicateScanIntervalSeconds);
    if (!Number.isInteger(s) || s < 0 || s > 86400) throw new HttpError(422, "Duplicate scan prevention interval must be 0 to 86400 seconds");
    out.duplicate_scan_interval_seconds = String(s);
  }
  if (!Object.keys(out).length) throw new HttpError(422, "Nothing to update");
  return out;
}

// ---------------------------------------------------------------------------
// Date range
// ---------------------------------------------------------------------------

export type DateRange = { preset: RangePreset; from: string; to: string; days: string[] };

const MAX_RANGE_DAYS = 366;

export function parseRange(sp: URLSearchParams, today = todayIst()): DateRange {
  const raw = sp.get("preset") || "today";
  if (!(RANGE_PRESETS as readonly string[]).includes(raw)) throw new HttpError(422, "Invalid date filter");
  const preset = raw as RangePreset;
  let from: string;
  let to: string;
  if (preset === "custom") {
    from = sp.get("from")?.trim() ?? "";
    to = sp.get("to")?.trim() ?? "";
    if (!isValidIsoDate(from) || !isValidIsoDate(to)) throw new HttpError(422, "Choose a valid start date and end date");
    if (from > to) throw new HttpError(422, "The start date must be on or before the end date");
    if (to > today) to = today;
    if (from > today) throw new HttpError(422, "The start date cannot be in the future");
  } else {
    ({ from, to } = resolveDatePresetRange(preset, null, null, today));
  }
  const days: string[] = [];
  for (let d = from; d <= to; d = shiftIsoDays(d, 1)) {
    days.push(d);
    if (days.length > MAX_RANGE_DAYS) throw new HttpError(422, `Choose a range of at most ${MAX_RANGE_DAYS} days`);
  }
  return { preset, from, to, days };
}

export function intParam(sp: URLSearchParams, name: string): number | null {
  const raw = sp.get(name);
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 1e9) throw new HttpError(422, `Invalid ${name}`);
  return n;
}

/** A location filter: must be inside the user's scope. */
export function locationParam(sp: URLSearchParams, user: SessionUser): number | null {
  const id = intParam(sp, "locationId");
  if (id && user.scopeLocationIds.length && !user.scopeLocationIds.includes(id)) {
    throw new HttpError(403, "That store is outside your access");
  }
  return id;
}

// ---------------------------------------------------------------------------
// Scope SQL
// ---------------------------------------------------------------------------

/**
 * Locations whose store-level events (an invalid QR scanned at the store, a
 * missed check-in summary) the user may see: users limited to their own
 * records (OWN / SELECTED / DEPARTMENTS) see none.
 */
export function locationVisibleSql(user: SessionUser, column: string): { sql: string; params: unknown[] } {
  if (user.dataScope !== "ALL") return { sql: "0=1", params: [] };
  if (!user.scopeLocationIds.length) return { sql: "1=1", params: [] };
  return { sql: `${column} IN (?)`, params: [user.scopeLocationIds] };
}

/** Scans the user may see: their employees' scans, plus anything scanned at their stores. */
export function scanScopeSql(user: SessionUser, scanAlias = "s", employeeAlias = "e"): { sql: string; params: unknown[] } {
  const emp = employeeScopeSql(user, employeeAlias);
  const loc = locationVisibleSql(user, `${scanAlias}.scanLocationId`);
  return { sql: `((${employeeAlias}.id IS NOT NULL AND ${emp.sql}) OR ${loc.sql})`, params: [...emp.params, ...loc.params] };
}

/** SQL CASE mirroring deriveWorkingStatus(); `t` is today's attendance record. */
export function workingStatusSql(employeeAlias = "e", todayAlias = "t", locationAlias = "loc"): string {
  return `CASE
    WHEN ${employeeAlias}.statusCode = 'DISABLED' THEN 'DISABLED'
    WHEN ${employeeAlias}.statusCode = 'TRANSFERRED' THEN 'TRANSFERRED'
    WHEN ${employeeAlias}.statusCode = 'ON_LEAVE' THEN 'ON_LEAVE'
    WHEN ${employeeAlias}.statusCode IN ('INACTIVE', 'RESIGNED', 'TERMINATED') THEN 'INACTIVE'
    WHEN ${employeeAlias}.locationId IS NOT NULL AND ${locationAlias}.isActive = 0 THEN 'DISABLED'
    WHEN ${todayAlias}.status = 'CHECKED_IN' THEN 'WORKING'
    WHEN ${todayAlias}.status = 'CHECKED_OUT' THEN 'CHECKED_OUT'
    ELSE 'NOT_WORKING' END`;
}

export function likeParam(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Device label from the browser user agent, e.g. "Chrome on Android". */
export function deviceLabel(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  const ua = userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "unknown OS";
  const kind = /Mobi|Android|iPhone/.test(ua) ? "mobile" : /iPad|Tablet/.test(ua) ? "tablet" : "desktop";
  return `${browser} on ${os} (${kind})`;
}
