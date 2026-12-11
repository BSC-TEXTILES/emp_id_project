/**
 * Spreadsheet loading and column mapping for the monthly loan recovery import.
 * Pure parsing: nothing here touches the database.
 *
 * Two layouts are recognised:
 *   MONTHLY_RECOVERY  one row per employee for the selected month (the standard template)
 *   EMI_REGISTER      the BSC 29-column EMI register (MONTHS | EMP NO | NAME | LOAN AMT | EMI AMT | FEB..OCT | ...)
 */
import ExcelJS from "exceljs";
import { isXlsBuffer, readXls } from "./xls-reader";
import { parseRegisterMonth } from "../emi-register";
import { lastDayOfPeriod, periodKey } from "./engine";

export type Cell = string | number | boolean | Date | null;
export type Grid = Cell[][];
export type FileFormat = "XLSX" | "XLS" | "CSV";
export type LoadedSheet = { name: string; rows: Grid };
export type LoadedWorkbook = { format: FileFormat; sheets: LoadedSheet[] };
export type Layout = "MONTHLY_RECOVERY" | "EMI_REGISTER";

export const MAX_FILE_BYTES = 15 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

function unwrapExcelValue(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === "object") {
    const v = value as unknown as Record<string, unknown>;
    if ("result" in v) return unwrapExcelValue(v.result as ExcelJS.CellValue);
    if ("richText" in v && Array.isArray(v.richText)) return (v.richText as { text: string }[]).map((p) => p.text).join("");
    if ("text" in v) return String(v.text ?? "");
    if ("error" in v) return null;
    return null;
  }
  return value as Cell;
}

function parseCsvGrid(text: string): Grid {
  const clean = text.startsWith("﻿") ? text.slice(1) : text;
  const rows: Grid = [];
  let row: Cell[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => (typeof c === "string" && c.trim() === "" ? null : c)));
}

/** Loads .xlsx, .xls or .csv bytes into plain grids. The format is decided by content, not by the file name. */
export async function loadWorkbook(buffer: Buffer, fileName: string): Promise<LoadedWorkbook> {
  if (buffer.length === 0) throw new Error("The file is empty");
  if (buffer.length > MAX_FILE_BYTES) throw new Error("The file is larger than 15 MB");
  const lower = fileName.toLowerCase();

  if (buffer[0] === 0x50 && buffer[1] === 0x4b) {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as never);
    } catch {
      throw new Error("The .xlsx file could not be read. Open it in Excel, save it again and retry.");
    }
    const sheets = workbook.worksheets
      .filter((ws) => ws.state !== "veryHidden")
      .map((ws) => {
        const rows: Grid = [];
        ws.eachRow({ includeEmpty: true }, (r, rowNumber) => {
          const out: Cell[] = [];
          r.eachCell({ includeEmpty: true }, (c, col) => {
            out[col - 1] = unwrapExcelValue(c.value);
          });
          rows[rowNumber - 1] = Array.from(out, (v) => (v === undefined ? null : v));
        });
        return { name: ws.name, rows: Array.from(rows, (r) => r ?? []) };
      });
    return { format: "XLSX", sheets };
  }

  if (isXlsBuffer(buffer)) {
    return { format: "XLS", sheets: readXls(buffer) };
  }

  if (lower.endsWith(".csv")) {
    const text = buffer.toString("utf8");
    if (text.includes("\u0000")) throw new Error("The CSV file is not plain text");
    return { format: "CSV", sheets: [{ name: "CSV", rows: parseCsvGrid(text) }] };
  }

  throw new Error("Unsupported file. Upload an Excel workbook (.xlsx or .xls) or a .csv file.");
}

// ---------------------------------------------------------------------------
// Cell helpers
// ---------------------------------------------------------------------------

export function cellText(value: Cell): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : "";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(value);
  return String(value).trim();
}

