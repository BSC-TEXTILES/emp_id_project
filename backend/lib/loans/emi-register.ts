import type ExcelJS from "exceljs";

/**
 * Monthly EMI register — the BSC loan sheet layout:
 *
 *   MONTH | EMP NO | NAME | LOAN AMT | EMI AMT | NOV … OCT | DEDUCTION | BALANCE | REMARKS
 *
 * One sheet covers one recovery cycle, November of `startYear` to October of
 * `startYear + 1`. The cycle is carried in the sheet name ("EMI Nov-25 to Oct-26")
 * so an exported/filled sheet can be imported back without asking for it again.
 * All amounts handled here are integer paise unless stated otherwise.
 */

export const REGISTER_MONTHS = ["NOV", "DEC", "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT"] as const;
export const REGISTER_HEADERS = [
  "MONTH",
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
  deduction: 6 + REGISTER_MONTHS.length, // 18
  balance: 7 + REGISTER_MONTHS.length, // 19
  remarks: 8 + REGISTER_MONTHS.length, // 20
} as const;
export const REGISTER_COLUMNS = COL;

const MONTH_ABBR = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const pad2 = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM" for a calendar month. */
export function monthKey(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

/** The cycle (Nov→Oct) that contains the given calendar month; returns the November year. */
export function cycleStartYear(year: number, month: number): number {
  return month >= 11 ? year : year - 1;
}

/** Current cycle in India time. */
export function currentCycleStartYear(now = new Date()): number {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  return cycleStartYear(y, m);
}

/** Calendar months of a cycle, in column order (NOV of startYear … OCT of startYear+1). */
export function cycleMonths(startYear: number): { label: string; year: number; month: number; key: string }[] {
  return REGISTER_MONTHS.map((label, i) => {
    const month = ((10 + i) % 12) + 1;
    const year = i < 2 ? startYear : startYear + 1;
    return { label, year, month, key: monthKey(year, month) };
  });
}

export function registerSheetName(startYear: number): string {
  const yy = (y: number) => pad2(y % 100);
  return `EMI Nov-${yy(startYear)} to Oct-${yy(startYear + 1)}`;
}

/** Reads the cycle back from a sheet name produced by `registerSheetName`. */
export function parseRegisterSheetName(name: string): number | null {
  const match = /nov[\s-]*(\d{4}|\d{2})\s*(?:to|-|–)\s*oct[\s-]*(\d{4}|\d{2})/i.exec(name);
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

/** Parses an amount cell into paise. Blank, "-" and 0 return 0. */
export function parseRegisterAmount(value: ExcelJS.CellValue, column: string): number {
  const v = plain(value);
  if (v === null || v === undefined) return 0;
  let n: number;
  if (typeof v === "number") n = v;
  else {
    const s = String(v).replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
    if (s === "" || s === "-") return 0;
    if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`${column}: '${String(v).trim()}' is not an amount`);
    n = Number(s);
  }
  if (!Number.isFinite(n) || n < 0) throw new Error(`${column}: amount cannot be negative`);
  const paise = Math.round(n * 100);
  if (!Number.isSafeInteger(paise) || paise > 100_000_000_000) throw new Error(`${column}: amount is too large`);
  return paise;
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
    .map(({ l, byMonth, prior }) => ({
      month: l.disbursementDate!.toISOString().slice(0, 7),
      empNo: l.employee.employeeCode,
      name: l.employee.fullName,
      loanAmt: Number(l.principal) / 100,
      emiAmt: Number(l.monthlyInstallment) / 100,
      deductions: months.map((m) => (byMonth.has(m.key) ? byMonth.get(m.key)! / 100 : null)),
      priorRecovered: prior / 100,
      remarks: l.remarks ?? "",
    }));
}

// ---------------------------------------------------------------------------
// Sheet builder
// ---------------------------------------------------------------------------

export type RegisterRow = {
  month: string; // YYYY-MM
  empNo: string;
  name: string;
  loanAmt: number; // rupees
  emiAmt: number; // rupees
  deductions: (number | null)[]; // rupees, 12 entries in column order
  priorRecovered?: number; // rupees recovered before this cycle
  remarks?: string;
};

const FILL = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const HEADER_GREY = FILL("FFD9D9D9");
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
const AMOUNT_FMT = "#,##0.00;-#,##0.00;\"\"";

function monthDate(key: string): Date {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1));
}

