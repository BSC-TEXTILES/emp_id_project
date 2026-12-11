import type ExcelJS from "exceljs";
import { sanitizeFormulaInjection } from "../security/file-validator";

/**
 * Monthly EMI register — the BSC Textiles permanent 29-column master layout (A..AC):
 *
 *   MONTHS | EMP NO | NAME | LOAN AMT | EMI AMT | FEB..OCT (Yellow) | NOV..OCT (Grey) | DEDUCTION | BALANCE | REMARKS
 *
 * One sheet covers 21 months: February of `startYear` through October of `startYear + 1`.
 * All amounts handled internally are integer paise unless stated otherwise.
 */

export const REGISTER_MONTHS = [
  "FEB",
  "MAR",
  "APRIL",
  "MAY",
  "JUN",
  "JULY",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
] as const;

export const REGISTER_HEADERS = [
  "MONTHS",
  "EMP NO",
  "NAME",
  "LOAN AMT",
  "EMI AMT",
  ...REGISTER_MONTHS,
  "DEDUCTION",
  "BALANCE",
  "REMARKS",
] as const;

const COL = {
  month: 1,
  empNo: 2,
  name: 3,
  loanAmt: 4,
  emiAmt: 5,
  firstMonth: 6,
  yellowEnd: 14, // Col N (OCT)
  greyStart: 15, // Col O (NOV)
  greyEnd: 26,   // Col Z (OCT)
  deduction: 6 + REGISTER_MONTHS.length, // 27 (AA)
  balance: 7 + REGISTER_MONTHS.length,   // 28 (AB)
  remarks: 8 + REGISTER_MONTHS.length,   // 29 (AC)
} as const;
export const REGISTER_COLUMNS = COL;

const MONTH_ABBR = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const pad2 = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM" for a calendar month. */
export function monthKey(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

/** The 21-month master cycle (Feb of startYear -> Oct of startYear+1) that contains the given calendar month. */
export function cycleStartYear(year: number, month: number): number {
  return month >= 2 ? year : year - 1;
}

/** Current cycle in India time. */
export function currentCycleStartYear(now = new Date()): number {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  return cycleStartYear(y, m);
}

/** Calendar months of the 21-month master register, in column order (FEB of startYear … OCT of startYear+1). */
export function cycleMonths(startYear: number): { label: string; year: number; month: number; key: string }[] {
  return REGISTER_MONTHS.map((label, i) => {
    const month = ((1 + i) % 12) + 1; // i=0 -> 2 (FEB), i=10 -> 12 (DEC), i=11 -> 1 (JAN), i=20 -> 10 (OCT)
    const year = i < 11 ? startYear : startYear + 1;
    return { label, year, month, key: monthKey(year, month) };
  });
}

export function registerSheetName(startYear: number): string {
  const yy = (y: number) => pad2(y % 100);
  return `EMI Feb-${yy(startYear)} to Oct-${yy(startYear + 1)}`;
}

/** Reads the cycle back from a sheet name produced by `registerSheetName` (supports Feb-..to Oct-.. and legacy Nov-..to Oct-..). */
export function parseRegisterSheetName(name: string): number | null {
  const match = /(?:feb|nov)[\s-]*(\d{4}|\d{2})\s*(?:to|-|–)\s*oct[\s-]*(\d{4}|\d{2})/i.exec(name);
  if (!match) return null;
  const full = (v: string) => (v.length === 2 ? 2000 + Number(v) : Number(v));
  const start = full(match[1]);
  return full(match[2]) === start + 1 ? start : null;
}

export function lastDayOfMonth(year: number, month: number): string {
  const d = new Date(Date.UTC(year, month, 0));
  return d.toISOString().slice(0, 10);
}

/** Unwraps formula / rich-text / hyperlink cells to their plain value. */
function plain(value: ExcelJS.CellValue): unknown {
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const v = value as unknown as Record<string, unknown>;
    if ("result" in v) return v.result ?? null;
    if ("richText" in v && Array.isArray(v.richText)) return (v.richText as { text: string }[]).map((p) => p.text).join("");
    if ("text" in v) return v.text;
    if ("error" in v) return null;
  }
  return value;
}

export function registerText(value: ExcelJS.CellValue): string {
  const v = plain(value);
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}