export function normaliseHeader(value: Cell): string {
  return cellText(value)
    .toUpperCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/₹|\bRS\.?\b|\bINR\b/g, " ")
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const NIL_TOKENS = new Set(["", "-", "--", "NIL", "NONE"]);

/** Parses an amount cell into paise. Blank → null. Text tokens such as NIL or "-" → 0. */
export function parseAmountCell(value: Cell, label: string): number | null {
  if (value === null || value === undefined) return null;
  let n: number;
  if (typeof value === "number") n = value;
  else if (typeof value === "boolean" || value instanceof Date) throw new Error(`${label}: '${cellText(value)}' is not an amount`);
  else {
    const text = value.trim().toUpperCase();
    if (text === "") return null;
    if (NIL_TOKENS.has(text)) return 0;
    const s = text.replace(/[₹,\s]/g, "").replace(/^(RS|INR)\.?/, "");
    if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`${label}: '${value.trim()}' is not an amount`);
    n = Number(s);
  }
  if (!Number.isFinite(n)) throw new Error(`${label}: invalid amount`);
  if (n < 0) throw new Error(`${label}: amount cannot be negative`);
  const paise = Math.round(n * 100);
  if (Math.abs(n * 100 - paise) > 1e-6) throw new Error(`${label}: use at most two decimal places`);
  if (!Number.isSafeInteger(paise) || paise > 100_000_000_000) throw new Error(`${label}: amount is too large`);
  return paise;
}

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12,
};

function validDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** Parses a date cell (Excel date, serial number, YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, DD-MMM-YYYY). Blank → null. */
export function parseDateCell(value: Cell, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new Error(`${label}: invalid date`);
    // Excel dates are stored as UTC midnight; round to the nearest day to absorb time-zone drift.
    return new Date(Math.round(value.getTime() / 86_400_000) * 86_400_000).toISOString().slice(0, 10);
  }
  if (typeof value === "number") {
    if (value > 20000 && value < 80000) {
      return new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000).toISOString().slice(0, 10);
    }
    throw new Error(`${label}: '${value}' is not a date`);
  }
  const s = String(value).trim();
  if (!s) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) {
    const d = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
    if (d) return d;
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = validDate(y, Number(m[2]), Number(m[1]));
    if (d) return d;
  }
  m = /^(\d{1,2})[-/.\s]([A-Za-z]{3,9})[-/.\s,]*(\d{4}|\d{2})$/.exec(s);
  if (m) {
    const month = MONTHS[m[2].slice(0, 3).toUpperCase()];
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = month ? validDate(y, month, Number(m[1])) : null;
    if (d) return d;
  }
  throw new Error(`${label}: '${s}' is not a valid date (use DD-MM-YYYY)`);
}

/** Parses a month cell into { year, month }. Blank → null. */
export function parsePeriodCell(value: Cell, label: string): { year: number; month: number } | null {
  if (value === null || value === undefined || cellText(value) === "") return null;
  try {
    const key = parseRegisterMonth(value as ExcelJS.CellValue);
    const [year, month] = key.split("-").map(Number);
    return { year, month };
  } catch (error) {
    throw new Error(`${label}: ${(error as Error).message}`);
  }
}

export function normaliseEmployeeCode(value: Cell): string {
  return cellText(value).toUpperCase().replace(/\s+/g, " ").trim();
}

/** Separator-insensitive comparison key: "BSC blg 0001" and "BSC-BLG-0001" both become BSCBLG0001. */
export function compactEmployeeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// ---------------------------------------------------------------------------
// Column mapping
// ---------------------------------------------------------------------------

export const FIELDS = [
  "employeeCode",
  "employeeName",
  "mobile",
  "loanReference",
  "period",
  "loanAmount",
  "emi",
  "principalRecovered",
  "interestRecovered",
  "totalRecovered",
  "recoveryDate",
  "disbursementDate",
  "tenure",
  "balance",
  "remarks",
] as const;
export type Field = (typeof FIELDS)[number];
export type ColumnMapping = Partial<Record<Field, number>>;

