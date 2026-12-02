import type ExcelJS from "exceljs";
import { db } from "../db";
import { HttpError } from "../http";
import type { SessionUser } from "../auth";
import { assertEmployeeIdInScope } from "../scope";
import { importDisbursedLoan, recordRepayment } from "./service";
import {
  findRegisterHeader,
  formatMonthLabel,
  lastDayOfMonth,
  parseRegisterAmount,
  parseRegisterCell,
  registerText,
  resolveDynamicMonthColumns,
  tenureFor,
  tryParseRegisterMonth,
  emiReference,
} from "./emi-register";

export type RegisterImportResult = {
  row: number;
  valid: boolean;
  saved: boolean;
  reviewRequired?: boolean;
  isNewLoan?: boolean;
  loanMonth?: string;
  employeeCode?: string;
  employeeName?: string;
  loanReference?: string;
  loanAmount?: number;
  emiAmount?: number;
  totalDeduction?: number;
  balance?: number; // DEDUCTION - LOAN AMT
  loanStatus?: "CLEAR LOAN" | "NOT CLEAR";
  amount?: number;
  remarks?: string;
  message?: string;
  error?: string;
};

export type RegisterImportReport = {
  sheetName: string;
  notices: string[];
  detectedMonths: { key: string; label: string }[];
  skippedSummaryRows: number;
  results: RegisterImportResult[];
};

type Repay = { reference: string; amount: bigint | number; paymentDate: Date; reversedAt: Date | null };

