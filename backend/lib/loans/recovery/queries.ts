/**
 * Read models for the loan management screens. Every figure is calculated
 * from the ledger on request; nothing here is cached or hard-coded.
 */
import { query, withTransaction } from "../../../database/connection";
import type { SessionUser } from "../../auth";
import { HttpError } from "../../http";
import { broadcast } from "../../realtime";
import { applyRecovery, loadLoanState, loadLoanStates, type LoanState } from "./ledger";
import { daysBetween, dueStateColour, loanPosition, periodKey, addMonthsToPeriod, type DueState, type LoanPosition } from "./engine";
import { assertEmployeeVisible, employeeScopeSql, loadLoanSettings, monthLabel, num, rupees, todayIst, writeLoanAudit, type LoanSettings } from "./common";
import { loadEmployeeInfo, publishLoanEvents, type EmployeeInfo, type LoanEvent } from "./notifications";

export type PortfolioFilters = {
  q?: string | null;
  locationId?: number | null;
  departmentId?: number | null;
  employeeId?: number | null;
  statuses?: string[];
};

export type PortfolioLoan = {
  loanId: number;
  reference: string;
  status: string;
  category: string;
  employee: EmployeeInfo;
  disbursementDate: string | null;
  actualCompletionDate: string | null;
  lastRecoveryDate: string | null;
  position: Omit<LoanPosition, "installments">;
  colour: ReturnType<typeof dueStateColour>;
};

const STATE_RANK: Record<DueState, number> = { OVERDUE: 6, PARTIAL: 5, DUE_TODAY: 4, DUE_SOON: 3, UPCOMING: 2, NOT_STARTED: 1, CLOSED: 0 };