export const FIELD_LABELS: Record<Field, string> = {
  employeeCode: "Employee ID",
  employeeName: "Employee name",
  mobile: "Mobile number",
  loanReference: "Loan reference",
  period: "Recovery month",
  loanAmount: "Loan amount",
  emi: "Monthly EMI",
  principalRecovered: "Principal recovered",
  interestRecovered: "Interest recovered",
  totalRecovered: "Total recovered",
  recoveryDate: "Recovery date",
  disbursementDate: "Disbursement date",
  tenure: "Tenure (months)",
  balance: "Balance",
  remarks: "Remarks",
};

/**
 * Header aliases. A bare "PRINCIPAL" is deliberately not mapped: it could mean the
 * loan amount or the principal recovered, so the user must choose it explicitly.
 */
const ALIASES: Record<Field, string[]> = {
  employeeCode: ["EMP ID", "EMP NO", "EMPLOYEE ID", "EMPLOYEE NO", "EMPLOYEE NUMBER", "EMP CODE", "EMPLOYEE CODE", "STAFF ID", "STAFF NO"],
  employeeName: ["NAME", "EMPLOYEE NAME", "EMP NAME", "FULL NAME"],
  mobile: ["MOBILE", "MOBILE NO", "MOBILE NUMBER", "PHONE", "PHONE NO", "CONTACT NO", "CONTACT NUMBER"],
  loanReference: ["LOAN REF", "LOAN REFERENCE", "LOAN ID", "LOAN NO", "LOAN NUMBER"],
  period: ["MONTH", "RECOVERY MONTH", "PERIOD", "SALARY MONTH", "DEDUCTION MONTH", "MONTHS"],
  loanAmount: ["LOAN AMOUNT", "LOAN AMT", "SANCTIONED AMOUNT", "LOAN PRINCIPAL", "TOTAL LOAN", "TOTAL LOAN AMOUNT"],
  emi: ["EMI", "EMI AMT", "EMI AMOUNT", "MONTHLY EMI", "INSTALLMENT", "INSTALMENT", "INSTALLMENT AMOUNT"],
  principalRecovered: ["PRINCIPAL RECOVERED", "PRINCIPAL PAID", "PRINCIPAL DEDUCTED", "PRINCIPAL DEDUCTION", "PRINCIPAL RECOVERY"],
  interestRecovered: ["INTEREST RECOVERED", "INTEREST PAID", "INTEREST DEDUCTED", "INTEREST", "INTEREST RECOVERY"],
  totalRecovered: [
    "TOTAL RECOVERED", "RECOVERY AMOUNT", "RECOVERED AMOUNT", "AMOUNT RECOVERED", "DEDUCTION", "EMI DEDUCTED",
    "DEDUCTED AMOUNT", "AMOUNT DEDUCTED", "RECOVERY", "AMOUNT PAID", "PAID AMOUNT", "TOTAL DEDUCTION", "TOTAL PAID",
  ],
  recoveryDate: ["RECOVERY DATE", "PAYMENT DATE", "DEDUCTION DATE", "PAID DATE", "PAID ON", "DATE"],
  disbursementDate: ["DISBURSEMENT DATE", "LOAN DATE", "SANCTION DATE", "DISBURSED ON", "LOAN START DATE"],
  tenure: ["TENURE", "TENURE MONTHS", "NO OF INSTALLMENTS", "NUMBER OF INSTALLMENTS", "TOTAL INSTALLMENTS"],
  balance: ["BALANCE", "OUTSTANDING", "BALANCE AMOUNT", "OUTSTANDING BALANCE", "REMAINING BALANCE", "LOAN BALANCE"],
  remarks: ["REMARKS", "REMARK", "NOTES", "NOTE", "COMMENTS"],
};