/**
 * Parses the MONTH cell into "YYYY-MM". Accepts Excel dates/serials and text such as
 * "Feb-26", "Feb 2026", "February-2026", "2026-02", "02/2026" or "01-02-2026".
 */
export function parseRegisterMonth(value: ExcelJS.CellValue): string {
  const v = plain(value);
  if (v === null || v === undefined || v === "") throw new Error("MONTH is required (for example Feb-26)");
  if (v instanceof Date) {
    if (!Number.isFinite(v.getTime())) throw new Error("MONTH is not a valid date");
    if (v.getUTCHours() === 0 && v.getUTCMinutes() === 0) {
      return monthKey(v.getUTCFullYear(), v.getUTCMonth() + 1);
    }
    if (v.getHours() === 0 && v.getMinutes() === 0) {
      return monthKey(v.getFullYear(), v.getMonth() + 1);
    }
    return monthKey(v.getUTCFullYear(), v.getUTCMonth() + 1);
  }
  if (typeof v === "number") {
    // Excel serial date (days since 1899-12-30).
    if (v > 20000 && v < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000);
      return monthKey(d.getUTCFullYear(), d.getUTCMonth() + 1);
    }
    throw new Error(`MONTH '${v}' is not a month`);
  }
  const s = String(v).trim();
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  let m = /^([A-Za-z]{3,9})[\s\-/.']*(\d{2}|\d{4})$/.exec(s);
  if (m) {
    const idx = MONTH_ABBR.indexOf(m[1].slice(0, 3).toUpperCase());
    if (idx >= 0) return monthKey(year(m[2]), idx + 1);
  }
  m = /^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/.exec(s);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return monthKey(Number(m[1]), Number(m[2]));
  m = /^(?:\d{1,2}[-/.])?(\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return monthKey(year(m[2]), Number(m[1]));
  throw new Error(`MONTH '${s}' is not recognised; use a format like Feb-26`);
}

const MONTH_NAME_MAP: Record<string, number> = {
  JAN: 1, JANUARY: 1,
  FEB: 2, FEBRUARY: 2,
  MAR: 3, MARCH: 3,
  APR: 4, APRIL: 4,
  MAY: 5,
  JUN: 6, JUNE: 6,
  JUL: 7, JULY: 7,
  AUG: 8, AUGUST: 8,
  SEP: 9, SEPT: 9, SEPTEMBER: 9,
  OCT: 10, OCTOBER: 10,
  NOV: 11, NOVEMBER: 11,
  DEC: 12, DECEMBER: 12,
};

const TEXT_STATUS_TOKENS = new Set([
  "CLEAR",
  "NOT CLEAR",
  "CLEAR LOAN",
  "SHORT PERIOD",
  "SHORTPERIOD",
  "NIL",
  "NA",
  "N/A",
  "PENDING",
  "UNREPORTED",
]);

/** Parses a monthly cell value into paise plus optional preserved text status (CLEAR, SHORT PERIOD, etc.). */
export function parseRegisterCell(
  value: ExcelJS.CellValue,
  column: string,
): { amount: number; statusText?: string } {
  const v = plain(value);
  if (v === null || v === undefined) return { amount: 0 };
  if (typeof v === "string") {
    const upper = v.trim().toUpperCase().replace(/\s+/g, " ");
    if (!upper || upper === "-") return { amount: 0 };
    if (TEXT_STATUS_TOKENS.has(upper)) return { amount: 0, statusText: upper };
  }
  return { amount: parseRegisterAmount(value, column) };
}

/** Parses an amount cell into paise. Blank, "-" and 0 return 0. */
export function parseRegisterAmount(value: ExcelJS.CellValue, column: string): number {
  const v = plain(value);
  if (v === null || v === undefined) return 0;
  let n: number;
  if (typeof v === "number") n = v;
  else {
    const s = String(v).replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
    if (s === "" || s === "-") return 0;
    if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`${column}: '${String(v).trim()}' is not an amount`);
    n = Number(s);
  }
  if (!Number.isFinite(n) || n < 0) throw new Error(`${column}: amount cannot be negative`);
  const paise = Math.round(n * 100);
  if (!Number.isSafeInteger(paise) || paise > 100_000_000_000) throw new Error(`${column}: amount is too large`);
  return paise;
}

