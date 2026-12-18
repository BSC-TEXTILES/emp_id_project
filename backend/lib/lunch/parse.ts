/**
 * Lunch amount spreadsheet parsing and row validation. Pure functions: nothing
 * here touches the database, so the importer, the manual-entry API and the
 * unit tests share exactly the same rules.
 *
 * Flow: workbook grid → header detection + column mapping → RowInput (mapped
 * cell text per field) → validateRows() against the employee/location masters
 * and the existing records loaded by the caller.
 */
import { cellText, normaliseHeader, parseAmountCell, parseDateCell, compactEmployeeCode, type Cell, type LoadedSheet } from "../loans/recovery/spreadsheet";
import {
  IMPORT_FIELDS,
  IMPORT_FIELD_LABELS,
  REQUIRED_IMPORT_FIELDS,
  deriveStatus,
  type CustomField,
  type ImportField,
  type LunchSettings,
  type RecordStatus,
} from "./constants";

// ---------------------------------------------------------------------------
// Column mapping
// ---------------------------------------------------------------------------

/** Mapping targets: the fixed fields plus "custom:<key>" for configured custom fields. */
export type MapKey = ImportField | `custom:${string}`;
export type ColumnMapping = Partial<Record<MapKey, number>>;

const ALIASES: Record<ImportField, string[]> = {
  employeeCode: ["EMPLOYEE ID", "EMP ID", "EMPID", "EMPLOYEE CODE", "EMP CODE", "EMPLOYEE NO", "EMP NO", "EMPLOYEE NUMBER", "STAFF ID", "STAFF CODE", "ID NO", "CODE"],
  employeeName: ["EMPLOYEE NAME", "EMP NAME", "NAME", "STAFF NAME", "FULL NAME", "NAME OF EMPLOYEE", "NAME OF THE EMPLOYEE"],
  location: ["LOCATION", "STORE", "STORE LOCATION", "BRANCH", "STORE NAME", "LOCATION NAME", "STORE LOCATION NAME", "WORK LOCATION", "UNIT"],
  month: ["MONTH", "PERIOD", "MONTH YEAR", "PAY MONTH", "SALARY MONTH", "FOR MONTH", "LUNCH MONTH"],
  year: ["YEAR", "PAY YEAR", "FOR YEAR"],
  lunchAmount: ["LUNCH AMOUNT", "LUNCH AMT", "LUNCH", "LUNCH ALLOWANCE", "FOOD ALLOWANCE", "MEAL AMOUNT", "MEAL ALLOWANCE", "TOTAL LUNCH AMOUNT", "AMOUNT", "TOTAL AMOUNT"],
  eligibleDays: ["ELIGIBLE DAYS", "NO OF ELIGIBLE DAYS", "NUMBER OF ELIGIBLE DAYS", "DAYS", "NO OF DAYS", "LUNCH DAYS", "WORKING DAYS", "PRESENT DAYS"],
  amountPaid: ["AMOUNT PAID", "PAID AMOUNT", "PAID", "PAID AMT", "AMT PAID"],
  recordDate: ["DATE", "RECORD DATE", "PAYMENT DATE", "PAID DATE", "ENTRY DATE", "PAID ON"],
  remarks: ["REMARKS", "REMARK", "NOTES", "NOTE", "COMMENTS", "COMMENT"],
};

/** Columns we recognise but deliberately take from the employee master instead. */
const INFORMATIONAL = ["DEPARTMENT", "DEPT", "DESIGNATION", "SL NO", "S NO", "SR NO", "SNO", "SI NO", "SERIAL NO", "REMAINING AMOUNT", "BALANCE", "STATUS", "MOBILE", "PHONE"];

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** How well a normalised header matches one alias (0 = not at all). */
function aliasScore(header: string, alias: string): number {
  if (!header) return 0;
  if (header === alias) return 100;
  const compactH = header.replace(/ /g, "");
  const compactA = alias.replace(/ /g, "");
  if (compactH === compactA) return 95;
  // Slight spelling differences ("EMPLOYE ID", "LUNCH AMMOUNT").
  if (compactA.length >= 6 && levenshtein(compactH, compactA) <= (compactA.length >= 10 ? 2 : 1)) return 85;
  const hTokens = header.split(" ");
  const aTokens = alias.split(" ");
  // Header wraps the alias in extra words ("TOTAL LUNCH AMOUNT FOR MONTH").
  if (aTokens.length >= 2 && aTokens.every((t) => hTokens.includes(t))) return 75;
  if (aTokens.length === 1 && alias.length >= 4 && hTokens.includes(alias)) return 60;
  return 0;
}

