/**
 * Loan recovery calculations. Pure functions: no database, no clock.
 *
 * All amounts are integer paise. Dates are ISO calendar dates (YYYY-MM-DD).
 *
 *   Remaining balance      = principal + scheduled interest (charges) − principal recovered − interest recovered
 *   Remaining principal    = principal − principal recovered
 *   Monthly outstanding    = installment due − amount received against that installment
 *
 * Recoveries are allocated to the oldest unpaid installment first. When the
 * Excel sheet gives an explicit principal / interest split, each part is applied
 * to the oldest outstanding principal / interest respectively; otherwise the
 * amount is split by schedule (interest first within each installment).
 */
import type { Allocation, Installment } from "../accounting";

export type { Allocation, Installment };

export type RecoveryStatus = "PAID" | "PARTIAL" | "ADVANCE" | "MISSED" | "CLOSED" | "NO_DUE";

export type DueState = "CLOSED" | "OVERDUE" | "PARTIAL" | "DUE_TODAY" | "DUE_SOON" | "UPCOMING" | "NOT_STARTED";

export type InstallmentState = Installment & {
  paid: number;
  principalPaid: number;
  interestPaid: number;
  remaining: number;
  status: "PAID" | "PARTIAL" | "PENDING";
  overdue: boolean;
  overdueDays: number;
};

const DAY_MS = 86_400_000;