const MONTH_HEADER = /^(JAN|JANUARY|FEB|FEBRUARY|MAR|MARCH|APR|APRIL|MAY|JUN|JUNE|JUL|JULY|AUG|AUGUST|SEP|SEPT|SEPTEMBER|OCT|OCTOBER|NOV|NOVEMBER|DEC|DECEMBER)( \d{2}| \d{4})?$/;

export type HeaderInfo = {
  headerRow: number; // 0-based index into the grid
  headers: string[]; // display text per column
  mapping: ColumnMapping;
  monthColumns: number[]; // EMI register month columns
  layout: Layout;
};

export function autoMapHeaders(headers: Cell[]): { mapping: ColumnMapping; monthColumns: number[] } {
  const normalised = headers.map(normaliseHeader);
  const mapping: ColumnMapping = {};
  const used = new Set<number>();
  for (const field of FIELDS) {
    for (const alias of ALIASES[field]) {
      const index = normalised.findIndex((h, i) => h === alias && !used.has(i));
      if (index >= 0) {
        mapping[field] = index;
        used.add(index);
        break;
      }
    }
  }
  const monthColumns = normalised
    .map((h, i) => (MONTH_HEADER.test(h) || headers[i] instanceof Date ? i : -1))
    .filter((i) => i >= 0 && !used.has(i));
  return { mapping, monthColumns };
}

/** Finds the header row in the first 20 rows and decides the layout. */
export function detectHeader(rows: Grid): HeaderInfo | null {
  for (let r = 0; r < Math.min(20, rows.length); r++) {
    const row = rows[r] ?? [];
    const { mapping, monthColumns } = autoMapHeaders(row);
    if (mapping.employeeCode === undefined) continue;
    const headers = row.map((c, i) => cellText(c) || `Column ${i + 1}`);
    if (monthColumns.length >= 3 && mapping.loanAmount !== undefined) {
      return { headerRow: r, headers, mapping, monthColumns, layout: "EMI_REGISTER" };
    }
    const hasAmount =
      mapping.totalRecovered !== undefined || mapping.principalRecovered !== undefined || mapping.interestRecovered !== undefined;
    if (hasAmount) return { headerRow: r, headers, mapping, monthColumns: [], layout: "MONTHLY_RECOVERY" };
  }
  return null;
}

/** Applies a user mapping given as { field: headerText } over the detected header row. */
export function applyManualMapping(headers: string[], manual: Partial<Record<Field, string>>): ColumnMapping {
  const mapping: ColumnMapping = {};
  const upper = headers.map((h) => h.trim().toUpperCase());
  for (const [field, header] of Object.entries(manual) as [Field, string][]) {
    if (!FIELDS.includes(field) || !header) continue;
    const index = upper.indexOf(header.trim().toUpperCase());
    if (index < 0) throw new Error(`Column '${header}' was not found in the header row`);
    mapping[field] = index;
  }
  return mapping;
}