const normName = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
const rupees = (paise: number) => paise / 100;
const inr = (paise: number) => `₹${rupees(paise).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function addMonths(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function isSummaryRow(empNo: string, name: string, loanAmtText: string, dedText: string): boolean {
  const e = empNo.toUpperCase();
  const n = name.toUpperCase();
  if (/^(GRAND\s+)?TOTAL\b|^SUB\s*TOTAL\b|^SUMMARY\b/.test(e)) return true;
  if (/^(GRAND\s+)?TOTAL\b|^SUB\s*TOTAL\b|^SUMMARY\b/.test(n)) return true;
  if (!e && !n && (loanAmtText || dedText)) return true;
  return false;
}

/**
 * Intelligent EMI register importer supporting:
 * - MONTH / MONTHS / LOAN MONTH column aliases
 * - Date-based monthly section-heading rows in column A
 * - Dynamic multi-year monthly sequences (FEB..DEC..JAN..OCT)
 * - Summary/total row exclusion & CLEAR / SHORT PERIOD text statuses
 * - Multiple loans per employee & idempotent re-imports
 * - Accounting convention: BALANCE = DEDUCTION - LOAN AMT
 */
export async function importRegisterSheetDetailed(input: {
  sheet: ExcelJS.Worksheet;
  startYear: number;
  user: SessionUser;
  commit: boolean;
  today: string; // YYYY-MM-DD, India time
}): Promise<RegisterImportReport> {
  const { sheet, startYear, user, commit, today } = input;
  const header = findRegisterHeader(sheet);
  if (!header) {
    throw new HttpError(
      422,
      "Header row with 'EMP NO' (or 'Employee ID') and 'LOAN AMT' was not found in the first 15 rows.",
    );
  }
  const col = (name: string) => header.cols.get(name);
  for (const required of ["MONTH", "EMP NO", "NAME", "LOAN AMT", "EMI AMT"]) {
    if (!col(required)) {
      throw new HttpError(422, `Required column '${required}' is missing (also accepts MONTHS / LOAN MONTH).`);
    }
  }

  const notices: string[] = [];
  if (header.monthHeaderAlias) {
    notices.push(
      `The uploaded workbook contains '${header.monthHeaderAlias}'. The system recognises this as an equivalent month heading.`,
    );
  }

  // First pass: find the earliest section/row month to anchor plain month headers (e.g. "FEB" -> "2026-02")
  let firstSectionMonth: string | null = null;
  for (let r = header.row + 1; r <= sheet.rowCount; r++) {
    const m = tryParseRegisterMonth(sheet.getRow(r).getCell(col("MONTH")!).value);
    if (m) {
      firstSectionMonth = m;
      break;
    }
  }

  const monthCols = resolveDynamicMonthColumns(header.orderedCols, startYear, {
    monthCol: col("MONTH"),
    firstSectionMonth,
  });
  if (monthCols.length === 0) {
    throw new HttpError(422, "No monthly repayment columns (e.g. FEB, MAR, ..., NOV, DEC, JAN) were found.");
  }

  const currentMonth = today.slice(0, 7);
  const results: RegisterImportResult[] = [];
  const seen = new Set<string>();
  let activeSectionMonth: string | null = firstSectionMonth;
  let skippedSummaryRows = 0;

  for (let r = header.row + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cell = (name: string) => (col(name) ? row.getCell(col(name)!).value : null);
    const rawMonth = cell("MONTH");
    const empNo = registerText(cell("EMP NO")).toUpperCase();
    const name = registerText(cell("NAME"));
    const loanAmtText = registerText(cell("LOAN AMT"));
    const dedText = registerText(cell("DEDUCTION"));

    const parsedSectionMonth = tryParseRegisterMonth(rawMonth);

    // 1. Section-heading row: date/month in col A, no employee or loan amount
    if (parsedSectionMonth && !empNo && !name && !loanAmtText) {
      activeSectionMonth = parsedSectionMonth;
      continue;
    }

    // 2. Blank template row
    if (!empNo && !name && !loanAmtText && !dedText) continue;

    // 3. Summary / Total row
    if (isSummaryRow(empNo, name, loanAmtText, dedText)) {
      skippedSummaryRows++;
      continue;
    }

    try {
      const loanMonth = parsedSectionMonth ?? activeSectionMonth;
      if (!loanMonth) {
        throw new Error("Month is missing and no monthly section heading was found above this row");
      }
      if (!empNo || empNo === "WITHOUT EMP" || empNo === "WITHOUT_EMP" || empNo === "NA" || empNo === "-") {
        throw new Error(`Employee ID is missing or marked '${empNo || "blank"}' — requires manual review`);
      }
      if (!name) throw new Error("NAME is required");

      const principal = parseRegisterAmount(cell("LOAN AMT"), "LOAN AMT");
      const emi = parseRegisterAmount(cell("EMI AMT"), "EMI AMT");
      const tenure = tenureFor(principal, emi);
      const rawRemarks = col("REMARKS") ? registerText(cell("REMARKS")).slice(0, 500) : "";

      const statusNotes: string[] = [];
      const deductions: Array<{ col: number; key: string; label: string; amount: number }> = [];
      for (const m of monthCols) {
        const parsed = parseRegisterCell(row.getCell(m.col).value, m.label);
        if (parsed.statusText) statusNotes.push(`${m.label}: ${parsed.statusText}`);
        if (parsed.amount > 0) deductions.push({ ...m, amount: parsed.amount });
      }

      for (const d of deductions) {
        if (d.key < loanMonth) {
          throw new Error(`${d.label} deduction is before the loan month ${formatMonthLabel(loanMonth)}`);
        }
        if (d.key > currentMonth) {
          throw new Error(`${d.label} is a future month; deductions can only be recorded up to ${formatMonthLabel(currentMonth)}`);
        }
      }

      const dupKey = `${empNo}|${loanMonth}|${principal}|${emi}`;
      if (seen.has(dupKey)) {
        throw new Error("The same employee, month, LOAN AMT and EMI AMT appear twice in this sheet");
      }
      seen.add(dupKey);

      const employee = await db.employee.findFirst({
        where: { employeeCode: empNo },
        select: { id: true, employeeCode: true, fullName: true },
      });
      if (!employee) throw new Error(`Employee '${empNo}' not found in master database`);
      await assertEmployeeIdInScope(user, employee.id);
      if (normName(employee.fullName) !== normName(name)) {
        throw new Error(`NAME '${name}' does not match employee ${employee.employeeCode} (${employee.fullName})`);
      }

      // Match existing loan: prefer same disbursement month + principal, then open loan of same principal.
      // Multiple loans of different amounts or months for the same employee are supported.
      const candidates = await db.loan.findMany({
        where: {
          employeeId: employee.id,
          principal: BigInt(principal),
          status: { in: ["PENDING", "APPROVED", "ACTIVE", "CLOSED"] },
        },
        orderBy: { id: "desc" },
      });
      const sameMonth = candidates.filter((l) => l.disbursementDate?.toISOString().slice(0, 7) === loanMonth);
      const open = candidates.filter((l) => l.status !== "CLOSED");
      const loan = sameMonth[0] ?? (open.length === 1 ? open[0] : undefined);

      const repayments: Repay[] = loan
        ? ((await db.loanRepayment.findMany({ where: { loanId: loan.id } })) as unknown as Repay[])
        : [];

      const toRecord: { key: string; label: string; amount: number; reference: string }[] = [];
      let alreadyRecorded = 0;
      for (const d of deductions) {
        const inMonth = repayments.filter((p) => !p.reversedAt && p.paymentDate.toISOString().slice(0, 7) === d.key);
        const recorded = inMonth.reduce((n, p) => n + Number(p.amount), 0);
        if (recorded === d.amount) {
          alreadyRecorded++;
          continue;
        }
        if (recorded > d.amount) {
          throw new Error(
            `${d.label} is already recorded as ${inr(recorded)}, more than ${inr(d.amount)}. Correct it from repayment history.`,
          );
        }
        const base = emiReference(d.key);
        const used = new Set(repayments.map((p) => p.reference));
        let reference = base;
        for (let n = 2; used.has(reference); n++) reference = `${base}-${n}`;
        toRecord.push({ ...d, amount: d.amount - recorded, reference });
      }

      const newTotal = toRecord.reduce((n, d) => n + d.amount, 0);
      const priorPaid = repayments.filter((p) => !p.reversedAt).reduce((n, p) => n + Number(p.amount), 0);
      if (loan) {
        if (newTotal > 0 && loan.status !== "ACTIVE") {
          throw new Error(`Loan ${loan.reference} is ${loan.status}; only ACTIVE loans accept deductions`);
        }
        if (newTotal > principal - priorPaid) {
          throw new Error(`Deductions (${inr(newTotal)}) exceed the outstanding balance (${inr(principal - priorPaid)})`);
        }
        if (loan.disbursementDate) {
          const first = toRecord.find(
            (d) => lastDayOfMonth(...(d.key.split("-").map(Number) as [number, number])) < loan.disbursementDate!.toISOString().slice(0, 10),
          );
          if (first) throw new Error(`${first.label} deduction is before the loan's disbursement date`);
        }
      } else if (newTotal > principal) {
        throw new Error(`Deductions (${inr(newTotal)}) exceed LOAN AMT (${inr(principal)})`);
      }

      const combinedRemarks = [rawRemarks, ...statusNotes].filter(Boolean).join(" | ").slice(0, 500);
      const totalDeductionPaise = priorPaid + newTotal;
      // Accounting convention: BALANCE = DEDUCTION - LOAN AMT
      const balancePaise = totalDeductionPaise - principal;
      const loanStatus: "CLEAR LOAN" | "NOT CLEAR" = totalDeductionPaise >= principal ? "CLEAR LOAN" : "NOT CLEAR";

      const parts: string[] = [];
      if (!loan) parts.push(`new loan ${inr(principal)} @ ${inr(emi)} x ${tenure}`);
      if (toRecord.length) parts.push(`${toRecord.length} deduction(s) ${inr(newTotal)}`);
      if (alreadyRecorded) parts.push(`${alreadyRecorded} already recorded`);
      if (!parts.length) parts.push("up to date (no new deductions)");

      let reference = loan?.reference ?? "(new loan)";
      if (commit) {
        let loanId = loan?.id;
        if (!loanId) {
          const firstKey = toRecord[0]?.key ?? addMonths(loanMonth, 1);
          const [fy, fm] = firstKey.split("-").map(Number);
          const created = await importDisbursedLoan({
            employeeId: employee.id,
            actorId: user.id,
            principal,
            monthlyInstallment: emi,
            tenure,
            disbursementDate: `${loanMonth}-01`,
            firstDate: lastDayOfMonth(fy, fm),
            remarks: combinedRemarks || undefined,
          });
          loanId = created.id;
          reference = created.reference;
        }
        for (const d of toRecord) {
          const [y, m] = d.key.split("-").map(Number);
          const date = lastDayOfMonth(y, m);
          await recordRepayment({
            loanId,
            actorId: user.id,
            amount: d.amount,
            date: date > today ? today : date,
            reference: d.reference,
            remarks: `EMI register ${d.label}${combinedRemarks ? ` — ${combinedRemarks}` : ""}`,
          });
        }
      }

      results.push({
        row: r,
        valid: true,
        saved: commit,
        isNewLoan: !loan,
        loanMonth,
        employeeCode: employee.employeeCode,
        employeeName: employee.fullName,
        loanReference: reference,
        loanAmount: rupees(principal),
        emiAmount: rupees(emi),
        totalDeduction: rupees(totalDeductionPaise),
        balance: rupees(balancePaise),
        loanStatus,
        amount: rupees(newTotal),
        remarks: combinedRemarks || undefined,
        message: parts.join("; "),
      });
    } catch (error) {
      results.push({
        row: r,
        valid: false,
        saved: false,
        reviewRequired: true,
        loanMonth: parsedSectionMonth ?? activeSectionMonth ?? undefined,
        employeeCode: empNo || undefined,
        employeeName: name || undefined,
        error: error instanceof Error ? error.message : "Invalid row data",
      });
    }
  }

  return {
    sheetName: sheet.name,
    notices,
    detectedMonths: monthCols.map((m) => ({ key: m.key, label: m.label })),
    skippedSummaryRows,
    results,
  };
}

/** Backward-compatible wrapper returning only the row results array. */
export async function importRegisterSheet(input: {
  sheet: ExcelJS.Worksheet;
  startYear: number;
  user: SessionUser;
  commit: boolean;
  today: string;
}): Promise<RegisterImportResult[]> {
  const report = await importRegisterSheetDetailed(input);
  return report.results;
}
