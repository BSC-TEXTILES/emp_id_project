import type ExcelJS from "exceljs";
import { db } from "../db";
import { HttpError } from "../http";
import type { SessionUser } from "../auth";
import { assertEmployeeIdInScope } from "../scope";
import { importDisbursedLoan, recordRepayment } from "./service";
import {
  REGISTER_MONTHS,
  cycleMonths,
  emiReference,
  findRegisterHeader,
  formatMonthLabel,
  lastDayOfMonth,
  parseRegisterAmount,
  parseRegisterMonth,
  registerText,
  tenureFor,
} from "./emi-register";

export type RegisterImportResult = {
  row: number;
  valid: boolean;
  saved: boolean;
  employeeCode?: string;
  employeeName?: string;
  loanReference?: string;
  amount?: number;
  message?: string;
  error?: string;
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

/** Imports (or previews) one EMI register sheet. Each month column becomes one repayment `EMI-YYYY-MM`. */
export async function importRegisterSheet(input: {
  sheet: ExcelJS.Worksheet;
  startYear: number;
  user: SessionUser;
  commit: boolean;
  today: string; // YYYY-MM-DD, India time
}): Promise<RegisterImportResult[]> {
  const { sheet, startYear, user, commit, today } = input;
  const header = findRegisterHeader(sheet);
  if (!header) throw new HttpError(422, "Header row with 'EMP NO' and 'LOAN AMT' was not found");
  const col = (name: string) => header.cols.get(name);
  for (const required of ["MONTH", "EMP NO", "NAME", "LOAN AMT", "EMI AMT"]) {
    if (!col(required)) throw new HttpError(422, `Required column '${required}' is missing`);
  }

  // Month columns: headers NOV…OCT (also "NOV-25", "NOVEMBER").
  const months = cycleMonths(startYear);
  const monthCols: { col: number; key: string; label: string }[] = [];
  for (const [text, c] of header.cols) {
    if (text === "MONTH") continue;
    const idx = REGISTER_MONTHS.indexOf(text.slice(0, 3) as (typeof REGISTER_MONTHS)[number]);
    if (idx >= 0 && /^[A-Z]{3,9}([\s\-'/]*\d{2,4})?$/.test(text)) {
      monthCols.push({ col: c, key: months[idx].key, label: formatMonthLabel(months[idx].key) });
    }
  }
  if (monthCols.length === 0) throw new HttpError(422, "No month columns (NOV … OCT) were found");
  monthCols.sort((a, b) => a.key.localeCompare(b.key));
  const currentMonth = today.slice(0, 7);

  const results: RegisterImportResult[] = [];
  const seen = new Set<string>();

  for (let r = header.row + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cell = (name: string) => row.getCell(col(name)!).value;
    const empNo = registerText(cell("EMP NO")).toUpperCase();
    const name = registerText(cell("NAME"));
    const loanAmtText = registerText(cell("LOAN AMT"));
    if (!empNo && !name && !loanAmtText) continue; // blank template row

    try {
      if (!empNo) throw new Error("EMP NO is required");
      if (!name) throw new Error("NAME is required");
      const loanMonth = parseRegisterMonth(cell("MONTH"));
      const principal = parseRegisterAmount(cell("LOAN AMT"), "LOAN AMT");
      const emi = parseRegisterAmount(cell("EMI AMT"), "EMI AMT");
      const tenure = tenureFor(principal, emi);
      const remarks = col("REMARKS") ? registerText(cell("REMARKS")).slice(0, 500) : "";

      const deductions = monthCols
        .map((m) => ({ ...m, amount: parseRegisterAmount(row.getCell(m.col).value, m.label) }))
        .filter((m) => m.amount > 0);
      for (const d of deductions) {
        if (d.key < loanMonth) throw new Error(`${d.label} deduction is before the loan MONTH ${formatMonthLabel(loanMonth)}`);
        if (d.key > currentMonth) throw new Error(`${d.label} is a future month; deductions can only be recorded up to the current month`);
      }

      const dupKey = `${empNo}|${loanMonth}|${principal}`;
      if (seen.has(dupKey)) throw new Error("The same employee, MONTH and LOAN AMT appear twice in this sheet");
      seen.add(dupKey);

      const employee = await db.employee.findFirst({
        where: { employeeCode: empNo },
        select: { id: true, employeeCode: true, fullName: true },
      });
      if (!employee) throw new Error(`Employee '${empNo}' not found`);
      await assertEmployeeIdInScope(user, employee.id);
      if (normName(employee.fullName) !== normName(name)) {
        throw new Error(`NAME '${name}' does not match employee ${employee.employeeCode} (${employee.fullName})`);
      }

      // Find the loan this row describes: same employee and amount, preferring the same disbursement month.
      const candidates = await db.loan.findMany({
        where: { employeeId: employee.id, principal: BigInt(principal), status: { in: ["PENDING", "APPROVED", "ACTIVE", "CLOSED"] } },
        orderBy: { id: "desc" },
      });
      const sameMonth = candidates.filter((l) => l.disbursementDate?.toISOString().slice(0, 7) === loanMonth);
      const open = candidates.filter((l) => l.status !== "CLOSED");
      const loan = sameMonth[0] ?? (open.length === 1 ? open[0] : undefined);

      const repayments: Repay[] = loan
        ? ((await db.loanRepayment.findMany({ where: { loanId: loan.id } })) as unknown as Repay[])
        : [];
      // Which deductions are new, and which are already in the system. A month counts as
      // recorded when the live repayments dated in that month already add up to the sheet
      // amount (whatever their reference); a higher sheet amount records the difference.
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
          throw new Error(`${d.label} is already recorded as ${inr(recorded)}, more than ${inr(d.amount)}. Correct it from the loan's repayment history.`);
        }
        const base = emiReference(d.key);
        const used = new Set(repayments.map((p) => p.reference));
        let reference = base;
        for (let n = 2; used.has(reference); n++) reference = `${base}-${n}`;
        toRecord.push({ ...d, amount: d.amount - recorded, reference });
      }

      const newTotal = toRecord.reduce((n, d) => n + d.amount, 0);
      if (loan) {
        if (newTotal > 0 && loan.status !== "ACTIVE") {
          throw new Error(`Loan ${loan.reference} is ${loan.status}; only active (disbursed) loans accept deductions`);
        }
        const paid = repayments.filter((p) => !p.reversedAt).reduce((n, p) => n + Number(p.amount), 0);
        if (newTotal > principal - paid) {
          throw new Error(`Deductions (${inr(newTotal)}) exceed the outstanding balance (${inr(principal - paid)})`);
        }
        if (loan.disbursementDate) {
          const first = toRecord.find((d) => lastDayOfMonth(...(d.key.split("-").map(Number) as [number, number])) < loan.disbursementDate!.toISOString().slice(0, 10));
          if (first) throw new Error(`${first.label} deduction is before the loan's disbursement date`);
        }
      } else {
        if (newTotal > principal) throw new Error(`Deductions (${inr(newTotal)}) exceed LOAN AMT (${inr(principal)})`);
        if (open.length > 1) throw new Error("Employee has several open loans of this amount; enter the deductions from the loan screen");
        const otherOpen = await db.loan.findFirst({
          where: { employeeId: employee.id, status: { in: ["PENDING", "APPROVED", "ACTIVE"] } },
          select: { reference: true, principal: true },
        });
        if (otherOpen) {
          throw new Error(`Employee already has an open loan of ${inr(Number(otherOpen.principal))}; LOAN AMT ${inr(principal)} does not match it`);
        }
      }

      const parts: string[] = [];
      if (!loan) parts.push(`new loan ${inr(principal)} @ ${inr(emi)} x ${tenure}`);
      if (toRecord.length) parts.push(`${toRecord.length} deduction(s) ${inr(newTotal)}`);
      if (alreadyRecorded) parts.push(`${alreadyRecorded} already recorded`);
      if (!parts.length) parts.push("nothing to change");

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
            remarks: remarks || undefined,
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
            remarks: `EMI register ${d.label}${remarks ? ` — ${remarks}` : ""}`,
          });
        }
      }

      results.push({
        row: r,
        valid: true,
        saved: commit,
        employeeCode: employee.employeeCode,
        employeeName: employee.fullName,
        loanReference: reference,
        amount: rupees(newTotal),
        message: parts.join("; "),
      });
    } catch (error) {
      results.push({
        row: r,
        valid: false,
        saved: false,
        employeeCode: empNo || undefined,
        employeeName: name || undefined,
        error: error instanceof Error ? error.message : "Invalid row data",
      });
    }
  }
  return results;
}
