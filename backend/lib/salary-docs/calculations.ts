export type AllowanceOrDeductionItem = {
  label: string;
  amount: number;
};

export type SalaryStructureInput = {
  basicPay: number;
  hra?: number;
  da?: number;
  specialAllowance?: number;
  otherAllowances?: number;
  extraAllowances?: AllowanceOrDeductionItem[];
  pfDeduction?: number;
  esiDeduction?: number;
  ptDeduction?: number;
  tdsDeduction?: number;
  loanDeduction?: number;
  otherDeductions?: number;
  extraDeductions?: AllowanceOrDeductionItem[];
};

export type SalaryCalculationResult = {
  basicPay: number;
  allowances: number;
  grossSalary: number;
  totalDeductions: number;
  netSalary: number;
};

export const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/** Indian Financial Year (Apr–Mar), e.g. "2026-04" -> "2026-27", "2026-02" -> "2025-26". */
export function financialYearForMonth(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!m) return "";
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month >= 4) {
    return `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
  }
  return `${year - 1}-${String(year % 100).padStart(2, "0")}`;
}

/** Normalizes flexible month strings ("2026-11", "Nov-2026", "11/2026") to "YYYY-MM". */
export function normalizeSalaryMonth(raw: string): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const iso = /^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/.exec(s);
  if (iso && Number(iso[2]) >= 1 && Number(iso[2]) <= 12) {
    return `${iso[1]}-${String(Number(iso[2])).padStart(2, "0")}`;
  }
  const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const mText = /^([A-Za-z]{3,9})[\s\-/.']*(\d{2}|\d{4})$/.exec(s);
  if (mText) {
    const idx = MONTHS.indexOf(mText[1].slice(0, 3).toUpperCase());
    if (idx >= 0) {
      const y = mText[2].length === 2 ? 2000 + Number(mText[2]) : Number(mText[2]);
      return `${y}-${String(idx + 1).padStart(2, "0")}`;
    }
  }
  const mmYyyy = /^(\d{1,2})[-/.](\d{4})$/.exec(s);
  if (mmYyyy && Number(mmYyyy[1]) >= 1 && Number(mmYyyy[1]) <= 12) {
    return `${mmYyyy[2]}-${String(Number(mmYyyy[1])).padStart(2, "0")}`;
  }
  return null;
}

/**
 * Calculates Gross Salary, Total Deductions, and Net Salary strictly from configured values.
 * Never assumes fixed percentages.
 */
export function calculateSalaryBreakdown(input: SalaryStructureInput): SalaryCalculationResult {
  const basicPay = round2(input.basicPay);
  const extraAllow = (input.extraAllowances ?? []).reduce((s, item) => s + round2(item.amount), 0);
  const allowances = round2(
    (input.hra ?? 0) +
      (input.da ?? 0) +
      (input.specialAllowance ?? 0) +
      (input.otherAllowances ?? 0) +
      extraAllow,
  );
  const grossSalary = round2(basicPay + allowances);

  const extraDed = (input.extraDeductions ?? []).reduce((s, item) => s + round2(item.amount), 0);
  const totalDeductions = round2(
    (input.pfDeduction ?? 0) +
      (input.esiDeduction ?? 0) +
      (input.ptDeduction ?? 0) +
      (input.tdsDeduction ?? 0) +
      (input.loanDeduction ?? 0) +
      (input.otherDeductions ?? 0) +
      extraDed,
  );
  const netSalary = round2(grossSalary - totalDeductions);

  return { basicPay, allowances, grossSalary, totalDeductions, netSalary };
}

/** Validates gross - deductions == net and non-negative source numbers. */
export function validateSalaryAmounts(input: {
  grossSalary: number;
  deductions: number;
  netSalary?: number;
}): { valid: boolean; computedNet: number; error?: string } {
  const gross = round2(input.grossSalary);
  const ded = round2(input.deductions);
  if (gross < 0 || ded < 0) {
    return { valid: false, computedNet: round2(gross - ded), error: "Gross salary and deductions cannot be negative" };
  }
  const computedNet = round2(gross - ded);
  if (input.netSalary !== undefined && Math.abs(round2(input.netSalary) - computedNet) > 1) {
    return {
      valid: false,
      computedNet,
      error: `Net salary mismatch: source shows ${round2(input.netSalary)}, expected ${computedNet} (Gross ${gross} - Deductions ${ded})`,
    };
  }
  return { valid: true, computedNet };
}
