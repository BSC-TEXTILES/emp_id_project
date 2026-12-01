/** All amounts are integer paise. Dates are ISO calendar dates, never local timestamps. */
export type Installment = { number: number; dueDate: string; principal: number; interest: number; due: number };
export type Allocation = { installment: number; principal: number; interest: number; amount: number };

export type InterestMethod = "ZERO_INTEREST" | "FLAT" | "REDUCING";

function money(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Amount must be non-negative integer paise");
  return value;
}

export function parseMoney(value: string): number {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error("Use a positive amount with at most two decimal places");
  const [whole, fraction = ""] = value.split(".");
  return money(Number(whole) * 100 + Number(fraction.padEnd(2, "0")));
}

export function calendarDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Use YYYY-MM-DD");
  const date = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error("Invalid calendar date");
  return date;
}

export function installmentDate(first: string, offset: number): string {
  const original = calendarDate(first);
  const last = new Date(Date.UTC(original.getUTCFullYear(), original.getUTCMonth() + offset + 1, 0));
  last.setUTCDate(Math.min(original.getUTCDate(), last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

/** Fixed principal schedule; an optional installment leaves the exact remainder in the final month. */
export function principalSchedule(principal: number, tenure: number, firstDate: string, installment?: number): Installment[] {
  money(principal);
  if (principal === 0 || !Number.isInteger(tenure) || tenure < 1 || tenure > 600) throw new Error("Invalid principal or tenure");
  calendarDate(firstDate);
  const monthly = installment === undefined ? Math.floor(principal / tenure) : money(installment);
  if (monthly === 0 || monthly * (tenure - 1) >= principal) throw new Error("Installment would repay the loan before the selected tenure");
  return Array.from({ length: tenure }, (_, i) => {
    const due = i === tenure - 1 ? principal - monthly * i : monthly;
    return { number: i + 1, dueDate: installmentDate(firstDate, i), principal: due, interest: 0, due };
  });
}

/** Apply recoveries to the oldest unpaid installment, interest first, including early payments. */
export function allocatePayment(schedule: Installment[], previous: Allocation[], amount: number): Allocation[] {
  money(amount);
  if (amount === 0) throw new Error("Repayment must be greater than zero");
  let remaining = amount;
  const result: Allocation[] = [];
  for (const item of schedule) {
    const paid = previous.filter(p => p.installment === item.number);
    const interestDue = item.interest - paid.reduce((n, p) => n + p.interest, 0);
    const principalDue = item.principal - paid.reduce((n, p) => n + p.principal, 0);
    if (interestDue < 0 || principalDue < 0) throw new Error("Invalid repayment history");
    const interest = Math.min(remaining, interestDue); remaining -= interest;
    const principal = Math.min(remaining, principalDue); remaining -= principal;
    if (interest + principal > 0) result.push({ installment: item.number, interest, principal, amount: interest + principal });
  }
  if (remaining > 0) throw new Error("Repayment exceeds outstanding balance");
  return result;
}

export function loanSummary(schedule: Installment[], allocations: Allocation[], today: string) {
  calendarDate(today);
  const installments = schedule.map(item => {
    const paid = allocations.filter(a => a.installment === item.number).reduce((n, a) => n + a.amount, 0);
    const remaining = item.due - paid;
    if (remaining < 0) throw new Error("Invalid repayment history");
    return { ...item, paid, remaining, status: remaining === 0 ? "PAID" : paid > 0 ? "PARTIAL" : "PENDING", overdue: remaining > 0 && item.dueDate < today };
  });
  const pending = installments.filter(i => i.remaining > 0);
  return {
    installments,
    totalRepaid: allocations.reduce((n, a) => n + a.amount, 0),
    outstanding: pending.reduce((n, i) => n + i.remaining, 0),
    pendingInstallments: pending.length,
    overdueInstallments: pending.filter(i => i.overdue).length,
    nextRepaymentDate: pending[0]?.dueDate ?? null,
    expectedClosureDate: schedule.at(-1)?.dueDate ?? null,
    closed: pending.length === 0
  };
}

/**
 * Annual rate in basis points: 1200 = 12%. Interest is rounded to paise each month.
 * Supports ZERO_INTEREST, FLAT, and REDUCING balance methods.
 */
export function interestSchedule(
  principal: number,
  tenure: number,
  firstDate: string,
  annualRatePercent: number,
  method: InterestMethod = "ZERO_INTEREST"
): Installment[] {
  const base = principalSchedule(principal, tenure, firstDate);

  if (method === "ZERO_INTEREST" || annualRatePercent <= 0) {
    return base;
  }

  // Convert annual rate percent to basis points (12% = 1200 basis points)
  const annualBasisPoints = Math.round(annualRatePercent * 100);

  if (!Number.isInteger(annualBasisPoints) || annualBasisPoints < 0 || annualBasisPoints > 10000) {
    throw new Error("Invalid annual interest rate");
  }

  const roundedInterest = (amount: number) => Number((BigInt(amount) * BigInt(annualBasisPoints) + 60000n) / 120000n);

  if (method === "FLAT") {
    // Flat rate: interest calculated on original principal for entire tenure
    const monthlyInterest = roundedInterest(principal);
    return base.map(row => ({
      ...row,
      interest: monthlyInterest,
      due: row.principal + monthlyInterest
    }));
  }

  // REDUCING balance: interest calculated on outstanding balance each month
  const monthlyRate = annualBasisPoints / 120000; // Monthly rate as decimal
  const monthlyPayment = Math.round(principal * monthlyRate / (1 - Math.pow(1 + monthlyRate, -tenure)));

  let balance = principal;
  return base.map((row, index) => {
    const interest = roundedInterest(balance);
    const paidPrincipal = index === tenure - 1 ? balance : Math.min(balance, monthlyPayment - interest);
    if (paidPrincipal <= 0) throw new Error("Installment cannot cover interest");
    balance -= paidPrincipal;
    return { ...row, principal: paidPrincipal, interest, due: paidPrincipal + interest };
  });
}

/**
 * Calculate loan totals for preview/summary
 */
export function calculateLoanTotals(
  principal: number,
  tenure: number,
  firstDate: string,
  annualRatePercent: number,
  method: InterestMethod = "ZERO_INTEREST",
  installment?: number
): { totalInterest: number; totalRepayment: number; monthlyEMI: number; expectedCompletionDate: string } {
  const schedule = interestSchedule(principal, tenure, firstDate, annualRatePercent, method);
  const totalInterest = schedule.reduce((sum, row) => sum + row.interest, 0);
  const totalRepayment = principal + totalInterest;
  const monthlyEMI = schedule[0]?.due || 0;
  const expectedCompletionDate = schedule[schedule.length - 1]?.dueDate || firstDate;

  return {
    totalInterest,
    totalRepayment,
    monthlyEMI,
    expectedCompletionDate
  };
}

/**
 * Generate complete EMI schedule for PDF generation
 */
export function generateFullEMISchedule(
  principal: number,
  tenure: number,
  firstDate: string,
  annualRatePercent: number,
  method: InterestMethod = "ZERO_INTEREST",
  installment?: number
): Installment[] {
  return interestSchedule(principal, tenure, firstDate, annualRatePercent, method);
}