function assertPaise(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${label} must be a non-negative amount`);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function periodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function lastDayOfPeriod(year: number, month: number): string {
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

export function addMonthsToPeriod(year: number, month: number, n: number): { year: number; month: number } {
  const d = new Date(Date.UTC(year, month - 1 + n, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/** Per-installment paid / remaining picture for a schedule and its live allocations. */
export function installmentStates(
  schedule: Installment[],
  allocations: Allocation[],
  today: string,
  graceDays = 0,
): InstallmentState[] {
  return schedule.map((item) => {
    const mine = allocations.filter((a) => a.installment === item.number);
    const principalPaid = mine.reduce((n, a) => n + a.principal, 0);
    const interestPaid = mine.reduce((n, a) => n + a.interest, 0);
    const paid = principalPaid + interestPaid;
    const remaining = item.due - paid;
    if (remaining < 0 || principalPaid > item.principal || interestPaid > item.interest) {
      throw new Error(`Installment ${item.number} is over-allocated`);
    }
    const overdueFrom = addDays(item.dueDate, graceDays);
    const overdue = remaining > 0 && overdueFrom < today;
    return {
      ...item,
      paid,
      principalPaid,
      interestPaid,
      remaining,
      status: remaining === 0 ? "PAID" : paid > 0 ? "PARTIAL" : "PENDING",
      overdue,
      overdueDays: overdue ? daysBetween(item.dueDate, today) : 0,
    };
  });
}

/**
 * Allocates a recovery. `split` given → principal and interest are applied
 * separately (explicit Excel columns). Otherwise the total follows the schedule.
 */
export function allocateRecovery(
  schedule: Installment[],
  previous: Allocation[],
  recovery: { total: number } | { principal: number; interest: number },
): Allocation[] {
  const states = schedule.map((item) => {
    const mine = previous.filter((p) => p.installment === item.number);
    return {
      number: item.number,
      principalDue: item.principal - mine.reduce((n, p) => n + p.principal, 0),
      interestDue: item.interest - mine.reduce((n, p) => n + p.interest, 0),
    };
  });
  if (states.some((s) => s.principalDue < 0 || s.interestDue < 0)) throw new Error("Invalid repayment history");

  const out = new Map<number, Allocation>();
  const add = (installment: number, principal: number, interest: number) => {
    const row = out.get(installment) ?? { installment, principal: 0, interest: 0, amount: 0 };
    row.principal += principal;
    row.interest += interest;
    row.amount += principal + interest;
    out.set(installment, row);
  };

  if ("total" in recovery) {
    assertPaise(recovery.total, "Recovery amount");
    if (recovery.total === 0) throw new Error("Recovery must be greater than zero");
    let remaining = recovery.total;
    for (const s of states) {
      const interest = Math.min(remaining, s.interestDue);
      remaining -= interest;
      const principal = Math.min(remaining, s.principalDue);
      remaining -= principal;
      if (interest + principal > 0) add(s.number, principal, interest);
    }
    if (remaining > 0) throw new Error("Recovery exceeds the outstanding balance");
  } else {
    assertPaise(recovery.principal, "Principal recovered");
    assertPaise(recovery.interest, "Interest recovered");
    if (recovery.principal + recovery.interest === 0) throw new Error("Recovery must be greater than zero");
    let principalLeft = recovery.principal;
    let interestLeft = recovery.interest;
    for (const s of states) {
      const interest = Math.min(interestLeft, s.interestDue);
      interestLeft -= interest;
      const principal = Math.min(principalLeft, s.principalDue);
      principalLeft -= principal;
      if (interest + principal > 0) add(s.number, principal, interest);
    }
    if (principalLeft > 0) throw new Error("Principal recovered exceeds the outstanding principal");
    if (interestLeft > 0) throw new Error("Interest recovered exceeds the outstanding interest");
  }
  return [...out.values()].sort((a, b) => a.installment - b.installment);
}

/**
 * Classifies one month's recovery against what was due up to the end of that month.
 * `previous` are allocations before this recovery; `current` is this recovery's allocation.
 */
export function classifyPeriod(
  schedule: Installment[],
  previous: Allocation[],
  current: Allocation[],
  period: { year: number; month: number },
): {
  scheduledAmount: number;
  arrearsBefore: number;
  dueUpToPeriod: number;
  received: number;
  shortfall: number;
  advanceAmount: number;
  status: RecoveryStatus;
} {
  const key = periodKey(period.year, period.month);
  const end = lastDayOfPeriod(period.year, period.month);
  const paidBefore = (n: number) => previous.filter((a) => a.installment === n).reduce((s, a) => s + a.amount, 0);

  const scheduledAmount = schedule.filter((i) => i.dueDate.slice(0, 7) === key).reduce((s, i) => s + i.due, 0);
  const arrearsBefore = schedule
    .filter((i) => i.dueDate.slice(0, 7) < key)
    .reduce((s, i) => s + (i.due - paidBefore(i.number)), 0);
  const dueUpToPeriod = schedule
    .filter((i) => i.dueDate <= end)
    .reduce((s, i) => s + (i.due - paidBefore(i.number)), 0);
  const received = current.reduce((s, a) => s + a.amount, 0);
  const totalOutstandingBefore = schedule.reduce((s, i) => s + (i.due - paidBefore(i.number)), 0);

  const shortfall = Math.max(0, dueUpToPeriod - received);
  const advanceAmount = Math.max(0, received - dueUpToPeriod);
  let status: RecoveryStatus;
  if (received > 0 && received === totalOutstandingBefore) status = "CLOSED";
  else if (received === 0) status = dueUpToPeriod > 0 ? "MISSED" : "NO_DUE";
  else if (advanceAmount > 0) status = "ADVANCE";
  else if (shortfall > 0) status = "PARTIAL";
  else status = "PAID";
  return { scheduledAmount, arrearsBefore, dueUpToPeriod, received, shortfall, advanceAmount, status };
}

export type LoanPosition = {
  principal: number;
  totalInterest: number;
  totalPayable: number;
  principalRecovered: number;
  interestRecovered: number;
  totalRecovered: number;
  principalOutstanding: number;
  interestOutstanding: number;
  balance: number;
  emi: number;
  totalInstallments: number;
  installmentsPaid: number;
  installmentsPartial: number;
  installmentsPending: number;
  overdueInstallments: number;
  overdueAmount: number;
  overdueDays: number;
  oldestOverdueDate: string | null;
  nextDueDate: string | null;
  nextDueAmount: number;
  amountDueThisMonth: number;
  dueThisMonthDate: string | null;
  totalPending: number;
  advanceAmount: number;
  expectedClosingDate: string | null;
  firstDueDate: string | null;
  dueState: DueState;
  installments: InstallmentState[];
};

/**
 * Full position of one loan on `today`.
 * `reminderDays` decides when an upcoming installment becomes DUE_SOON.
 */
export function loanPosition(input: {
  principal: number;
  emi: number;
  schedule: Installment[];
  allocations: Allocation[];
  today: string;
  graceDays?: number;
  reminderDays?: number;
  closed?: boolean;
}): LoanPosition {
  const { schedule, today } = input;
  const graceDays = input.graceDays ?? 0;
  const reminderDays = input.reminderDays ?? 5;
  const items = installmentStates(schedule, input.allocations, today, graceDays);
  const month = today.slice(0, 7);

  const principalRecovered = items.reduce((s, i) => s + i.principalPaid, 0);
  const interestRecovered = items.reduce((s, i) => s + i.interestPaid, 0);
  const totalInterest = schedule.reduce((s, i) => s + i.interest, 0);
  const scheduledPrincipal = schedule.reduce((s, i) => s + i.principal, 0);
  const principal = input.principal || scheduledPrincipal;
  const pending = items.filter((i) => i.remaining > 0);
  const overdue = pending.filter((i) => i.overdue);
  const next = pending.find((i) => !i.overdue) ?? null;
  const dueToDate = items.filter((i) => i.dueDate <= today).reduce((s, i) => s + i.due, 0);
  const paidTotal = principalRecovered + interestRecovered;
  const thisMonth = pending.filter((i) => i.dueDate.slice(0, 7) === month);

  const balance = principal + totalInterest - paidTotal;
  let dueState: DueState;
  if (input.closed || pending.length === 0 || balance <= 0) dueState = "CLOSED";
  else if (overdue.length > 0) dueState = "OVERDUE";
  else if (pending[0] && pending[0].status === "PARTIAL") dueState = "PARTIAL";
  else if (next && next.dueDate === today) dueState = "DUE_TODAY";
  else if (next && daysBetween(today, next.dueDate) <= reminderDays) dueState = "DUE_SOON";
  else if (items.length > 0 && items[0].dueDate > today && paidTotal === 0) dueState = "NOT_STARTED";
  else dueState = "UPCOMING";

  return {
    principal,
    totalInterest,
    totalPayable: principal + totalInterest,
    principalRecovered,
    interestRecovered,
    totalRecovered: paidTotal,
    principalOutstanding: principal - principalRecovered,
    interestOutstanding: totalInterest - interestRecovered,
    balance,
    emi: input.emi,
    totalInstallments: items.length,
    installmentsPaid: items.filter((i) => i.status === "PAID").length,
    installmentsPartial: items.filter((i) => i.status === "PARTIAL").length,
    installmentsPending: pending.length,
    overdueInstallments: overdue.length,
    overdueAmount: overdue.reduce((s, i) => s + i.remaining, 0),
    overdueDays: overdue[0]?.overdueDays ?? 0,
    oldestOverdueDate: overdue[0]?.dueDate ?? null,
    nextDueDate: next?.dueDate ?? null,
    nextDueAmount: next?.remaining ?? 0,
    amountDueThisMonth: thisMonth.reduce((s, i) => s + i.remaining, 0) + overdue.filter((i) => i.dueDate.slice(0, 7) < month).reduce((s, i) => s + i.remaining, 0),
    dueThisMonthDate: thisMonth[0]?.dueDate ?? null,
    totalPending: pending.reduce((s, i) => s + i.remaining, 0),
    advanceAmount: Math.max(0, paidTotal - dueToDate),
    expectedClosingDate: schedule.at(-1)?.dueDate ?? null,
    firstDueDate: schedule[0]?.dueDate ?? null,
    dueState,
    installments: items,
  };
}

/**
 * Rebuilds the unpaid part of an interest-free schedule for a new EMI.
 * Installments that already received money are kept unchanged (history is never rewritten);
 * the remaining principal is spread over new installments at `newEmi` per month,
 * the last one taking the exact remainder.
 */
export function rescheduleForEmi(
  schedule: Installment[],
  previous: Allocation[],
  newEmi: number,
): { keep: Installment[]; replace: Installment[] } {
  assertPaise(newEmi, "EMI");
  if (newEmi === 0) throw new Error("EMI must be greater than zero");
  if (schedule.some((i) => i.interest > 0)) throw new Error("EMI can only be rescheduled for interest-free loans");
  const touched = new Set(previous.filter((a) => a.amount > 0).map((a) => a.installment));
  const keep = schedule.filter((i) => touched.has(i.number));
  const free = schedule.filter((i) => !touched.has(i.number));
  if (free.length === 0) return { keep, replace: [] };
  const firstFree = free[0];
  // Only the trailing block of untouched installments can be rebuilt.
  if (keep.some((k) => k.number > firstFree.number)) {
    throw new Error("Installments after an unpaid one already received money; reschedule manually");
  }
  const remainingPrincipal = free.reduce((s, i) => s + i.principal, 0);
  if (remainingPrincipal === 0) return { keep, replace: [] };
  const count = Math.ceil(remainingPrincipal / newEmi);
  if (count > 600) throw new Error("EMI is too small for the remaining balance");
  const [y, m] = firstFree.dueDate.split("-").map(Number);
  const day = Number(firstFree.dueDate.slice(8, 10));
  const isLastDay = firstFree.dueDate === lastDayOfPeriod(y, m);
  const replace: Installment[] = Array.from({ length: count }, (_, i) => {
    const p = addMonthsToPeriod(y, m, i);
    const last = lastDayOfPeriod(p.year, p.month);
    const dueDate = isLastDay ? last : `${periodKey(p.year, p.month)}-${String(Math.min(day, Number(last.slice(8, 10)))).padStart(2, "0")}`;
    const amount = i === count - 1 ? remainingPrincipal - newEmi * (count - 1) : newEmi;
    return { number: firstFree.number + i, dueDate, principal: amount, interest: 0, due: amount };
  });
  return { keep, replace };
}

/** Colour used everywhere for a due state (spec: green paid, blue upcoming, orange due soon, red overdue, grey closed). */
export function dueStateColour(state: DueState): "green" | "blue" | "orange" | "red" | "grey" | "amber" {
  switch (state) {
    case "CLOSED":
      return "grey";
    case "OVERDUE":
      return "red";
    case "DUE_TODAY":
    case "DUE_SOON":
      return "orange";
    case "PARTIAL":
      return "amber";
    default:
      return "blue";
  }
}