function fieldScore(header: string, aliases: string[]): number {
  return Math.max(0, ...aliases.map((a) => aliasScore(header, a)));
}

export function customAliases(field: CustomField): string[] {
  const label = normaliseHeader(field.label);
  const key = normaliseHeader(field.key.replace(/_/g, " "));
  return [...new Set([label, key].filter(Boolean))];
}

export type AutoMapResult = {
  mapping: ColumnMapping;
  /** Header text of columns that were not mapped and are not informational. */
  unmatched: string[];
  /** Columns recognised as coming from the employee master (not imported). */
  informational: string[];
};

/**
 * Maps header cells to fields. Each column is used once, and the best scoring
 * (field, column) pairs are taken first, so "AMOUNT PAID" goes to Amount Paid
 * even though it also loosely matches Lunch Amount.
 */
export function autoMapHeaders(headers: string[], customFields: CustomField[] = []): AutoMapResult {
  const normalised = headers.map((h) => normaliseHeader(h));
  const targets: { key: MapKey; aliases: string[] }[] = [
    ...IMPORT_FIELDS.map((f) => ({ key: f as MapKey, aliases: ALIASES[f] })),
    ...customFields.map((c) => ({ key: `custom:${c.key}` as MapKey, aliases: customAliases(c) })),
  ];
  const candidates: { key: MapKey; col: number; score: number }[] = [];
  normalised.forEach((h, col) => {
    for (const t of targets) {
      const score = fieldScore(h, t.aliases);
      if (score > 0) candidates.push({ key: t.key, col, score });
    }
  });
  // Highest score first; on a tie prefer the left-most column and the more specific field order.
  candidates.sort((a, b) => b.score - a.score || a.col - b.col);
  const mapping: ColumnMapping = {};
  const usedCols = new Set<number>();
  for (const c of candidates) {
    if (mapping[c.key] !== undefined || usedCols.has(c.col)) continue;
    mapping[c.key] = c.col;
    usedCols.add(c.col);
  }
  const unmatched: string[] = [];
  const informational: string[] = [];
  normalised.forEach((h, col) => {
    if (!h || usedCols.has(col)) return;
    const label = String(headers[col] ?? "").trim();
    if (INFORMATIONAL.some((i) => h === i || h.startsWith(`${i} `))) informational.push(label);
    else unmatched.push(label);
  });
  return { mapping, unmatched, informational };
}

/** Applies a mapping chosen by a person (field → header text). Unknown headers are rejected. */
export function manualMapping(headers: string[], manual: Partial<Record<MapKey, string>>): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Map<number, MapKey>();
  for (const [key, header] of Object.entries(manual) as [MapKey, string | undefined][]) {
    if (!header) continue;
    const col = headers.findIndex((h) => String(h ?? "").trim() === header.trim());
    if (col < 0) throw new Error(`Column '${header}' is not in the sheet`);
    if (used.has(col)) throw new Error(`Column '${header}' is mapped to two fields`);
    used.set(col, key);
    mapping[key] = col;
  }
  return mapping;
}