export function mappingProblems(layout: Layout, mapping: ColumnMapping, monthColumns: number[]): string[] {
  const problems: string[] = [];
  if (mapping.employeeCode === undefined) problems.push("Map the Employee ID column");
  if (layout === "MONTHLY_RECOVERY") {
    if (mapping.totalRecovered === undefined && mapping.principalRecovered === undefined && mapping.interestRecovered === undefined) {
      problems.push("Map at least one recovery amount column (Total recovered, or Principal recovered / Interest recovered)");
    }
  } else {
    if (mapping.loanAmount === undefined) problems.push("Map the LOAN AMT column");
    if (mapping.emi === undefined) problems.push("Map the EMI AMT column");
    if (monthColumns.length === 0) problems.push("No month columns (FEB, MAR, …) were found");
  }
  const seen = new Map<number, Field>();
  for (const [field, col] of Object.entries(mapping) as [Field, number][]) {
    const other = seen.get(col);
    if (other) problems.push(`${FIELD_LABELS[field]} and ${FIELD_LABELS[other]} point to the same column`);
    seen.set(col, field);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Row parsing
// ---------------------------------------------------------------------------

export type ParsedRow = {
  rowNumber: number;
  sheetRow: number; // 1-based row in the sheet
  employeeCode: string;
  employeeName: string | null;
  mobile: string | null;
  loanReference: string | null;
  period: { year: number; month: number };
  loanMonth: string | null; // YYYY-MM disbursement month (register sections, or disbursement date)
  loanAmount: number | null;
  emi: number | null;
  principal: number | null;
  interest: number | null;
  total: number | null;
  allocation: "EXPLICIT" | "SCHEDULE";
  recoveryDate: string | null;
  disbursementDate: string | null;
  tenure: number | null;
  sheetBalance: number | null;
  remarks: string | null;
  raw: Record<string, string>;
  errors: string[];
  warnings: string[];
  /** True when the row is the last one produced for its sheet row (used for balance checks). */
  lastOfSheetRow: boolean;
  /** EMI register row of a loan with no deduction yet: register the loan, record nothing. */
  createOnly: boolean;
};

export type ParseResult = {
  layout: Layout;
  sheetName: string;
  headers: string[];
  mapping: ColumnMapping;
  rows: ParsedRow[];
  notices: string[];
  skippedRows: number;
};

function isSummaryRow(code: string, name: string): boolean {
  const pattern = /^(GRAND\s+)?TOTAL\b|^SUB\s*TOTAL\b|^SUMMARY\b/i;
  return pattern.test(code) || pattern.test(name);
}

function rawRecord(headers: string[], row: Cell[]): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((h, i) => {
    const text = cellText(row[i] ?? null);
    if (text) out[h.slice(0, 60)] = text.slice(0, 200);
  });
  return out;
}

const REGISTER_TEXT_TOKENS = new Set(["CLEAR", "NOT CLEAR", "CLEAR LOAN", "SHORT PERIOD", "SHORTPERIOD", "NA", "N/A", "PENDING", "UNREPORTED"]);

/**
 * Turns a sheet into recovery rows for `period`. Monthly layout: one row per sheet row.
 * EMI register: one row per month column that holds a value, for months up to `period`.
 */
export function parseSheet(
  sheet: LoadedSheet,
  period: { year: number; month: number },
  options: { manualMapping?: Partial<Record<Field, string>>; maxRows?: number; today: string },
): ParseResult {
  const header = detectHeader(sheet.rows);
  if (!header) {
    throw new Error(
      "No header row was found. The first rows must contain an Employee ID column (EMP ID / EMP NO / Employee Code) and a recovery amount column.",
    );
  }
  let mapping = header.mapping;
  if (options.manualMapping && Object.keys(options.manualMapping).length) {
    mapping = { ...mapping, ...applyManualMapping(header.headers, options.manualMapping) };
  }
  const problems = mappingProblems(header.layout, mapping, header.monthColumns);
  if (problems.length) throw new Error(problems.join("; "));

  const notices: string[] = [];
  const targetKey = periodKey(period.year, period.month);
  const rows: ParsedRow[] = [];
  let skippedRows = 0;
  const maxRows = options.maxRows ?? 5000;
  const get = (row: Cell[], field: Field): Cell => (mapping[field] === undefined ? null : (row[mapping[field]!] ?? null));

  if (header.layout === "MONTHLY_RECOVERY") {
    if (mapping.principalRecovered === undefined && mapping.interestRecovered === undefined) {
      notices.push(
        "The sheet has only a total recovery column. Each amount is split by the loan schedule (interest first, then principal). For interest-free loans the whole amount is principal.",
      );
    } else if (mapping.totalRecovered !== undefined) {
      notices.push("Principal + interest is checked against the total recovered on every row.");
    }
  } else {
    notices.push(
      "EMI register layout detected: every month column up to the selected month is checked. Months already recorded are skipped automatically.",
    );
  }

  // Register month columns → calendar months (FEB..DEC, JAN..OCT spanning two years).
  const monthKeys = new Map<number, string>();
  if (header.layout === "EMI_REGISTER") {
    let firstSection: string | null = null;
    for (let r = header.headerRow + 1; r < sheet.rows.length && !firstSection; r++) {
      const p = (() => {
        try {
          return parsePeriodCell(get(sheet.rows[r] ?? [], "period"), "MONTH");
        } catch {
          return null;
        }
      })();
      if (p) firstSection = periodKey(p.year, p.month);
    }
    let year: number | null = null;
    let prev = 0;
    const headerCells = sheet.rows[header.headerRow] ?? [];
    for (const col of header.monthColumns) {
      const cell = headerCells[col];
      const text = normaliseHeader(cell);
      let key: string | null = null;
      const explicit = /^([A-Z]+) (\d{2}|\d{4})$/.exec(text);
      if (cell instanceof Date) key = parseDateCell(cell, "header")!.slice(0, 7);
      else if (explicit && MONTHS[explicit[1].slice(0, 3)]) {
        const y = explicit[2].length === 2 ? 2000 + Number(explicit[2]) : Number(explicit[2]);
        key = periodKey(y, MONTHS[explicit[1].slice(0, 3)]);
      } else {
        const m = MONTHS[text.slice(0, 3)];
        if (m) {
          if (year === null) year = firstSection ? Number(firstSection.slice(0, 4)) : period.month >= m ? period.year : period.year - 1;
          else if (m < prev) year += 1;
          key = periodKey(year, m);
        }
      }
      if (key) {
        year = Number(key.slice(0, 4));
        prev = Number(key.slice(5, 7));
        monthKeys.set(col, key);
      }
    }
    const later = [...monthKeys.values()].filter((k) => k > targetKey);
    if (later.length) notices.push(`Month columns after the selected month (${later.length}) are ignored.`);
  }

  let section: string | null = null;
  for (let r = header.headerRow + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r] ?? [];
    const code = normaliseEmployeeCode(get(row, "employeeCode"));
    const name = cellText(get(row, "employeeName"));
    const sectionPeriod = (() => {
      try {
        return parsePeriodCell(get(row, "period"), "MONTH");
      } catch {
        return null;
      }
    })();

    if (header.layout === "EMI_REGISTER" && sectionPeriod && !code && !name && get(row, "loanAmount") === null) {
      section = periodKey(sectionPeriod.year, sectionPeriod.month);
      continue;
    }
    if (row.every((c) => cellText(c) === "")) continue;
    if (isSummaryRow(code, name) || (!code && !name)) {
      skippedRows++;
      continue;
    }

    const raw = rawRecord(header.headers, row);
    const base = {
      sheetRow: r + 1,
      employeeCode: code,
      employeeName: name || null,
      mobile: cellText(get(row, "mobile")).replace(/[^\d+]/g, "") || null,
      loanReference: cellText(get(row, "loanReference")) || null,
      remarks: cellText(get(row, "remarks")).slice(0, 500) || null,
      raw,
    };
    const errors: string[] = [];
    const warnings: string[] = [];
    const attempt = <T>(fn: () => T): T | null => {
      try {
        return fn();
      } catch (error) {
        errors.push((error as Error).message);
        return null;
      }
    };
    if (!code) errors.push("Employee ID is missing");

    const loanAmount = attempt(() => parseAmountCell(get(row, "loanAmount"), "Loan amount"));
    const emi = attempt(() => parseAmountCell(get(row, "emi"), "EMI"));
    const sheetBalanceRaw = attempt(() => {
      const v = get(row, "balance");
      if (v === null || cellText(v) === "") return null;
      if (header.layout === "EMI_REGISTER") {
        // The EMI register stores BALANCE as DEDUCTION − LOAN AMT: negative while unpaid, 0 when clear.
        const n = typeof v === "number" ? v : Number(cellText(v).replace(/[₹,\s]/g, ""));
        if (!Number.isFinite(n)) throw new Error("Balance: not a number");
        return Math.max(0, Math.round(-n * 100));
      }
      return parseAmountCell(v, "Balance");
    });
    const disbursementDate = attempt(() => parseDateCell(get(row, "disbursementDate"), "Disbursement date"));
    const tenureCell = get(row, "tenure");
    let tenure: number | null = null;
    if (tenureCell !== null && cellText(tenureCell) !== "") {
      const t = Number(cellText(tenureCell));
      if (!Number.isInteger(t) || t < 1 || t > 600) errors.push("Tenure must be a whole number of months between 1 and 600");
      else tenure = t;
    }

    if (header.layout === "MONTHLY_RECOVERY") {
      const rowPeriod = attempt(() => parsePeriodCell(get(row, "period"), "Month"));
      if (rowPeriod && periodKey(rowPeriod.year, rowPeriod.month) !== targetKey) {
        errors.push(`Row is for ${periodKey(rowPeriod.year, rowPeriod.month)}, not the selected month ${targetKey}`);
      }
      let principal = attempt(() => parseAmountCell(get(row, "principalRecovered"), "Principal recovered"));
      let interest = attempt(() => parseAmountCell(get(row, "interestRecovered"), "Interest recovered"));
      const total = attempt(() => parseAmountCell(get(row, "totalRecovered"), "Total recovered"));
      // Total plus only one component: the other component is the difference.
      if (total !== null && (principal === null) !== (interest === null)) {
        const known = (principal ?? interest) as number;
        if (known > total) {
          errors.push(`${principal !== null ? "Principal" : "Interest"} recovered (${known / 100}) is more than the total recovered (${total / 100})`);
        } else if (principal === null && mapping.principalRecovered === undefined) {
          principal = total - known;
        } else if (interest === null && mapping.interestRecovered === undefined) {
          interest = total - known;
        }
      }
      const explicit = principal !== null || interest !== null;
      let finalTotal: number | null = total;
      if (explicit) {
        const sum = (principal ?? 0) + (interest ?? 0);
        if (total !== null && total !== sum) {
          errors.push(`Total recovered (${total / 100}) does not equal principal (${(principal ?? 0) / 100}) + interest (${(interest ?? 0) / 100})`);
        }
        finalTotal = sum;
      }
      if (finalTotal === null && errors.length === 0) errors.push("Recovery amount is blank (enter 0 for a missed payment)");
      const recoveryDate = attempt(() => parseDateCell(get(row, "recoveryDate"), "Recovery date"));
      if (recoveryDate && recoveryDate > options.today) errors.push(`Recovery date ${recoveryDate} is in the future`);
      if (recoveryDate && recoveryDate.slice(0, 7) !== targetKey) {
        warnings.push(`Recovery date ${recoveryDate} is outside ${targetKey}`);
      }
      rows.push({
        ...base,
        rowNumber: rows.length + 1,
        period,
        loanMonth: disbursementDate ? disbursementDate.slice(0, 7) : null,
        loanAmount,
        emi,
        principal: explicit ? (principal ?? 0) : null,
        interest: explicit ? (interest ?? 0) : null,
        total: finalTotal,
        allocation: explicit ? "EXPLICIT" : "SCHEDULE",
        recoveryDate,
        disbursementDate,
        tenure,
        sheetBalance: sheetBalanceRaw,
        errors,
        warnings,
        lastOfSheetRow: true, createOnly: false,
      });
    } else {
      const loanMonth = sectionPeriod ? periodKey(sectionPeriod.year, sectionPeriod.month) : section;
      if (!loanMonth) errors.push("Loan month is missing (no MONTHS value or section heading above this row)");
      const produced: ParsedRow[] = [];
      for (const col of header.monthColumns) {
        const key = monthKeys.get(col);
        if (!key || key > targetKey) continue;
        const cell = row[col] ?? null;
        const text = cellText(cell).toUpperCase().replace(/\s+/g, " ");
        if (cell === null || text === "" || REGISTER_TEXT_TOKENS.has(text)) continue;
        const cellErrors: string[] = [];
        let amount: number | null = null;
        try {
          amount = parseAmountCell(cell, `${header.headers[col]}`);
        } catch (error) {
          cellErrors.push((error as Error).message);
        }
        if (amount === null && cellErrors.length === 0) continue;
        if (loanMonth && key < loanMonth && (amount ?? 0) > 0) cellErrors.push(`${key} deduction is before the loan month ${loanMonth}`);
        if (loanMonth && key < loanMonth && amount === 0) continue;
        const [y, m] = key.split("-").map(Number);
        produced.push({
          ...base,
          rowNumber: 0,
          period: { year: y, month: m },
          loanMonth,
          loanAmount,
          emi,
          principal: null,
          interest: null,
          total: amount,
          allocation: "SCHEDULE",
          recoveryDate: null,
          disbursementDate: disbursementDate ?? (loanMonth ? `${loanMonth}-01` : null),
          tenure,
          sheetBalance: null,
          errors: [...errors, ...cellErrors],
          warnings: [...warnings],
          lastOfSheetRow: false, createOnly: false,
        });
      }
      if (produced.length === 0) {
        if (errors.length) {
          produced.push({
            ...base,
            rowNumber: 0,
            period,
            loanMonth,
            loanAmount,
            emi,
            principal: null,
            interest: null,
            total: null,
            allocation: "SCHEDULE",
            recoveryDate: null,
            disbursementDate,
            tenure,
            sheetBalance: null,
            errors,
            warnings,
            lastOfSheetRow: true, createOnly: false,
          });
        } else if (loanMonth && loanMonth <= targetKey && (loanAmount ?? 0) > 0) {
          // A loan with no deduction yet: register it so it is tracked from the start.
          produced.push({
            ...base,
            rowNumber: 0,
            period,
            loanMonth,
            loanAmount,
            emi,
            principal: null,
            interest: null,
            total: null,
            allocation: "SCHEDULE",
            recoveryDate: null,
            disbursementDate: disbursementDate ?? `${loanMonth}-01`,
            tenure,
            sheetBalance: null,
            errors,
            warnings,
            lastOfSheetRow: true,
            createOnly: true,
          });
        } else {
          skippedRows++;
          continue;
        }
      }
      produced[produced.length - 1].lastOfSheetRow = true;
      produced[produced.length - 1].sheetBalance = sheetBalanceRaw;
      for (const p of produced) {
        p.rowNumber = rows.length + 1;
        rows.push(p);
      }
    }
    if (rows.length > maxRows) throw new Error(`The sheet has more than ${maxRows} recovery rows; split it into smaller files`);
  }

  return { layout: header.layout, sheetName: sheet.name, headers: header.headers, mapping, rows, notices, skippedRows };
}

/** Picks the sheet to import: a named one, else the first sheet with a recognisable header. */
export function pickSheet(workbook: LoadedWorkbook, sheetName?: string | null): LoadedSheet {
  if (sheetName) {
    const named = workbook.sheets.find((s) => s.name === sheetName);
    if (!named) throw new Error(`Sheet '${sheetName}' was not found in the workbook`);
    return named;
  }
  const found = workbook.sheets.find((s) => detectHeader(s.rows));
  if (!found) {
    throw new Error(
      "No sheet in the workbook has a recognisable header row (Employee ID plus a recovery amount column, or the EMI register layout).",
    );
  }
  return found;
}

/** Default recovery date for a month: the last day of the month, but never after today. */
export function defaultRecoveryDate(period: { year: number; month: number }, today: string): string {
  const last = lastDayOfPeriod(period.year, period.month);
  return last > today ? today : last;
}