/** Adds the EMI register sheet in the BSC layout. With no rows it adds `blankRows` empty yellow rows. */
export function addRegisterSheet(
  workbook: ExcelJS.Workbook,
  startYear: number,
  rows: RegisterRow[],
  blankRows = 0,
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(registerSheetName(startYear), {
    views: [{ state: "frozen", xSplit: 3, ySplit: 1 }],
  });
  const widths = [10, 12, 28, 12, 11, ...REGISTER_MONTHS.map(() => 9), 13, 13, 24];
  sheet.columns = REGISTER_HEADERS.map((header, i) => ({ header, key: header, width: widths[i] }));

  const head = sheet.getRow(1);
  head.height = 30;
  head.eachCell((cell, col) => {
    cell.font = { bold: true, color: { argb: col === COL.balance ? "FFFFFFFF" : "FF000000" } };
    cell.alignment = { vertical: "middle", horizontal: col === COL.name ? "left" : "center", wrapText: true };
    cell.border = THIN;
    cell.fill = col === COL.deduction ? BLUE : col === COL.balance ? RED : col === COL.remarks ? ORANGE : HEADER_GREY;
  });

  const L = (col: number) => sheet.getColumn(col).letter;
  const firstMonthL = L(COL.firstMonth);
  const lastMonthL = L(COL.deduction - 1);

  const writeRow = (r: number, data: RegisterRow | null) => {
    const row = sheet.getRow(r);
    if (data) {
      row.getCell(COL.month).value = monthDate(data.month);
      row.getCell(COL.empNo).value = data.empNo;
      row.getCell(COL.name).value = data.name;
      row.getCell(COL.loanAmt).value = data.loanAmt;
      row.getCell(COL.emiAmt).value = data.emiAmt;
      data.deductions.forEach((amount, i) => {
        if (amount) row.getCell(COL.firstMonth + i).value = amount;
      });
      if (data.remarks) row.getCell(COL.remarks).value = data.remarks;
    }
    const total = data ? data.deductions.reduce<number>((n, v) => n + (v ?? 0), 0) : 0;
    const prior = data?.priorRecovered ?? 0;
    row.getCell(COL.deduction).value = {
      formula: `SUM(${firstMonthL}${r}:${lastMonthL}${r})`,
      result: total,
    } as ExcelJS.CellFormulaValue;
    row.getCell(COL.balance).value = {
      formula: `IF(${L(COL.loanAmt)}${r}="","",${L(COL.loanAmt)}${r}-${L(COL.deduction)}${r}${prior ? `-${prior}` : ""})`,
      result: data ? data.loanAmt - total - prior : "",
    } as ExcelJS.CellFormulaValue;

    for (let c = 1; c <= REGISTER_HEADERS.length; c++) {
      const cell = row.getCell(c);
      cell.border = THIN;
      if (c === COL.month) {
        cell.fill = RED;
        cell.numFmt = "mmm-yy";
        cell.font = { color: { argb: "FF000000" } };
        cell.alignment = { horizontal: "right" };
      } else if (c === COL.empNo || c === COL.name) {
        cell.fill = YELLOW;
        cell.numFmt = "@";
      } else if (c === COL.remarks) {
        // Remarks stay white, as in the BSC sheet.
      } else {
        cell.fill = YELLOW;
        cell.numFmt = AMOUNT_FMT;
      }
    }
  };

  rows.forEach((data, i) => writeRow(i + 2, data));
  for (let i = 0; i < blankRows; i++) writeRow(rows.length + 2 + i, null);

  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: REGISTER_HEADERS.length } };
  return sheet;
}

/** Locates the header row (first 10 rows) of a register sheet; returns column indexes by header. */
export function findRegisterHeader(sheet: ExcelJS.Worksheet): { row: number; cols: Map<string, number> } | null {
  for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
    const cols = new Map<string, number>();
    sheet.getRow(r).eachCell((cell, c) => {
      const text = registerText(cell.value).toUpperCase().replace(/\s+/g, " ").trim();
      if (text) cols.set(text, c);
    });
    if (cols.has("EMP NO") && cols.has("LOAN AMT")) return { row: r, cols };
  }
  return null;
}