export function mappingProblems(mapping: ColumnMapping, opts: { hasDefaultPeriod: boolean; customFields?: CustomField[] }): string[] {
  const problems: string[] = [];
  for (const f of REQUIRED_IMPORT_FIELDS) {
    if (mapping[f] === undefined) problems.push(`No column found for ${IMPORT_FIELD_LABELS[f]}`);
  }
  if (mapping.month === undefined && !opts.hasDefaultPeriod) {
    problems.push("No Month column found. Map one, or choose the month these amounts belong to.");
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Header detection and row extraction
// ---------------------------------------------------------------------------

const SERIAL_MIN = 20000;
const SERIAL_MAX = 80000;

function excelSerialToIso(n: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86_400_000).toISOString().slice(0, 10);
}

/** Cell → text for one field. Date-like fields turn Excel dates and serials into YYYY-MM-DD. */
export function fieldText(key: MapKey, value: Cell): string {
  if (value === null || value === undefined) return "";
  if ((key === "month" || key === "recordDate") && value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return "";
    return new Date(Math.round(value.getTime() / 86_400_000) * 86_400_000).toISOString().slice(0, 10);
  }
  if ((key === "month" || key === "recordDate") && typeof value === "number" && value > SERIAL_MIN && value < SERIAL_MAX) {
    return excelSerialToIso(value);
  }
  if (typeof value === "number") {
    // Avoid float noise such as 1234.5000000001 from formulas.
    return Number.isInteger(value) ? String(value) : String(Math.round(value * 1e6) / 1e6);
  }
  return cellText(value).replace(/\s+/g, " ").trim();
}

export type HeaderDetection = { index: number; headers: string[]; auto: AutoMapResult } | null;

/** Finds the header row in the first 20 rows: the one that maps the most fields (Employee ID or Lunch Amount required). */
export function detectHeaderRow(rows: Cell[][], customFields: CustomField[] = []): HeaderDetection {
  let best: HeaderDetection = null;
  let bestCount = 0;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const headers = (rows[i] ?? []).map((c) => cellText(c));
    if (headers.filter(Boolean).length < 2) continue;
    const auto = autoMapHeaders(headers, customFields);
    const count = Object.keys(auto.mapping).length;
    const anchor = auto.mapping.employeeCode !== undefined || auto.mapping.lunchAmount !== undefined;
    if (anchor && count >= 2 && count > bestCount) {
      best = { index: i, headers, auto };
      bestCount = count;
    }
  }
  return best;
}

/** The first row with at least two filled cells: offered for manual mapping when detection fails. */
export function firstNonEmptyRow(rows: Cell[][]): { index: number; headers: string[] } | null {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const headers = (rows[i] ?? []).map((c) => cellText(c));
    if (headers.filter(Boolean).length >= 2) return { index: i, headers };
  }
  return null;
}

/** Mapped cell text per field, as typed in the sheet. Keys: ImportField or "custom:<key>". */
export type RowInput = Partial<Record<MapKey, string>>;

export type ExtractedRow = { rowNumber: number; input: RowInput; raw: Record<string, string> };

export function extractRows(
  sheet: LoadedSheet,
  headerIndex: number,
  headers: string[],
  mapping: ColumnMapping,
): { rows: ExtractedRow[]; emptyRows: number } {
  const rows: ExtractedRow[] = [];
  let emptyRows = 0;
  for (let i = headerIndex + 1; i < sheet.rows.length; i++) {
    const cells = sheet.rows[i] ?? [];
    if (cells.every((c) => cellText(c) === "")) {
      emptyRows++;
      continue;
    }
    const input: RowInput = {};
    for (const [key, col] of Object.entries(mapping) as [MapKey, number][]) {
      const text = fieldText(key, cells[col] ?? null);
      if (text) input[key] = text;
    }
    const raw: Record<string, string> = {};
    headers.forEach((h, col) => {
      const label = (h || `Column ${col + 1}`).slice(0, 80);
      const text = cellText(cells[col] ?? null);
      if (text) raw[label] = text.slice(0, 500);
    });
    rows.push({ rowNumber: i + 1, input, raw });
  }
  // Trailing blank rows are not reported: only blanks between data rows count.
  let trailing = 0;
  for (let i = sheet.rows.length - 1; i > headerIndex; i--) {
    if ((sheet.rows[i] ?? []).every((c) => cellText(c) === "")) trailing++;
    else break;
  }
  return { rows, emptyRows: Math.max(0, emptyRows - trailing) };
}

// ---------------------------------------------------------------------------
// Value parsing
// ---------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12,
};

function monthFromName(text: string): number | null {
  const t = text.toUpperCase().replace(/[^A-Z]/g, "");
  if (t.length < 3) return null;
  const key = t.startsWith("SEPT") ? "SEPT" : t.slice(0, 3);
  const n = MONTHS[key];
  if (!n) return null;
  // "MARCH", "MAR" are fine; "MARKET" is not a month.
  const full = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"][n - 1];
  return full.startsWith(t) ? n : null;
}

const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/**
 * Parses the Month cell (and Year cell when present) into a period.
 * Accepts: Jan, January, 1, 01 (with a Year column); Jan-2026, January 2026,
 * Jan'26, 2026-01, 01/2026, 2026-01-15 and Excel dates (without one).
 */