/** Tries to parse a cell into "YYYY-MM", returning null instead of throwing when empty or non-month. */
export function tryParseRegisterMonth(value: ExcelJS.CellValue): string | null {
  try {
    const text = registerText(value);
    if (!text) return null;
    return parseRegisterMonth(value);
  } catch {
    return null;
  }
}

/**
 * Resolves dynamic monthly columns from a header row, supporting both 12-month
 * NOV..OCT cycles and multi-year sequences (e.g. FEB..DEC..JAN..OCT).
 */
export function resolveDynamicMonthColumns(
  orderedCols: Array<{ col: number; text: string; raw: ExcelJS.CellValue }>,
  baseStartYear: number,
  options?: { monthCol?: number; firstSectionMonth?: string | null },
): Array<{ col: number; key: string; label: string; rawHeader: string }> {
  const result: Array<{ col: number; key: string; label: string; rawHeader: string }> = [];
  let currentYear: number | null = null;
  let prevMonthNum = 0;

  // Determine initial year from first section month if present, else from cycle startYear.
  const firstSectionYear = options?.firstSectionMonth ? Number(options.firstSectionMonth.slice(0, 4)) : null;

  for (const entry of orderedCols) {
    if (options?.monthCol && entry.col === options.monthCol) continue;
    const text = entry.text;

    // 1. Header is a Date or explicit month+year (e.g. "FEB-26", "2026-02", Excel Date)
    if (entry.raw instanceof Date || (typeof entry.raw === "number" && entry.raw > 20000 && entry.raw < 80000)) {
      const key = tryParseRegisterMonth(entry.raw);
      if (key) {
        const [y, m] = key.split("-").map(Number);
        currentYear = y;
        prevMonthNum = m;
        result.push({ col: entry.col, key, label: formatMonthLabel(key), rawHeader: text });
        continue;
      }
    }

    const explicitMatch = /^([A-Za-z]{3,9})[\s\-/.']*(\d{2}|\d{4})$/.exec(text);
    if (explicitMatch && MONTH_NAME_MAP[explicitMatch[1].toUpperCase()] !== undefined) {
      const mNum = MONTH_NAME_MAP[explicitMatch[1].toUpperCase()];
      const yNum = explicitMatch[2].length === 2 ? 2000 + Number(explicitMatch[2]) : Number(explicitMatch[2]);
      const key = monthKey(yNum, mNum);
      currentYear = yNum;
      prevMonthNum = mNum;
      result.push({ col: entry.col, key, label: formatMonthLabel(key), rawHeader: text });
      continue;
    }

    // 2. Plain month name without year (e.g. "FEB", "APRIL", "JULY", "JAN")
    const mNum = MONTH_NAME_MAP[text.toUpperCase()];
    if (mNum !== undefined) {
      if (currentYear === null) {
        currentYear = firstSectionYear ?? baseStartYear;
      } else if (mNum < prevMonthNum) {
        currentYear += 1;
      }
      prevMonthNum = mNum;
      const key = monthKey(currentYear, mNum);
      result.push({ col: entry.col, key, label: formatMonthLabel(key), rawHeader: text });
    }
  }
  return result;
}

/** Number of monthly installments needed to repay `principal` at `emi` per month. */
export function tenureFor(principal: number, emi: number): number {
  if (principal <= 0 || emi <= 0) throw new Error("LOAN AMT and EMI AMT must be greater than zero");
  if (emi > principal) throw new Error("EMI AMT cannot be more than LOAN AMT");
  const tenure = Math.ceil(principal / emi);
  if (tenure > 600) throw new Error("EMI AMT is too small for LOAN AMT (more than 600 months)");
  return tenure;
}

export function formatMonthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTH_ABBR[m - 1][0]}${MONTH_ABBR[m - 1].slice(1).toLowerCase()}-${pad2(y % 100)}`;
}

/** Deterministic repayment reference for one month of the register, e.g. EMI-2025-11. */
export function emiReference(key: string): string {
  return `EMI-${key}`;
}

export type RegisterLoan = {
  status: string;
  principal: bigint | number;
  monthlyInstallment: bigint | number;
  disbursementDate: Date | null;
  remarks: string | null;
  employee: { employeeCode: string; fullName: string };
  repayments: { amount: bigint | number; paymentDate: Date; reversedAt: Date | null }[];
};

/** One register row per disbursed loan that is open or had a deduction in the cycle. */
export function registerRows(loans: RegisterLoan[], startYear: number): RegisterRow[] {
  const months = cycleMonths(startYear);
  const first = months[0].key;
  const last = months[months.length - 1].key;
  const todayMonth = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .slice(0, 7);

  return loans
    .filter((l) => l.disbursementDate && l.disbursementDate.toISOString().slice(0, 7) <= last)
    .map((l) => {
      const live = l.repayments.filter((r) => !r.reversedAt);
      const byMonth = new Map<string, number>();
      let prior = 0;
      for (const r of live) {
        const key = r.paymentDate.toISOString().slice(0, 7);
        if (key < first) prior += Number(r.amount);
        else if (key <= last) byMonth.set(key, (byMonth.get(key) ?? 0) + Number(r.amount));
      }
      return { l, byMonth, prior };
    })
    .filter(({ l, byMonth }) => l.status === "ACTIVE" || byMonth.size > 0)
    .sort(
      (a, b) =>
        a.l.disbursementDate!.getTime() - b.l.disbursementDate!.getTime() ||
        a.l.employee.employeeCode.localeCompare(b.l.employee.employeeCode),
    )
    .map(({ l, byMonth, prior }) => {
      const loanAmt = Number(l.principal) / 100;
      const startMonth = l.disbursementDate!.toISOString().slice(0, 7);
      let cumulative = prior / 100;
      const deductions: RegisterCellValue[] = months.map((m) => {
        if (m.key < startMonth) return null;
        if (cumulative >= loanAmt && loanAmt > 0) return "CLEAR";
        if (byMonth.has(m.key)) {
          const amt = byMonth.get(m.key)! / 100;
          cumulative += amt;
          return amt;
        }
        if (m.key <= todayMonth) return 0;
        return null;
      });
      const totalDeducted = cumulative;
      const defaultRemark = totalDeducted >= loanAmt && loanAmt > 0 ? "CLEAR LOAN" : "NOT CLEAR";
      return {
        month: startMonth,
        empNo: l.employee.employeeCode,
        name: l.employee.fullName,
        loanAmt,
        emiAmt: Number(l.monthlyInstallment) / 100,
        deductions,
        priorRecovered: prior / 100,
        remarks: l.remarks && l.remarks.trim() ? l.remarks.trim() : defaultRemark,
      };
    });
}

// ---------------------------------------------------------------------------
// Sheet builder — exact 29-column BSC Textiles master template (A..AC)
// ---------------------------------------------------------------------------

export type RegisterCellValue = number | "CLEAR" | null;

export type RegisterRow = {
  month: string; // YYYY-MM
  empNo: string;
  name: string;
  loanAmt: number; // rupees
  emiAmt: number; // rupees
  deductions: RegisterCellValue[]; // rupees or "CLEAR", 21 entries (F..Z)
  priorRecovered?: number; // rupees recovered before this cycle
  remarks?: string;
};

const FILL = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const HEADER_LIGHT = FILL("FFF2F2F2");
const HEADER_GREY = FILL("FFA6A6A6");
const YELLOW = FILL("FFFFFF00");
const RED = FILL("FFFF0000");
const BLUE = FILL("FF00B0F0");
const ORANGE = FILL("FFFFC000");
const THIN: Partial<ExcelJS.Borders> = {
  top: { style: "thin" },
  left: { style: "thin" },
  bottom: { style: "thin" },
  right: { style: "thin" },
};
const AMOUNT_FMT = "#,##0;-#,##0;0";
const INT_FMT = "#,##0;-#,##0;\"\"";

function monthDate(key: string): Date {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1));
}

/** Adds the EMI register sheet in the exact 29-column BSC master layout (A..AC). */
export function addRegisterSheet(
  workbook: ExcelJS.Workbook,
  startYear: number,
  rows: RegisterRow[],
  blankRows = 0,
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(registerSheetName(startYear), {
    views: [{ state: "frozen", xSplit: 3, ySplit: 1 }],
  });
  const widths = [11, 11, 24, 12, 10, ...REGISTER_MONTHS.map(() => 9.5), 13, 13, 16];
  sheet.columns = REGISTER_HEADERS.map((header, i) => ({ header, key: header, width: widths[i] }));

  const head = sheet.getRow(1);
  head.height = 28;
  head.eachCell((cell, col) => {
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: col === COL.balance ? "FFFFFFFF" : "FF000000" } };
    cell.alignment = { vertical: "middle", horizontal: col === COL.name ? "left" : "center", wrapText: true };
    cell.border = THIN;
    if (col >= COL.firstMonth && col <= COL.yellowEnd) cell.fill = YELLOW;
    else if (col >= COL.greyStart && col <= COL.greyEnd) cell.fill = HEADER_GREY;
    else if (col === COL.deduction) cell.fill = BLUE;
    else if (col === COL.balance) cell.fill = RED;
    else cell.fill = HEADER_LIGHT;
  });

  const L = (col: number) => sheet.getColumn(col).letter;
  const firstMonthL = L(COL.firstMonth);
  const lastMonthL = L(COL.deduction - 1);

  const writeSectionRow = (r: number, sectionMonth: string) => {
    const row = sheet.getRow(r);
    row.height = 20;
    row.getCell(COL.month).value = monthDate(sectionMonth);
    row.getCell(COL.deduction).value = 0;
    row.getCell(COL.balance).value = 0;
    row.getCell(COL.remarks).value = "CLEAR LOAN";
    for (let c = 1; c <= REGISTER_HEADERS.length; c++) {
      const cell = row.getCell(c);
      cell.border = THIN;
      if (c === COL.month) {
        cell.fill = RED;
        cell.numFmt = "mmm-yy";
        cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FF000000" } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
      } else if (c <= COL.greyEnd) {
        cell.fill = YELLOW;
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF008000" } };
      } else if (c === COL.deduction || c === COL.balance) {
        cell.numFmt = INT_FMT;
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF000000" } };
        cell.alignment = { vertical: "middle", horizontal: "right" };
      } else if (c === COL.remarks) {
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF000000" } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
      }
    }
  };

  const writeDataRow = (r: number, data: RegisterRow | null) => {
    const row = sheet.getRow(r);
    row.height = 20;
    let total = 0;
    if (data) {
      row.getCell(COL.empNo).value = sanitizeFormulaInjection(data.empNo);
      row.getCell(COL.name).value = sanitizeFormulaInjection(data.name);
      row.getCell(COL.loanAmt).value = data.loanAmt;
      row.getCell(COL.emiAmt).value = data.emiAmt;
      data.deductions.forEach((val, i) => {
        const cell = row.getCell(COL.firstMonth + i);
        if (val === "CLEAR") {
          cell.value = "CLEAR";
        } else if (typeof val === "number") {
          cell.value = val;
          total += val;
        }
      });
      if (data.remarks) row.getCell(COL.remarks).value = sanitizeFormulaInjection(data.remarks);
    }
    const prior = data?.priorRecovered ?? 0;
    const balanceVal = data ? total + prior - data.loanAmt : 0;
    row.getCell(COL.deduction).value = {
      formula: `SUM(${firstMonthL}${r}:${lastMonthL}${r})`,
      result: total,
    } as ExcelJS.CellFormulaValue;
    row.getCell(COL.balance).value = {
      formula: `IF(${L(COL.loanAmt)}${r}="","",${L(COL.deduction)}${r}${prior ? `+${prior}` : ""}-${L(COL.loanAmt)}${r})`,
      result: data ? balanceVal : "",
    } as ExcelJS.CellFormulaValue;

    for (let c = 1; c <= REGISTER_HEADERS.length; c++) {
      const cell = row.getCell(c);
      cell.border = THIN;
      if (c === COL.empNo) {
        cell.numFmt = "@";
        cell.font = { name: "Calibri", size: 10, color: { argb: "FF000000" } };
        cell.alignment = { vertical: "middle", horizontal: "center" };
      } else if (c === COL.name) {
        cell.numFmt = "@";
        cell.font = { name: "Calibri", size: 10, color: { argb: "FF000000" } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
      } else if (c === COL.loanAmt) {
        cell.fill = ORANGE;
        cell.numFmt = AMOUNT_FMT;
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF000000" } };
        cell.alignment = { vertical: "middle", horizontal: "right" };
      } else if (c === COL.emiAmt) {
        cell.numFmt = AMOUNT_FMT;
        cell.font = { name: "Calibri", size: 10, color: { argb: "FF000000" } };
        cell.alignment = { vertical: "middle", horizontal: "right" };
      } else if (c >= COL.firstMonth && c <= COL.greyEnd) {
        const val = data?.deductions[c - COL.firstMonth] ?? null;
        if (val === "CLEAR") {
          cell.fill = ORANGE;
          cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF000000" } };
          cell.alignment = { vertical: "middle", horizontal: "center" };
        } else {
          cell.numFmt = INT_FMT;
          cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF008000" } };
          cell.alignment = { vertical: "middle", horizontal: "right" };
        }
      } else if (c === COL.deduction) {
        cell.numFmt = INT_FMT;
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF0070C0" } };
        cell.alignment = { vertical: "middle", horizontal: "right" };
      } else if (c === COL.balance) {
        cell.numFmt = AMOUNT_FMT;
        cell.font = {
          name: "Calibri",
          size: 10,
          bold: true,
          color: { argb: balanceVal < 0 ? "FFFF0000" : "FF000000" },
        };
        cell.alignment = { vertical: "middle", horizontal: "right" };
      } else if (c === COL.remarks) {
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF000000" } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
      }
    }
  };

  let nextRow = 2;
  let activeSection: string | null = null;
  for (const data of rows) {
    if (data.month !== activeSection) {
      activeSection = data.month;
      writeSectionRow(nextRow++, activeSection);
    }
    writeDataRow(nextRow++, data);
  }
  if (rows.length === 0 && blankRows > 0) {
    writeSectionRow(nextRow++, `${startYear}-02`);
    for (let i = 0; i < blankRows; i++) writeDataRow(nextRow++, null);
  }

  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: REGISTER_HEADERS.length } };
  return sheet;
}

export type RegisterHeaderMatch = {
  row: number;
  cols: Map<string, number>;
  orderedCols: Array<{ col: number; text: string; raw: ExcelJS.CellValue }>;
  monthHeaderAlias?: string;
};

const HEADER_ALIASES: Record<string, string[]> = {
  MONTH: ["MONTH", "MONTHS", "LOAN MONTH", "RECOVERY MONTH", "DISBURSEMENT MONTH"],
  "EMP NO": ["EMP NO", "EMP ID", "EMPLOYEE ID", "EMPLOYEE NO", "EMP CODE", "EMPLOYEE CODE"],
  NAME: ["NAME", "EMPLOYEE NAME", "FULL NAME", "EMP NAME"],
  "LOAN AMT": ["LOAN AMT", "LOAN AMOUNT", "PRINCIPAL"],
  "EMI AMT": ["EMI AMT", "EMI AMOUNT", "EMI", "MONTHLY EMI", "INSTALLMENT"],
  DEDUCTION: ["DEDUCTION", "TOTAL DEDUCTION", "DEDUCTIONS"],
  BALANCE: ["BALANCE", "BAL", "OUTSTANDING"],
  REMARKS: ["REMARKS", "REMARK", "NOTES", "STATUS"],
};

/** Locates the header row (first 15 rows) of a register sheet; returns column indexes by canonical header and ordered list. */
export function findRegisterHeader(sheet: ExcelJS.Worksheet): RegisterHeaderMatch | null {
  for (let r = 1; r <= Math.min(15, sheet.rowCount); r++) {
    const cols = new Map<string, number>();
    const orderedCols: Array<{ col: number; text: string; raw: ExcelJS.CellValue }> = [];
    let monthHeaderAlias: string | undefined;

    sheet.getRow(r).eachCell((cell, c) => {
      const text = registerText(cell.value).toUpperCase().replace(/\s+/g, " ").trim();
      if (!text) return;
      orderedCols.push({ col: c, text, raw: cell.value });
      if (!cols.has(text)) cols.set(text, c);
    });

    for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
      if (!cols.has(canonical)) {
        for (const alias of aliases) {
          const found = cols.get(alias);
          if (found !== undefined) {
            cols.set(canonical, found);
            if (canonical === "MONTH" && alias !== "MONTH") monthHeaderAlias = alias;
            break;
          }
        }
      }
    }

    if (cols.has("EMP NO") && cols.has("LOAN AMT")) {
      return { row: r, cols, orderedCols, monthHeaderAlias };
    }
  }
  return null;
}
