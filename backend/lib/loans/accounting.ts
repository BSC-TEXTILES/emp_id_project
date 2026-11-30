/** All amounts are integer paise. Dates are ISO calendar dates, never local timestamps. */
export type Installment = { number: number; dueDate: string; principal: number; interest: number; due: number };
export type Allocation = { installment: number; principal: number; interest: number; amount: number };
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
  return { installments, totalRepaid: allocations.reduce((n, a) => n + a.amount, 0), outstanding: pending.reduce((n, i) => n + i.remaining, 0), pendingInstallments: pending.length, overdueInstallments: pending.filter(i => i.overdue).length, nextRepaymentDate: pending[0]?.dueDate ?? null, expectedClosureDate: schedule.at(-1)?.dueDate ?? null, closed: pending.length === 0 };
}

/** Annual rate in basis points: 1200 = 12%. Interest is rounded to paise each month. */
export function interestSchedule(principal: number, tenure: number, firstDate: string, annualBasisPoints: number, method: "FLAT" | "REDUCING") {
  const base = principalSchedule(principal, tenure, firstDate);
  if (!Number.isInteger(annualBasisPoints) || annualBasisPoints < 0 || annualBasisPoints > 10000) throw new Error("Invalid annual interest rate");
  if (annualBasisPoints === 0) return base;
  const roundedInterest = (amount: number) => Number((BigInt(amount) * BigInt(annualBasisPoints) + 60000n) / 120000n);
  if (method === "FLAT") return base.map(row => ({ ...row, interest: roundedInterest(principal), due: row.principal + roundedInterest(principal) }));
  const rate = annualBasisPoints / 120000;
  const monthly = Math.round(principal * rate / (1 - Math.pow(1 + rate, -tenure)));
  let balance = principal;
  return base.map((row, index) => {
    const interest = roundedInterest(balance);
    const paidPrincipal = index === tenure - 1 ? balance : Math.min(balance, monthly - interest);
    if (paidPrincipal <= 0) throw new Error("Installment cannot cover interest");
    balance -= paidPrincipal;
    return { ...row, principal: paidPrincipal, interest, due: paidPrincipal + interest };
  });
}