export function parsePeriod(monthText: string | undefined, yearText: string | undefined): { year: number; month: number } {
  const m = (monthText ?? "").trim();
  const y = (yearText ?? "").trim();
  let year: number | null = null;
  if (y) {
    if (!/^\d{4}$|^\d{2}$/.test(y)) throw new Error(`Year '${y}' is not a valid year`);
    year = fullYear(y);
  }
  if (!m) throw new Error("Month is missing");

  // Month only, year from the Year column.
  if (/^\d{1,2}$/.test(m)) {
    const month = Number(m);
    if (month < 1 || month > 12) throw new Error(`Month '${m}' must be between 1 and 12`);
    if (year === null) throw new Error(`Month '${m}' has no year; add a Year column or write it as ${m}-${new Date().getFullYear()}`);
    return { year, month };
  }
  const nameOnly = monthFromName(m);
  if (nameOnly && /^[A-Za-z.]+$/.test(m)) {
    if (year === null) throw new Error(`Month '${m}' has no year; add a Year column or write it as ${m.slice(0, 3)}-${new Date().getFullYear()}`);
    return { year, month: nameOnly };
  }

  let match = /^([A-Za-z]{3,9})[\s\-/.,']*(\d{4}|\d{2})$/.exec(m);
  if (match) {
    const month = monthFromName(match[1]);
    if (month) return { year: fullYear(match[2]), month };
  }
  match = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?$/.exec(m);
  if (match && Number(match[2]) >= 1 && Number(match[2]) <= 12) return { year: Number(match[1]), month: Number(match[2]) };
  match = /^(?:\d{1,2}[-/.])?(\d{1,2})[-/.](\d{4}|\d{2})$/.exec(m);
  if (match && Number(match[1]) >= 1 && Number(match[1]) <= 12) return { year: fullYear(match[2]), month: Number(match[1]) };
  match = /^(\d{1,2})[-/.\s]([A-Za-z]{3,9})[-/.\s,]*(\d{4}|\d{2})$/.exec(m);
  if (match) {
    const month = monthFromName(match[2]);
    if (month) return { year: fullYear(match[3]), month };
  }
  throw new Error(`Month '${m}' is not recognised; use a format like Jan-2026 or 2026-01`);
}

/** Rupees text → paise. Blank → null. */
export function parseAmount(text: string | undefined, label: string): number | null {
  if (text === undefined || text.trim() === "") return null;
  return parseAmountCell(text, label);
}

export function parseWholeNumber(text: string | undefined, label: string): number | null {
  if (text === undefined || text.trim() === "") return null;
  const s = text.trim().replace(/,/g, "");
  if (!/^\d+(\.0+)?$/.test(s)) throw new Error(`${label}: '${text.trim()}' must be a whole number`);
  return Number(s.split(".")[0]);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export const normName = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * True when the name in the sheet refers to the master name: same words in any
 * order, initials allowed ("R Kumar" ↔ "Ravi Kumar"), spacing ignored.
 */
export function namesMatch(sheetName: string, masterName: string): boolean {
  const a = normName(sheetName);
  const b = normName(masterName);
  if (!a || a === b) return true;
  if (a.replace(/ /g, "") === b.replace(/ /g, "")) return true;
  const masterTokens = b.split(" ");
  const used = new Set<number>();
  return a.split(" ").every((token) => {
    const idx = masterTokens.findIndex(
      (m, i) => !used.has(i) && (m === token || (token.length === 1 && m.startsWith(token)) || (token.length >= 3 && m.startsWith(token))),
    );
    if (idx < 0) return false;
    used.add(idx);
    return true;
  });
}

export type LocationRef = { id: number; code: string; name: string };

const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Finds a location by code or name ("DVG", "Davangere", "BSC Davangere Store"). */
export function matchLocation(text: string, locations: LocationRef[]): { location: LocationRef | null; ambiguous: boolean } {
  const t = compact(text);
  if (!t) return { location: null, ambiguous: false };
  const exact = locations.filter((l) => compact(l.code) === t || compact(l.name) === t);
  if (exact.length === 1) return { location: exact[0], ambiguous: false };
  if (exact.length > 1) return { location: null, ambiguous: true };
  const loose = locations.filter((l) => {
    const n = compact(l.name);
    return (n.length >= 4 && t.includes(n)) || (t.length >= 4 && n.includes(t));
  });
  if (loose.length === 1) return { location: loose[0], ambiguous: false };
  return { location: null, ambiguous: loose.length > 1 };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type EmployeeRef = {
  id: number;
  employeeCode: string;
  fullName: string;
  locationId: number | null;
  statusCode: string;
  /** Inside the uploading user's data scope. */
  inScope: boolean;
};

export type ExistingRecord = {
  id: number;
  version: number;
  locationId: number | null;
  lunchAmount: number;
  eligibleDays: number | null;
  amountPaid: number | null;
  remarks: string | null;
  recordDate: string;
  status: RecordStatus;
  extraData: Record<string, string | number> | null;
};

export type ValidationContext = {
  /** Keyed by compactEmployeeCode(). */
  employees: Map<string, EmployeeRef>;
  locations: LocationRef[];
  /** Locations the user is limited to (empty = all). */
  scopeLocationIds: number[];
  settings: LunchSettings;
  today: string;
  defaultPeriod: { year: number; month: number } | null;
  /** Live records keyed by `${employeeId}:${year}-${month}`. */
  existing: Map<string, ExistingRecord>;
};

export type RowStatus = "VALID" | "INVALID" | "DUPLICATE" | "EXISTING";

export type RowPlan = {
  rowNumber: number;
  status: RowStatus;
  errors: string[];
  warnings: string[];
  employeeCode: string | null;
  employeeName: string | null;
  employeeId: number | null;
  locationId: number | null;
  periodYear: number | null;
  periodMonth: number | null;
  recordDate: string | null;
  lunchAmount: number | null;
  eligibleDays: number | null;
  amountPaid: number | null;
  remarks: string | null;
  extraData: Record<string, string | number> | null;
  existingRecordId: number | null;
  /** An existing record already holds exactly these values. */
  unchanged: boolean;
  /** Status the record gets when saved. */
  recordStatus: RecordStatus | null;
};

export const existingKey = (employeeId: number, year: number, month: number) => `${employeeId}:${year}-${month}`;

function catchError(errors: string[], fn: () => void) {
  try {
    fn();
  } catch (error) {
    errors.push((error as Error).message);
  }
}

function sameText(a: string | null | undefined, b: string | null | undefined) {
  return (a ?? "").trim() === (b ?? "").trim();
}

/** Validates one row's values (no duplicate check across rows). */
export function validateRow(rowNumber: number, input: RowInput, ctx: ValidationContext): RowPlan {
  const errors: string[] = [];
  const warnings: string[] = [];
  const s = ctx.settings;
  const plan: RowPlan = {
    rowNumber,
    status: "INVALID",
    errors,
    warnings,
    employeeCode: input.employeeCode?.trim().toUpperCase() || null,
    employeeName: input.employeeName?.trim() || null,
    employeeId: null,
    locationId: null,
    periodYear: null,
    periodMonth: null,
    recordDate: null,
    lunchAmount: null,
    eligibleDays: null,
    amountPaid: null,
    remarks: null,
    extraData: null,
    existingRecordId: null,
    unchanged: false,
    recordStatus: null,
  };

  // Employee
  let employee: EmployeeRef | undefined;
  if (!plan.employeeCode) errors.push("Employee ID is missing");
  else {
    employee = ctx.employees.get(compactEmployeeCode(plan.employeeCode));
    if (!employee || !employee.inScope) {
      errors.push(`Employee ID '${plan.employeeCode}' was not found in the employee master${employee ? " within your access" : ""}`);
      employee = undefined;
    } else {
      plan.employeeId = employee.id;
      plan.employeeCode = employee.employeeCode;
      if (plan.employeeName && !namesMatch(plan.employeeName, employee.fullName)) {
        errors.push(`Employee name '${plan.employeeName}' does not match Employee ID ${employee.employeeCode} (${employee.fullName})`);
      }
      plan.employeeName = employee.fullName;
      if (employee.statusCode !== "ACTIVE") warnings.push(`Employee status is ${employee.statusCode.toLowerCase()}`);
    }
  }

  // Location
  if (input.location) {
    const { location, ambiguous } = matchLocation(input.location, ctx.locations);
    if (!location) errors.push(ambiguous ? `Location '${input.location}' matches more than one location; use the location code` : `Location '${input.location}' is not a valid location`);
    else if (ctx.scopeLocationIds.length && !ctx.scopeLocationIds.includes(location.id)) errors.push(`Location '${location.name}' is outside your access`);
    else {
      plan.locationId = location.id;
      if (employee && employee.locationId && employee.locationId !== location.id) {
        const msg = `Location '${location.name}' differs from the employee's location in the employee master`;
        if (s.requireLocationMatch) errors.push(msg);
        else warnings.push(msg);
      }
    }
  } else if (employee) {
    plan.locationId = employee.locationId;
  }

  // Period
  if (!input.month && !input.year && ctx.defaultPeriod) {
    plan.periodYear = ctx.defaultPeriod.year;
    plan.periodMonth = ctx.defaultPeriod.month;
  } else {
    catchError(errors, () => {
      const p = parsePeriod(input.month, input.year ?? (ctx.defaultPeriod && input.month && /^\d{1,2}$|^[A-Za-z.]+$/.test(input.month) ? String(ctx.defaultPeriod.year) : undefined));
      if (p.year < 2000 || p.year > 2100) throw new Error(`Year ${p.year} is outside the accepted range (2000–2100)`);
      plan.periodYear = p.year;
      plan.periodMonth = p.month;
    });
  }
  if (plan.periodYear && plan.periodMonth && !s.allowFuturePeriods) {
    const current = Number(ctx.today.slice(0, 4)) * 12 + Number(ctx.today.slice(5, 7));
    if (plan.periodYear * 12 + plan.periodMonth > current) errors.push(`Month ${plan.periodMonth}/${plan.periodYear} is in the future`);
  }

  // Amounts
  catchError(errors, () => {
    const amount = parseAmount(input.lunchAmount, "Lunch amount");
    if (amount === null) throw new Error("Lunch amount is missing");
    if (amount > s.maxLunchAmount * 100) throw new Error(`Lunch amount is more than the allowed maximum of ₹${s.maxLunchAmount.toLocaleString("en-IN")}`);
    plan.lunchAmount = amount;
  });
  catchError(errors, () => {
    const paid = parseAmount(input.amountPaid, "Amount paid");
    if (paid === null && s.requireAmountPaid) throw new Error("Amount paid is missing");
    if (paid !== null && plan.lunchAmount !== null && paid > plan.lunchAmount) throw new Error("Amount paid cannot be more than the lunch amount");
    plan.amountPaid = paid;
  });
  catchError(errors, () => {
    const days = parseWholeNumber(input.eligibleDays, "Eligible days");
    if (days === null && s.requireEligibleDays) throw new Error("Eligible days is missing");
    if (days !== null) {
      const limit = plan.periodYear && plan.periodMonth ? Math.min(s.maxEligibleDays, daysInMonth(plan.periodYear, plan.periodMonth)) : s.maxEligibleDays;
      if (days > limit) throw new Error(`Eligible days (${days}) cannot be more than ${limit}`);
    }
    plan.eligibleDays = days;
  });

  // Date and remarks
  catchError(errors, () => {
    const d = input.recordDate ? parseDateCell(input.recordDate, "Record date") : null;
    if (d && d > ctx.today) throw new Error(`Record date ${d} is in the future`);
    plan.recordDate = d;
  });
  if (input.remarks) {
    if (input.remarks.length > 500) errors.push("Remarks are longer than 500 characters");
    else plan.remarks = input.remarks;
  }

  // Custom fields
  const extra: Record<string, string | number> = {};
  for (const field of s.customFields) {
    const text = input[`custom:${field.key}`]?.trim() ?? "";
    if (!text) {
      if (field.required) errors.push(`${field.label} is missing`);
      continue;
    }
    if (field.type === "number") {
      const n = Number(text.replace(/,/g, ""));
      if (!Number.isFinite(n)) errors.push(`${field.label}: '${text}' is not a number`);
      else extra[field.key] = n;
    } else if (text.length > 200) errors.push(`${field.label} is longer than 200 characters`);
    else extra[field.key] = text;
  }
  plan.extraData = Object.keys(extra).length ? extra : null;

  if (errors.length) return plan;

  // Existing record for the same employee and month.
  const existing = ctx.existing.get(existingKey(plan.employeeId!, plan.periodYear!, plan.periodMonth!));
  if (existing) {
    plan.existingRecordId = existing.id;
    plan.status = "EXISTING";
    // Blank optional cells keep the stored value, so only supplied values are compared.
    const merged = mergeIntoExisting(plan, existing);
    plan.unchanged =
      merged.lunchAmount === existing.lunchAmount &&
      merged.amountPaid === existing.amountPaid &&
      merged.eligibleDays === existing.eligibleDays &&
      sameText(merged.remarks, existing.remarks) &&
      merged.locationId === existing.locationId &&
      merged.recordDate === existing.recordDate &&
      JSON.stringify(merged.extraData ?? {}) === JSON.stringify(existing.extraData ?? {});
    plan.recordStatus = merged.status;
    if (existing.status === "ON_HOLD") warnings.push("The existing record is on hold; an update keeps it on hold");
  } else {
    plan.status = "VALID";
    plan.recordStatus = deriveStatus(plan.lunchAmount!, plan.amountPaid);
  }
  return plan;
}

export type MergedValues = {
  locationId: number | null;
  lunchAmount: number;
  eligibleDays: number | null;
  amountPaid: number | null;
  remarks: string | null;
  recordDate: string;
  extraData: Record<string, string | number> | null;
  status: RecordStatus;
};

/** Values an existing record would hold after an import update (blank cells keep stored values). */
export function mergeIntoExisting(plan: RowPlan, existing: ExistingRecord): MergedValues {
  const lunchAmount = plan.lunchAmount ?? existing.lunchAmount;
  const amountPaid = plan.amountPaid ?? existing.amountPaid;
  const extra = { ...(existing.extraData ?? {}), ...(plan.extraData ?? {}) };
  return {
    locationId: plan.locationId ?? existing.locationId,
    lunchAmount,
    eligibleDays: plan.eligibleDays ?? existing.eligibleDays,
    amountPaid,
    remarks: plan.remarks ?? existing.remarks,
    recordDate: plan.recordDate ?? existing.recordDate,
    extraData: Object.keys(extra).length ? extra : null,
    status: existing.status === "ON_HOLD" ? "ON_HOLD" : deriveStatus(lunchAmount, amountPaid),
  };
}

/**
 * Validates every row and flags repeated employee + month combinations in the
 * file. The first valid occurrence is kept; later ones become DUPLICATE.
 */
export function validateRows(rows: { rowNumber: number; input: RowInput }[], ctx: ValidationContext): RowPlan[] {
  const firstSeen = new Map<string, number>();
  return rows.map(({ rowNumber, input }) => {
    const plan = validateRow(rowNumber, input, ctx);
    if (plan.status === "INVALID") return plan;
    const key = existingKey(plan.employeeId!, plan.periodYear!, plan.periodMonth!);
    const first = firstSeen.get(key);
    if (first !== undefined) {
      plan.status = "DUPLICATE";
      plan.errors.push(`Duplicate of row ${first}: same employee and month appear more than once in the file`);
    } else firstSeen.set(key, rowNumber);
    return plan;
  });
}

export type ImportCounts = {
  total: number;
  valid: number;
  invalid: number;
  duplicate: number;
  newRecords: number;
  existing: number;
  toUpdate: number;
  unchanged: number;
  totalAmount: number;
};

export function countPlans(plans: Pick<RowPlan, "status" | "unchanged" | "lunchAmount">[]): ImportCounts {
  const by = (s: RowStatus) => plans.filter((p) => p.status === s);
  const existing = by("EXISTING");
  return {
    total: plans.length,
    // Rows that pass validation, including those matching an existing record.
    valid: by("VALID").length + existing.length,
    invalid: by("INVALID").length,
    // Repeated rows in the file plus rows matching a record already saved.
    duplicate: by("DUPLICATE").length + existing.length,
    newRecords: by("VALID").length,
    existing: existing.length,
    toUpdate: existing.filter((p) => !p.unchanged).length,
    unchanged: existing.filter((p) => p.unchanged).length,
    totalAmount: plans.filter((p) => p.status === "VALID" || p.status === "EXISTING").reduce((sum, p) => sum + (p.lunchAmount ?? 0), 0),
  };
}

/** Text placed in each field when a row is shown for correction. */
export function inputFields(customFields: CustomField[]): { key: MapKey; label: string }[] {
  return [
    ...IMPORT_FIELDS.map((f) => ({ key: f as MapKey, label: IMPORT_FIELD_LABELS[f] })),
    ...customFields.map((c) => ({ key: `custom:${c.key}` as MapKey, label: c.label })),
  ];
}