/** Disbursed loans (ACTIVE / CLOSED) visible to the user, with their live position. */
export async function loadPortfolio(user: SessionUser, filters: PortfolioFilters, settings: LoanSettings, today: string): Promise<{ loans: PortfolioLoan[]; states: Map<number, LoanState> }> {
  const scope = employeeScopeSql(user, "e");
  const where: string[] = [scope.sql, "l.status IN (?)"];
  const params: unknown[] = [...scope.params, filters.statuses?.length ? filters.statuses : ["ACTIVE", "CLOSED"]];
  if (filters.locationId) {
    where.push("e.locationId = ?");
    params.push(filters.locationId);
  }
  if (filters.departmentId) {
    where.push("e.departmentId = ?");
    params.push(filters.departmentId);
  }
  if (filters.employeeId) {
    where.push("e.id = ?");
    params.push(filters.employeeId);
  }
  if (filters.q?.trim()) {
    const like = `%${filters.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(e.employeeCode LIKE ? OR e.fullName LIKE ? OR e.mobile LIKE ? OR l.reference LIKE ?)");
    params.push(like, like, like, like);
  }
  const rows = await query<{ id: number; category: string; actualCompletionDate: string | null }[]>(
    `SELECT l.id, l.category, DATE_FORMAT(l.actualCompletionDate, '%Y-%m-%d') AS actualCompletionDate
       FROM loans l JOIN employees e ON e.id = l.employeeId
      WHERE ${where.join(" AND ")}
      ORDER BY l.id`,
    params,
  );
  const states = await loadLoanStates(rows.map((r) => r.id));
  const employees = await loadEmployeeInfo([...states.values()].map((s) => s.employeeId));
  const meta = new Map(rows.map((r) => [r.id, r]));
  const loans: PortfolioLoan[] = [];
  for (const state of states.values()) {
    const employee = employees.get(state.employeeId);
    if (!employee) continue;
    const { installments: _installments, ...position } = loanPosition({
      principal: state.principal,
      emi: state.emi,
      schedule: state.schedule,
      allocations: state.allocations,
      today,
      graceDays: settings.overdueGraceDays,
      reminderDays: settings.reminderDaysBefore,
      closed: state.status === "CLOSED",
    });
    void _installments;
    loans.push({
      loanId: state.id,
      reference: state.reference,
      status: state.status,
      category: meta.get(state.id)?.category ?? "PERSONAL",
      employee,
      disbursementDate: state.disbursementDate,
      actualCompletionDate: meta.get(state.id)?.actualCompletionDate ?? null,
      lastRecoveryDate: state.repayments.at(-1)?.paymentDate ?? null,
      position,
      colour: dueStateColour(position.dueState),
    });
  }
  return { loans, states };
}

export type EmployeeLoanSummary = {
  employee: EmployeeInfo;
  loanCount: number;
  activeLoans: number;
  totalLoanAmount: number;
  totalRecovered: number;
  principalRecovered: number;
  interestRecovered: number;
  balance: number;
  principalOutstanding: number;
  monthlyEmi: number;
  nextDueDate: string | null;
  amountDueThisMonth: number;
  totalPending: number;
  overdueAmount: number;
  overdueDays: number;
  loanStartDate: string | null;
  expectedClosingDate: string | null;
  lastRecoveryDate: string | null;
  dueState: DueState;
  colour: ReturnType<typeof dueStateColour>;
  status: "ACTIVE" | "CLOSED";
};

export function summariseByEmployee(loans: PortfolioLoan[]): EmployeeLoanSummary[] {
  const map = new Map<number, PortfolioLoan[]>();
  for (const l of loans) map.set(l.employee.id, [...(map.get(l.employee.id) ?? []), l]);
  const out: EmployeeLoanSummary[] = [];
  for (const group of map.values()) {
    const active = group.filter((l) => l.status === "ACTIVE");
    const minDate = (values: (string | null)[]) => values.filter(Boolean).sort()[0] ?? null;
    const maxDate = (values: (string | null)[]) => values.filter(Boolean).sort().at(-1) ?? null;
    const worst = group.reduce((a, b) => (STATE_RANK[b.position.dueState] > STATE_RANK[a.position.dueState] ? b : a));
    out.push({
      employee: group[0].employee,
      loanCount: group.length,
      activeLoans: active.length,
      totalLoanAmount: group.reduce((s, l) => s + l.position.principal, 0),
      totalRecovered: group.reduce((s, l) => s + l.position.totalRecovered, 0),
      principalRecovered: group.reduce((s, l) => s + l.position.principalRecovered, 0),
      interestRecovered: group.reduce((s, l) => s + l.position.interestRecovered, 0),
      balance: group.reduce((s, l) => s + Math.max(0, l.position.balance), 0),
      principalOutstanding: group.reduce((s, l) => s + Math.max(0, l.position.principalOutstanding), 0),
      monthlyEmi: active.reduce((s, l) => s + l.position.emi, 0),
      nextDueDate: minDate(active.map((l) => l.position.oldestOverdueDate ?? l.position.nextDueDate)),
      amountDueThisMonth: active.reduce((s, l) => s + l.position.amountDueThisMonth, 0),
      totalPending: active.reduce((s, l) => s + l.position.totalPending, 0),
      overdueAmount: active.reduce((s, l) => s + l.position.overdueAmount, 0),
      overdueDays: Math.max(0, ...active.map((l) => l.position.overdueDays)),
      loanStartDate: minDate(group.map((l) => l.disbursementDate)),
      expectedClosingDate: maxDate(group.map((l) => l.actualCompletionDate ?? l.position.expectedClosingDate)),
      lastRecoveryDate: maxDate(group.map((l) => l.lastRecoveryDate)),
      dueState: worst.position.dueState,
      colour: worst.colour,
      status: active.length ? "ACTIVE" : "CLOSED",
    });
  }
  return out;
}

type SortKey = "name" | "balance" | "overdue" | "nextDue" | "amount";

export async function dashboardData(
  user: SessionUser,
  filters: PortfolioFilters & { state?: string | null; page: number; pageSize: number; sort?: SortKey },
) {
  const settings = await loadLoanSettings();
  const today = todayIst();
  const { loans, states } = await loadPortfolio(user, filters, settings, today);
  let employees = summariseByEmployee(loans);
  if (filters.state === "ACTIVE" || filters.state === "CLOSED") employees = employees.filter((e) => e.status === filters.state);
  else if (filters.state) employees = employees.filter((e) => e.dueState === filters.state);
  const sorters: Record<SortKey, (a: EmployeeLoanSummary, b: EmployeeLoanSummary) => number> = {
    name: (a, b) => a.employee.fullName.localeCompare(b.employee.fullName),
    balance: (a, b) => b.balance - a.balance,
    overdue: (a, b) => b.overdueDays - a.overdueDays || b.overdueAmount - a.overdueAmount,
    nextDue: (a, b) => (a.nextDueDate ?? "9999").localeCompare(b.nextDueDate ?? "9999"),
    amount: (a, b) => b.totalLoanAmount - a.totalLoanAmount,
  };
  const sorter = sorters[filters.sort ?? "overdue"];
  employees.sort((a, b) => sorter(a, b) || STATE_RANK[b.dueState] - STATE_RANK[a.dueState] || a.employee.fullName.localeCompare(b.employee.fullName));

  const month = today.slice(0, 7);
  const active = loans.filter((l) => l.status === "ACTIVE");
  const visibleIds = [...states.keys()];

  // Monthly recovery history (last 12 months), split into principal / interest, vs. scheduled EMI.
  const [cy, cm] = month.split("-").map(Number);
  const months = Array.from({ length: 12 }, (_, i) => addMonthsToPeriod(cy, cm, i - 11)).map((p) => periodKey(p.year, p.month));
  const recovered = visibleIds.length
    ? await query<{ ym: string; principal: number | string; interest: number | string }[]>(
        `SELECT DATE_FORMAT(r.paymentDate, '%Y-%m') AS ym, SUM(a.principal) AS principal, SUM(a.interest) AS interest
           FROM loan_repayments r JOIN loan_allocations a ON a.repaymentId = r.id
          WHERE r.loanId IN (?) AND r.reversedAt IS NULL AND r.paymentDate >= ?
          GROUP BY ym`,
        [visibleIds, `${months[0]}-01`],
      )
    : [];
  const recoveredByMonth = new Map(recovered.map((r) => [r.ym, { principal: num(r.principal), interest: num(r.interest) }]));
  const scheduledByMonth = new Map<string, number>();
  for (const s of states.values()) for (const i of s.schedule) scheduledByMonth.set(i.dueDate.slice(0, 7), (scheduledByMonth.get(i.dueDate.slice(0, 7)) ?? 0) + i.due);
  const monthly = months.map((m) => ({
    month: m,
    label: monthLabel(Number(m.slice(0, 4)), Number(m.slice(5, 7))),
    principal: recoveredByMonth.get(m)?.principal ?? 0,
    interest: recoveredByMonth.get(m)?.interest ?? 0,
    scheduled: scheduledByMonth.get(m) ?? 0,
  }));

  const byLocation = new Map<string, { location: string; employees: Set<number>; outstanding: number; overdue: number; recovered: number }>();
  for (const l of loans) {
    const key = l.employee.locationCode ?? l.employee.locationName ?? "Unassigned";
    const row = byLocation.get(key) ?? { location: key, employees: new Set<number>(), outstanding: 0, overdue: 0, recovered: 0 };
    row.employees.add(l.employee.id);
    row.outstanding += Math.max(0, l.position.balance);
    row.overdue += l.position.overdueAmount;
    row.recovered += l.position.totalRecovered;
    byLocation.set(key, row);
  }
  const stateCounts: Record<string, number> = {};
  for (const e of summariseByEmployee(loans)) stateCounts[e.dueState] = (stateCounts[e.dueState] ?? 0) + 1;

  const thisMonth = monthly.at(-1)!;
  const kpis = {
    employeesWithLoans: new Set(loans.map((l) => l.employee.id)).size,
    activeLoans: active.length,
    closedLoans: loans.length - active.length,
    totalDisbursed: loans.reduce((s, l) => s + l.position.principal, 0),
    totalRecovered: loans.reduce((s, l) => s + l.position.totalRecovered, 0),
    principalRecovered: loans.reduce((s, l) => s + l.position.principalRecovered, 0),
    interestRecovered: loans.reduce((s, l) => s + l.position.interestRecovered, 0),
    totalOutstanding: active.reduce((s, l) => s + Math.max(0, l.position.balance), 0),
    principalOutstanding: active.reduce((s, l) => s + Math.max(0, l.position.principalOutstanding), 0),
    dueThisMonth: active.reduce((s, l) => s + l.position.amountDueThisMonth, 0),
    scheduledThisMonth: thisMonth.scheduled,
    collectedThisMonth: thisMonth.principal + thisMonth.interest,
    overdueAmount: active.reduce((s, l) => s + l.position.overdueAmount, 0),
    overdueLoans: active.filter((l) => l.position.overdueInstallments > 0).length,
    dueSoonLoans: active.filter((l) => l.position.dueState === "DUE_SOON" || l.position.dueState === "DUE_TODAY").length,
  };
  const [lastImport] = await query<{ importCode: string; periodYear: number; periodMonth: number; committedAt: string }[]>(
    "SELECT importCode, periodYear, periodMonth, DATE_FORMAT(committedAt, '%Y-%m-%dT%H:%i:%s') AS committedAt FROM loan_excel_imports WHERE status = 'COMMITTED' ORDER BY committedAt DESC LIMIT 1",
  ).catch(() => []);

  const start = (filters.page - 1) * filters.pageSize;
  return {
    today,
    kpis,
    lastImport: lastImport ?? null,
    charts: {
      monthly,
      locations: [...byLocation.values()].map((r) => ({ location: r.location, employees: r.employees.size, outstanding: r.outstanding, overdue: r.overdue, recovered: r.recovered })),
      states: stateCounts,
    },
    total: employees.length,
    page: filters.page,
    pageSize: filters.pageSize,
    employees: employees.slice(start, start + filters.pageSize),
  };
}

/** Full loan profile of one employee: every loan, schedule, month-wise history and transactions. */
export async function employeeLoanProfile(user: SessionUser, employeeId: number) {
  await assertEmployeeVisible(user, employeeId);
  const settings = await loadLoanSettings();
  const today = todayIst();
  const employee = (await loadEmployeeInfo([employeeId])).get(employeeId);
  if (!employee) throw new HttpError(404, "Employee not found");
  const loans = await query<{ id: number; reference: string; category: string; purpose: string; status: string; principal: number | string; tenure: number; monthlyInstallment: number | string; interestRate: number | string | null; interestMethod: string | null; applicationDate: string; disbursementDate: string | null; firstRepaymentDate: string | null; expectedCompletionDate: string | null; actualCompletionDate: string | null; remarks: string | null }[]>(
    `SELECT id, reference, category, purpose, status, principal, tenure, monthlyInstallment, interestRate, interestMethod,
            DATE_FORMAT(applicationDate, '%Y-%m-%d') AS applicationDate, DATE_FORMAT(disbursementDate, '%Y-%m-%d') AS disbursementDate,
            DATE_FORMAT(firstRepaymentDate, '%Y-%m-%d') AS firstRepaymentDate, DATE_FORMAT(expectedCompletionDate, '%Y-%m-%d') AS expectedCompletionDate,
            DATE_FORMAT(actualCompletionDate, '%Y-%m-%d') AS actualCompletionDate, remarks
       FROM loans WHERE employeeId = ? ORDER BY COALESCE(disbursementDate, applicationDate) DESC, id DESC`,
    [employeeId],
  );
  const states = await loadLoanStates(loans.map((l) => l.id));
  const ids = loans.map((l) => l.id);
  const records = ids.length
    ? await query<Record<string, unknown>[]>(
        `SELECT rr.id, rr.loanId, rr.periodYear, rr.periodMonth, rr.scheduledAmount, rr.arrearsBefore, rr.principalRecovered, rr.interestRecovered,
                rr.totalRecovered, rr.shortfall, rr.advanceAmount, rr.principalOutstandingAfter, rr.outstandingAfter, rr.status, rr.allocation,
                rr.source, DATE_FORMAT(rr.recoveryDate, '%Y-%m-%d') AS recoveryDate, rr.remarks, rr.repaymentId,
                DATE_FORMAT(rr.reversedAt, '%Y-%m-%dT%H:%i:%s') AS reversedAt, rr.reversalReason, i.importCode
           FROM loan_recovery_records rr LEFT JOIN loan_excel_imports i ON i.id = rr.importId
          WHERE rr.loanId IN (?) ORDER BY rr.periodYear DESC, rr.periodMonth DESC, rr.id DESC`,
        [ids],
      )
    : [];
  const transactions = ids.length
    ? await query<Record<string, unknown>[]>(
        `SELECT r.id, r.loanId, r.amount, DATE_FORMAT(r.paymentDate, '%Y-%m-%d') AS paymentDate, r.reference, r.paymentMode, r.remarks,
                COALESCE(SUM(a.principal), 0) AS principal, COALESCE(SUM(a.interest), 0) AS interest,
                DATE_FORMAT(r.reversedAt, '%Y-%m-%dT%H:%i:%s') AS reversedAt, r.reversalReason, u.name AS recordedBy
           FROM loan_repayments r LEFT JOIN loan_allocations a ON a.repaymentId = r.id LEFT JOIN users u ON u.id = r.createdById
          WHERE r.loanId IN (?) GROUP BY r.id ORDER BY r.paymentDate DESC, r.id DESC`,
        [ids],
      )
    : [];
  const numeric = (row: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && !/date|reference|Code|remarks|period/i.test(k) ? Number(v) : v]));

  return {
    today,
    employee,
    loans: loans.map((l) => {
      const state = states.get(l.id);
      const position = state
        ? loanPosition({
            principal: state.principal,
            emi: state.emi,
            schedule: state.schedule,
            allocations: state.allocations,
            today,
            graceDays: settings.overdueGraceDays,
            reminderDays: settings.reminderDaysBefore,
            closed: l.status === "CLOSED",
          })
        : null;
      const loanRecords = records.filter((r) => r.loanId === l.id).map(numeric);
      return {
        ...l,
        principal: num(l.principal),
        monthlyInstallment: num(l.monthlyInstallment),
        interestRate: l.interestRate === null ? null : Number(l.interestRate),
        lastRecoveryDate: state?.repayments.at(-1)?.paymentDate ?? null,
        position,
        colour: position ? dueStateColour(l.status === "ACTIVE" || l.status === "CLOSED" ? position.dueState : "NOT_STARTED") : "grey",
        monthly: monthWiseHistory(state, loanRecords, today),
        records: loanRecords,
        transactions: transactions.filter((t) => t.loanId === l.id).map(numeric),
      };
    }),
  };
}

/** One line per month from the first installment to today: scheduled vs. received. */
function monthWiseHistory(state: LoanState | undefined, records: Record<string, unknown>[], today: string) {
  if (!state || !state.schedule.length) return [];
  const first = [state.schedule[0].dueDate.slice(0, 7), state.repayments[0]?.paymentDate.slice(0, 7) ?? "9999"].sort()[0];
  const lastActivity = [state.schedule.at(-1)!.dueDate.slice(0, 7), state.repayments.at(-1)?.paymentDate.slice(0, 7) ?? "0000"].sort().at(-1)!;
  const last = [lastActivity, today.slice(0, 7)].sort()[0];
  const out: Record<string, unknown>[] = [];
  let [y, m] = first.split("-").map(Number);
  let balance = state.schedule.reduce((s, i) => s + i.due, 0);
  let guard = 0;
  while (periodKey(y, m) <= last && guard++ < 700) {
    const key = periodKey(y, m);
    const due = state.schedule.filter((i) => i.dueDate.slice(0, 7) === key).reduce((s, i) => s + i.due, 0);
    const paid = state.repayments.filter((r) => r.paymentDate.slice(0, 7) === key).reduce((s, r) => s + r.amount, 0);
    balance -= paid;
    const live = records.filter((r) => num(r.periodYear) === y && num(r.periodMonth) === m && !r.reversedAt);
    out.push({
      period: key,
      label: monthLabel(y, m),
      scheduled: due,
      received: paid,
      principal: live.reduce((s, r) => s + num(r.principalRecovered), 0),
      interest: live.reduce((s, r) => s + num(r.interestRecovered), 0),
      balanceAfter: Math.max(0, balance),
      status: live[0]?.status ?? (paid > 0 ? (paid >= due ? "PAID" : "PARTIAL") : due > 0 && key < today.slice(0, 7) ? "MISSED" : due > 0 ? "DUE" : "NO_DUE"),
      source: live[0]?.source ?? (paid > 0 ? "MANUAL" : null),
    });
    ({ year: y, month: m } = addMonthsToPeriod(y, m, 1));
  }
  return out.reverse();
}

export const BUCKETS = ["DUE_TODAY", "UPCOMING", "DUE_THIS_MONTH", "OVERDUE", "PARTIAL", "FULLY_RECOVERED", "COMPLETED"] as const;
export type Bucket = (typeof BUCKETS)[number];

/** Due-date tracking buckets with exact overdue days and pending amounts. */
export async function scheduleBuckets(user: SessionUser, filters: PortfolioFilters & { bucket: Bucket; upcomingDays?: number }) {
  const settings = await loadLoanSettings();
  const today = todayIst();
  const month = today.slice(0, 7);
  const { loans, states } = await loadPortfolio(user, filters, settings, today);
  const horizon = filters.upcomingDays ?? 30;
  const rows: Record<string, Record<string, unknown>[]> = Object.fromEntries(BUCKETS.map((b) => [b, []]));
  for (const loan of loans) {
    const state = states.get(loan.loanId)!;
    const full = loanPosition({
      principal: state.principal, emi: state.emi, schedule: state.schedule, allocations: state.allocations, today,
      graceDays: settings.overdueGraceDays, reminderDays: settings.reminderDaysBefore, closed: loan.status === "CLOSED",
    });
    const base = {
      loanId: loan.loanId,
      reference: loan.reference,
      employee: loan.employee,
      principal: loan.position.principal,
      emi: loan.position.emi,
      totalRecovered: loan.position.totalRecovered,
      balance: Math.max(0, loan.position.balance),
      dueState: loan.position.dueState,
      colour: loan.colour,
      lastRecoveryDate: loan.lastRecoveryDate,
    };
    if (loan.status === "CLOSED") {
      rows.COMPLETED.push({ ...base, dueDate: loan.position.expectedClosingDate, completedOn: loan.actualCompletionDate ?? loan.lastRecoveryDate, amountDue: 0, colour: "grey" });
      continue;
    }
    const pending = full.installments.filter((i) => i.remaining > 0);
    const overdue = pending.filter((i) => i.overdue);
    if (overdue.length) {
      rows.OVERDUE.push({
        ...base,
        dueDate: overdue[0].dueDate,
        overdueDays: daysBetween(overdue[0].dueDate, today),
        overdueInstallments: overdue.length,
        amountDue: overdue.reduce((s, i) => s + i.remaining, 0),
        colour: "red",
      });
    }
    const next = pending.find((i) => !i.overdue);
    if (next && next.dueDate === today) rows.DUE_TODAY.push({ ...base, dueDate: next.dueDate, installment: next.number, amountDue: next.remaining, colour: "orange" });
    else if (next && next.dueDate > today && daysBetween(today, next.dueDate) <= horizon) {
      const days = daysBetween(today, next.dueDate);
      rows.UPCOMING.push({ ...base, dueDate: next.dueDate, daysLeft: days, installment: next.number, amountDue: next.remaining, colour: days <= settings.reminderDaysBefore ? "orange" : "blue" });
    }
    const thisMonth = full.installments.filter((i) => i.dueDate.slice(0, 7) === month);
    const dueNow = thisMonth.filter((i) => i.remaining > 0);
    if (dueNow.length) {
      rows.DUE_THIS_MONTH.push({
        ...base,
        dueDate: dueNow[0].dueDate,
        amountDue: dueNow.reduce((s, i) => s + i.remaining, 0),
        paidThisMonth: thisMonth.reduce((s, i) => s + i.paid, 0),
        colour: dueNow.some((i) => i.overdue) ? "red" : dueNow[0].dueDate <= today ? "orange" : "blue",
      });
    } else if (thisMonth.length) {
      rows.FULLY_RECOVERED.push({ ...base, dueDate: thisMonth[0].dueDate, amountDue: 0, paidThisMonth: thisMonth.reduce((s, i) => s + i.paid, 0), colour: "green" });
    }
    const partial = pending.find((i) => i.status === "PARTIAL");
    if (partial) {
      rows.PARTIAL.push({
        ...base,
        dueDate: partial.dueDate,
        installment: partial.number,
        paid: partial.paid,
        amountDue: partial.remaining,
        overdueDays: partial.overdueDays,
        colour: partial.overdue ? "red" : "orange",
      });
    }
  }
  const sortBy: Record<Bucket, (a: Record<string, unknown>, b: Record<string, unknown>) => number> = {
    DUE_TODAY: (a, b) => num(b.amountDue) - num(a.amountDue),
    UPCOMING: (a, b) => String(a.dueDate).localeCompare(String(b.dueDate)),
    DUE_THIS_MONTH: (a, b) => String(a.dueDate).localeCompare(String(b.dueDate)),
    OVERDUE: (a, b) => num(b.overdueDays) - num(a.overdueDays),
    PARTIAL: (a, b) => num(b.amountDue) - num(a.amountDue),
    FULLY_RECOVERED: (a, b) => String((a.employee as EmployeeInfo).fullName).localeCompare(String((b.employee as EmployeeInfo).fullName)),
    COMPLETED: (a, b) => String(b.completedOn ?? "").localeCompare(String(a.completedOn ?? "")),
  };
  const counts = Object.fromEntries(BUCKETS.map((b) => [b, rows[b].length])) as Record<Bucket, number>;
  const totals = Object.fromEntries(BUCKETS.map((b) => [b, rows[b].reduce((s, r) => s + num(r.amountDue), 0)])) as Record<Bucket, number>;
  return { today, bucket: filters.bucket, counts, totals, rows: rows[filters.bucket].sort(sortBy[filters.bucket]) };
}

/** Recovery records of one month with a summary (scheduled vs. recovered). */
export async function recoveriesForPeriod(user: SessionUser, filters: PortfolioFilters & { year: number; month: number; status?: string | null }) {
  const scope = employeeScopeSql(user, "e");
  const where = [scope.sql, "rr.periodYear = ?", "rr.periodMonth = ?", "rr.reversedAt IS NULL"];
  const params: unknown[] = [...scope.params, filters.year, filters.month];
  if (filters.locationId) {
    where.push("e.locationId = ?");
    params.push(filters.locationId);
  }
  if (filters.departmentId) {
    where.push("e.departmentId = ?");
    params.push(filters.departmentId);
  }
  if (filters.status) {
    where.push("rr.status = ?");
    params.push(filters.status);
  }
  if (filters.q?.trim()) {
    const like = `%${filters.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(e.employeeCode LIKE ? OR e.fullName LIKE ? OR e.mobile LIKE ?)");
    params.push(like, like, like);
  }
  const rows = await query<Record<string, unknown>[]>(
    `SELECT rr.id, rr.loanId, rr.employeeId, l.reference, l.principal AS loanAmount, l.monthlyInstallment AS emi, rr.scheduledAmount, rr.arrearsBefore,
            rr.principalRecovered, rr.interestRecovered, rr.totalRecovered, rr.shortfall, rr.advanceAmount, rr.principalOutstandingAfter,
            rr.outstandingAfter, rr.status, rr.allocation, rr.source, DATE_FORMAT(rr.recoveryDate, '%Y-%m-%d') AS recoveryDate, rr.remarks,
            i.importCode, u.name AS recordedBy
       FROM loan_recovery_records rr
       JOIN loans l ON l.id = rr.loanId
       JOIN employees e ON e.id = rr.employeeId
       LEFT JOIN loan_excel_imports i ON i.id = rr.importId
       LEFT JOIN users u ON u.id = rr.createdById
      WHERE ${where.join(" AND ")}
      ORDER BY e.fullName, rr.id`,
    params,
  );
  const employees = await loadEmployeeInfo(rows.map((r) => Number(r.employeeId)));
  const items: Record<string, unknown>[] = rows.map((r) => ({
    ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" && /^-?\d+$/.test(v) && !/date|reference|Code|remarks/i.test(k) ? Number(v) : v])),
    employee: employees.get(Number(r.employeeId)) ?? null,
  }));
  const sum = (key: string) => items.reduce((s, r) => s + num(r[key]), 0);
  const byStatus: Record<string, number> = {};
  for (const r of items) byStatus[String(r.status)] = (byStatus[String(r.status)] ?? 0) + 1;
  return {
    period: periodKey(filters.year, filters.month),
    label: monthLabel(filters.year, filters.month),
    summary: {
      records: items.length,
      scheduled: sum("scheduledAmount"),
      recovered: sum("totalRecovered"),
      principal: sum("principalRecovered"),
      interest: sum("interestRecovered"),
      shortfall: sum("shortfall"),
      advance: sum("advanceAmount"),
      byStatus,
    },
    items,
  };
}

/** Manual recovery entry (cash, bank transfer, …) with the same allocation and status rules as the import. */
export async function recordManualRecovery(
  user: SessionUser,
  input: { loanId: number; total: number | null; principal: number | null; interest: number | null; date: string; paymentMode: string; reference: string | null; remarks: string | null },
  ip?: string | null,
) {
  const today = todayIst();
  const split = input.principal !== null || input.interest !== null ? { principal: input.principal ?? 0, interest: input.interest ?? 0 } : null;
  const total = split ? split.principal + split.interest : (input.total ?? 0);
  if (split && input.total !== null && input.total !== total) throw new HttpError(422, "Total must equal principal + interest");
  if (total <= 0) throw new HttpError(422, "Enter an amount greater than zero");
  const [year, month] = input.date.split("-").map(Number);
  const outcome = await withTransaction(async (conn) => {
    const state = await loadLoanState(input.loanId, conn, true);
    if (!state) throw new HttpError(404, "Loan not found");
    await assertEmployeeVisible(user, state.employeeId, conn);
    const reference = (input.reference?.trim() || `MAN-${Date.now().toString(36).toUpperCase()}`).slice(0, 100);
    const [dup] = await query<{ id: number }[]>("SELECT id FROM loan_repayments WHERE loanId = ? AND reference = ?", [state.id, reference], conn);
    if (dup) throw new HttpError(409, `Reference ${reference} is already recorded for this loan`);
    try {
      const res = await applyRecovery(
        state,
        { period: { year, month }, total, split, recoveryDate: input.date, reference, paymentMode: input.paymentMode, remarks: input.remarks, actorId: user.id, source: "MANUAL", importId: null, importRowId: null, today },
        conn,
      );
      await writeLoanAudit(
        { actor: user, action: "RECOVERY_RECORDED", entityType: "loan_recovery_record", entityId: res.recordId, loanId: state.id, employeeId: state.employeeId, ip, details: { reference, total, split, date: input.date, status: res.status, balance: res.balance } },
        conn,
      );
      return { state, res, reference };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(422, (error as Error).message);
    }
  });
  const employee = (await loadEmployeeInfo([outcome.state.employeeId])).get(outcome.state.employeeId) ?? null;
  const base = { employee, loanId: outcome.state.id, outstanding: outcome.res.balance };
  const events: LoanEvent[] = [
    {
      ...base,
      type: "RECOVERY_RECORDED",
      severity: "INFO",
      title: `Recovery recorded: ${employee?.fullName ?? ""} (${employee?.employeeCode ?? ""})`,
      message: `${rupees(total)} recorded by ${user.name} (${input.paymentMode}, ${outcome.reference}). Balance updated to ${rupees(outcome.res.balance)}.`,
      dedupeKey: `RECOVERY:MANUAL:${outcome.res.recordId}`,
      amountDue: total,
      paymentStatus: outcome.res.status,
    },
  ];
  if (outcome.res.closed) {
    events.push({ ...base, type: "LOAN_COMPLETED", severity: "SUCCESS", title: `Loan completed: ${employee?.fullName ?? ""} (${employee?.employeeCode ?? ""})`, message: `The loan ${outcome.state.reference} is fully recovered.`, dedupeKey: `COMPLETED:${outcome.state.id}`, paymentStatus: "CLOSED", amountDue: 0 });
  } else if (outcome.res.status === "PARTIAL") {
    events.push({ ...base, type: "PARTIAL_RECOVERY", severity: "WARNING", title: `Partial recovery: ${employee?.fullName ?? ""} (${employee?.employeeCode ?? ""})`, message: `${rupees(outcome.res.shortfall)} is still due for ${monthLabel(year, month)}.`, dedupeKey: `PARTIAL:MANUAL:${outcome.res.recordId}`, amountDue: outcome.res.shortfall, paymentStatus: "PARTIAL" });
  }
  await publishLoanEvents(events).catch((error) => console.error("[loans] notification failed", error));
  broadcast("LOAN_UPDATED", { loanId: outcome.state.id, kind: "RECOVERY" });
  broadcast("METRICS_UPDATED", {});
  return { recordId: outcome.res.recordId, repaymentId: outcome.res.repaymentId, status: outcome.res.status, balance: outcome.res.balance, closed: outcome.res.closed };
}

/** Reverses a manual recovery record (imports are reversed as a whole). */
export async function reverseManualRecovery(user: SessionUser, recordId: number, reason: string, ip?: string | null) {
  const clean = reason.trim();
  if (clean.length < 5) throw new HttpError(422, "Enter a reason of at least 5 characters");
  const result = await withTransaction(async (conn) => {
    const [rec] = await query<{ id: number; loanId: number; employeeId: number; source: string; reversedAt: string | null; createdAt: string }[]>(
      "SELECT id, loanId, employeeId, source, reversedAt, DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f') AS createdAt FROM loan_recovery_records WHERE id = ? FOR UPDATE",
      [recordId],
      conn,
    );
    if (!rec) throw new HttpError(404, "Recovery record not found");
    await assertEmployeeVisible(user, rec.employeeId, conn);
    if (rec.source !== "MANUAL") throw new HttpError(409, "Imported recoveries are corrected by reversing their import");
    if (rec.reversedAt) throw new HttpError(409, "This recovery is already reversed");
    const { reverseRecoveryRecord } = await import("./ledger");
    await reverseRecoveryRecord(conn, recordId, user.id, clean);
    await writeLoanAudit({ actor: user, action: "RECOVERY_REVERSED", entityType: "loan_recovery_record", entityId: recordId, loanId: rec.loanId, employeeId: rec.employeeId, ip, details: { reason: clean } }, conn);
    return rec;
  });
  const state = (await loadLoanStates([result.loanId])).get(result.loanId);
  const employee = (await loadEmployeeInfo([result.employeeId])).get(result.employeeId) ?? null;
  if (state && employee) {
    const pos = loanPosition({ principal: state.principal, emi: state.emi, schedule: state.schedule, allocations: state.allocations, today: todayIst() });
    await publishLoanEvents([
      {
        type: "BALANCE_UPDATED",
        severity: "INFO",
        title: `Balance updated: ${employee.fullName} (${employee.employeeCode})`,
        message: `A manual recovery was reversed by ${user.name}: ${clean}. Outstanding balance is now ${rupees(pos.balance)}.`,
        dedupeKey: `BALANCE:MANUAL_REVERSE:${recordId}`,
        employee,
        loanId: state.id,
        outstanding: pos.balance,
        amountDue: pos.amountDueThisMonth,
        dueDate: pos.nextDueDate,
        paymentStatus: pos.dueState,
      },
    ]).catch((error) => console.error("[loans] notification failed", error));
  }
  broadcast("LOAN_UPDATED", { loanId: result.loanId, kind: "RECOVERY_REVERSED" });
  return { reversed: true };
}

/** Locations and departments the user may filter by. */
export async function filterOptions(user: SessionUser) {
  const locations = await query<{ id: number; code: string; name: string }[]>(
    user.scopeLocationIds.length ? "SELECT id, code, name FROM locations WHERE id IN (?) ORDER BY name" : "SELECT id, code, name FROM locations WHERE isActive = 1 ORDER BY name",
    user.scopeLocationIds.length ? [user.scopeLocationIds] : [],
  );
  const departments = await query<{ id: number; name: string }[]>("SELECT id, name FROM departments ORDER BY name");
  return { locations, departments };
}
