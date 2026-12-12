/**
 * Ledger writes for the recovery system. Every function takes the caller's
 * transaction connection, so a whole Excel import (or a manual recovery)
 * commits or rolls back as one unit.
 *
 * The ledger is the existing one: loans, loan_installments, loan_repayments,
 * loan_allocations and loan_audit_events. loan_recovery_records adds the
 * month-wise view on top and never replaces those rows.
 */
import { randomUUID } from "node:crypto";
import { query, execute } from "../../../database/connection";
import { principalSchedule, type Allocation, type Installment } from "../accounting";
import { allocateRecovery, classifyPeriod, lastDayOfPeriod, loanPosition, rescheduleForEmi, type RecoveryStatus } from "./engine";
import { num, type Executor } from "./common";

export type LoanState = {
  id: number;
  reference: string;
  employeeId: number;
  status: string;
  principal: number;
  emi: number;
  tenure: number;
  interestMethod: string;
  disbursementDate: string | null;
  createdAt: string;
  schedule: Installment[];
  installmentIds: Map<number, number>;
  allocations: Allocation[];
  repayments: { id: number; amount: number; paymentDate: string; reference: string; createdAt: string; recordSource: string | null; importId: number | null }[];
  /** True for a loan that exists only in a preview (not written). */
  virtual?: boolean;
};

type LoanRow = {
  id: number;
  reference: string;
  employeeId: number;
  status: string;
  principal: number | string;
  monthlyInstallment: number | string;
  tenure: number;
  interestMethod: string | null;
  disbursementDate: string | null;
  createdAt: string;
};

const LOAN_COLUMNS =
  "l.id, l.reference, l.employeeId, l.status, l.principal, l.monthlyInstallment, l.tenure, l.interestMethod, DATE_FORMAT(l.disbursementDate, '%Y-%m-%d') AS disbursementDate, DATE_FORMAT(l.createdAt, '%Y-%m-%d %H:%i:%s.%f') AS createdAt";

/** Loads full ledger state for many loans (read-only, no locks). */
export async function loadLoanStates(loanIds: number[], conn?: Executor, lock = false): Promise<Map<number, LoanState>> {
  const out = new Map<number, LoanState>();
  const ids = [...new Set(loanIds)].filter((id) => Number.isInteger(id) && id > 0);
  if (!ids.length) return out;
  const loans = await query<LoanRow[]>(`SELECT ${LOAN_COLUMNS} FROM loans l WHERE l.id IN (?) ORDER BY l.id${lock ? " FOR UPDATE" : ""}`, [ids], conn);
  for (const l of loans) {
    out.set(l.id, {
      id: l.id,
      reference: l.reference,
      employeeId: l.employeeId,
      status: l.status,
      principal: num(l.principal),
      emi: num(l.monthlyInstallment),
      tenure: l.tenure,
      interestMethod: l.interestMethod ?? "ZERO_INTEREST",
      disbursementDate: l.disbursementDate,
      createdAt: l.createdAt,
      schedule: [],
      installmentIds: new Map(),
      allocations: [],
      repayments: [],
    });
  }
  if (!out.size) return out;
  const found = [...out.keys()];
  const installments = await query<{ id: number; loanId: number; number: number; dueDate: string; principal: number | string; interest: number | string }[]>(
    "SELECT id, loanId, number, DATE_FORMAT(dueDate, '%Y-%m-%d') AS dueDate, principal, interest FROM loan_installments WHERE loanId IN (?) ORDER BY loanId, number",
    [found],
    conn,
  );
  for (const i of installments) {
    const state = out.get(i.loanId)!;
    const principal = num(i.principal);
    const interest = num(i.interest);
    state.schedule.push({ number: i.number, dueDate: i.dueDate, principal, interest, due: principal + interest });
    state.installmentIds.set(i.number, i.id);
  }
  const allocations = await query<{ loanId: number; number: number; principal: number | string; interest: number | string }[]>(
    `SELECT r.loanId, i.number, a.principal, a.interest
       FROM loan_allocations a
       JOIN loan_repayments r ON r.id = a.repaymentId
       JOIN loan_installments i ON i.id = a.installmentId
      WHERE r.loanId IN (?) AND r.reversedAt IS NULL`,
    [found],
    conn,
  );
  for (const a of allocations) {
    const principal = num(a.principal);
    const interest = num(a.interest);
    out.get(a.loanId)!.allocations.push({ installment: a.number, principal, interest, amount: principal + interest });
  }
  const repayments = await query<
    { id: number; loanId: number; amount: number | string; paymentDate: string; reference: string; createdAt: string; source: string | null; importId: number | null }[]
  >(
    `SELECT r.id, r.loanId, r.amount, DATE_FORMAT(r.paymentDate, '%Y-%m-%d') AS paymentDate, r.reference,
            DATE_FORMAT(r.createdAt, '%Y-%m-%d %H:%i:%s.%f') AS createdAt, rr.source, rr.importId
       FROM loan_repayments r
       LEFT JOIN loan_recovery_records rr ON rr.repaymentId = r.id AND rr.reversedAt IS NULL
      WHERE r.loanId IN (?) AND r.reversedAt IS NULL
      ORDER BY r.paymentDate, r.id`,
    [found],
    conn,
  );
  for (const r of repayments) {
    out.get(r.loanId)!.repayments.push({
      id: r.id,
      amount: num(r.amount),
      paymentDate: r.paymentDate,
      reference: r.reference,
      createdAt: r.createdAt,
      recordSource: r.source,
      importId: r.importId,
    });
  }
  return out;
}

export async function loadLoanState(loanId: number, conn: Executor, lock = true): Promise<LoanState | null> {
  return (await loadLoanStates([loanId], conn, lock)).get(loanId) ?? null;
}

export function cloneState(state: LoanState): LoanState {
  return {
    ...state,
    schedule: state.schedule.map((s) => ({ ...s })),
    installmentIds: new Map(state.installmentIds),
    allocations: state.allocations.map((a) => ({ ...a })),
    repayments: state.repayments.map((r) => ({ ...r })),
  };
}

/** Builds the schedule of a new interest-free loan: `emi` per month from `firstDueDate`, last installment takes the remainder. */
export function newLoanSchedule(principal: number, emi: number | null, tenure: number | null, firstDueDate: string): Installment[] {
  if (!Number.isSafeInteger(principal) || principal <= 0) throw new Error("Loan amount must be greater than zero");
  if (emi !== null && emi > principal) throw new Error("EMI cannot be more than the loan amount");
  if (emi === null && tenure === null) throw new Error("Provide EMI or tenure to create a loan");
  const months = tenure ?? Math.ceil(principal / emi!);
  if (months > 600) throw new Error("EMI is too small for the loan amount (more than 600 months)");
  if (emi === null) return principalSchedule(principal, months, firstDueDate);
  if (emi <= 0) throw new Error("EMI must be greater than zero");
  if (tenure !== null && emi * (tenure - 1) >= principal) {
    throw new Error(`EMI × tenure does not fit the loan amount (the loan would be repaid before month ${tenure})`);
  }
  return principalSchedule(principal, months, firstDueDate, emi);
}

let virtualLoanSeq = 0;

/** Creates an approved, disbursed, interest-free loan from an imported row. */
export async function createImportedLoan(
  conn: Executor,
  input: {
    employeeId: number;
    actorId: number;
    principal: number;
    emi: number | null;
    tenure: number | null;
    disbursementDate: string;
    firstDueDate: string;
    remarks: string | null;
    importCode: string;
  },
): Promise<LoanState> {
  const schedule = newLoanSchedule(input.principal, input.emi, input.tenure, input.firstDueDate);
  const reference = `LN-${randomUUID()}`;
  const emi = schedule[0].due;
  const result = await execute(
    `INSERT INTO loans (reference, employeeId, category, purpose, principal, status, applicationDate, disbursementDate,
                        firstRepaymentDate, tenure, monthlyInstallment, createdById, approvedById, approvedAt, remarks,
                        interestRate, interestMethod, totalInterest, totalRepayment, expectedCompletionDate, updatedAt)
     VALUES (?, ?, 'PERSONAL', ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'ZERO_INTEREST', 0, ?, ?, CURRENT_TIMESTAMP(3))`,
    [
      reference,
      input.employeeId,
      `Imported from monthly loan recovery sheet (${input.importCode})`,
      input.principal,
      input.disbursementDate,
      input.disbursementDate,
      input.firstDueDate,
      schedule.length,
      emi,
      input.actorId,
      input.actorId,
      `${input.disbursementDate} 00:00:00.000`,
      input.remarks,
      input.principal,
      schedule.at(-1)!.dueDate,
    ],
    conn,
  );
  const loanId = result.insertId;
  await execute(
    "INSERT INTO loan_installments (loanId, number, dueDate, principal, interest) VALUES ?",
    [schedule.map((s) => [loanId, s.number, s.dueDate, s.principal, s.interest])],
    conn,
  );
  await execute(
    "INSERT INTO loan_audit_events (loanId, actorId, action, details) VALUES (?, ?, 'IMPORTED', ?)",
    [loanId, input.actorId, JSON.stringify({ source: "Monthly recovery import", importCode: input.importCode, principalPaise: input.principal, emiPaise: emi, tenure: schedule.length })],
    conn,
  );
  const state = await loadLoanState(loanId, conn, true);
  if (!state) throw new Error("Loan could not be created");
  return state;
}

const generatedColumnCache = new Map<string, boolean>();

export async function isGeneratedColumn(table: string, column: string, conn?: Executor): Promise<boolean> {
  const key = `${table}.${column}`;
  const cached = generatedColumnCache.get(key);
  if (cached !== undefined) return cached;
  try {
    const rows = await query<{ extra: string | null }[]>(
      `SELECT EXTRA AS extra FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
      [table, column],
      conn,
    );
    const result = Boolean(rows[0]?.extra && rows[0].extra.toUpperCase().includes("GENERATED"));
    generatedColumnCache.set(key, result);
    return result;
  } catch {
    generatedColumnCache.set(key, false);
    return false;
  }
}

export async function isImportKeyGenerated(conn?: Executor): Promise<boolean> {
  return isGeneratedColumn("loan_recovery_records", "importKey", conn);
}

/** In-memory loan used while previewing rows that would create a loan. */
export function virtualLoan(input: { employeeId: number; principal: number; emi: number | null; tenure: number | null; disbursementDate: string; firstDueDate: string }): LoanState {
  const schedule = newLoanSchedule(input.principal, input.emi, input.tenure, input.firstDueDate);
  return {
    id: -++virtualLoanSeq,
    reference: "(new loan)",
    employeeId: input.employeeId,
    status: "ACTIVE",
    principal: input.principal,
    emi: schedule[0].due,
    tenure: schedule.length,
    interestMethod: "ZERO_INTEREST",
    disbursementDate: input.disbursementDate,
    createdAt: new Date().toISOString(),
    schedule,
    installmentIds: new Map(),
    allocations: [],
    repayments: [],
    virtual: true,
  };
}

export type RecoveryInput = {
  period: { year: number; month: number };
  total: number;
  split: { principal: number; interest: number } | null;
  recoveryDate: string;
  reference: string;
  paymentMode: string | null;
  remarks: string | null;
  actorId: number;
  source: "EXCEL_IMPORT" | "MANUAL" | "OPENING";
  importId: number | null;
  importRowId: number | null;
  today: string;
};

export type RecoveryOutcome = {
  recordId: number | null;
  repaymentId: number | null;
  status: RecoveryStatus;
  scheduledAmount: number;
  arrearsBefore: number;
  shortfall: number;
  advanceAmount: number;
  principalRecovered: number;
  interestRecovered: number;
  principalOutstanding: number;
  balance: number;
  closed: boolean;
  allocations: Allocation[];
};

/**
 * Applies one recovery to `state` (mutated) and, when `conn` is given, writes it.
 * Throws a plain Error with a user-facing message when the recovery is not allowed.
 */
export async function applyRecovery(state: LoanState, input: RecoveryInput, conn: Executor | null): Promise<RecoveryOutcome> {
  if (input.total > 0 && state.status !== "ACTIVE") throw new Error(`Loan is ${state.status}; only active loans accept recoveries`);
  if (state.disbursementDate && input.recoveryDate < state.disbursementDate) {
    throw new Error(`Recovery date ${input.recoveryDate} is before the disbursement date ${state.disbursementDate}`);
  }
  if (input.recoveryDate > input.today) throw new Error(`Recovery date ${input.recoveryDate} is in the future`);

  const previous = state.allocations.map((a) => ({ ...a }));
  const allocations =
    input.total === 0 ? [] : allocateRecovery(state.schedule, previous, input.split ? input.split : { total: input.total });
  const cls = classifyPeriod(state.schedule, previous, allocations, input.period);
  state.allocations.push(...allocations);
  const position = loanPosition({ principal: state.principal, emi: state.emi, schedule: state.schedule, allocations: state.allocations, today: input.today });
  const closed = position.balance <= 0;
  const principalRecovered = allocations.reduce((s, a) => s + a.principal, 0);
  const interestRecovered = allocations.reduce((s, a) => s + a.interest, 0);

  let repaymentId: number | null = null;
  let recordId: number | null = null;
  if (conn) {
    if (input.total > 0) {
      const rep = await execute(
        "INSERT INTO loan_repayments (loanId, amount, paymentDate, reference, remarks, createdById, paymentMode) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [state.id, input.total, input.recoveryDate, input.reference.slice(0, 100), input.remarks, input.actorId, input.paymentMode],
        conn,
      );
      repaymentId = rep.insertId;
      await execute(
        "INSERT INTO loan_allocations (repaymentId, installmentId, principal, interest) VALUES ?",
        [allocations.map((a) => [repaymentId, state.installmentIds.get(a.installment), a.principal, a.interest])],
        conn,
      );
      await execute(
        "INSERT INTO loan_audit_events (loanId, actorId, action, details) VALUES (?, ?, 'REPAYMENT', ?)",
        [state.id, input.actorId, JSON.stringify({ repaymentId, amountPaise: input.total, principalPaise: principalRecovered, interestPaise: interestRecovered, outstandingPaise: position.balance, source: input.source })],
        conn,
      );
    }
    const generatedKey = await isImportKeyGenerated(conn);
    const importKey = input.source === "EXCEL_IMPORT" ? `${state.id}-${input.period.year}-${input.period.month}` : null;
    const baseCols = `loanId, employeeId, periodYear, periodMonth, scheduledAmount, arrearsBefore, principalRecovered, interestRecovered,
          totalRecovered, shortfall, advanceAmount, principalOutstandingAfter, outstandingAfter, status, allocation, source,
          importId, importRowId, repaymentId, recoveryDate, remarks, createdById`;
    const baseParams = [
      state.id, state.employeeId, input.period.year, input.period.month, cls.scheduledAmount, cls.arrearsBefore,
      principalRecovered, interestRecovered, input.total, cls.shortfall, cls.advanceAmount, position.principalOutstanding,
      position.balance, cls.status, input.split ? "EXPLICIT" : "SCHEDULE", input.source, input.importId, input.importRowId,
      repaymentId, input.recoveryDate, input.remarks, input.actorId,
    ];
    const rec = await execute(
      generatedKey
        ? `INSERT INTO loan_recovery_records (${baseCols}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        : `INSERT INTO loan_recovery_records (${baseCols}, importKey) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      generatedKey ? baseParams : [...baseParams, importKey],
      conn,
    );
    recordId = rec.insertId;
    if (closed && state.status === "ACTIVE") {
      await execute("UPDATE loans SET status = 'CLOSED', actualCompletionDate = ?, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ?", [input.recoveryDate, state.id], conn);
    }
  }
  if (closed) state.status = "CLOSED";
  if (input.total > 0) {
    state.repayments.push({
      id: repaymentId ?? -1,
      amount: input.total,
      paymentDate: input.recoveryDate,
      reference: input.reference,
      createdAt: new Date().toISOString(),
      recordSource: input.source,
      importId: input.importId,
    });
  }

  return {
    recordId,
    repaymentId,
    status: cls.status,
    scheduledAmount: cls.scheduledAmount,
    arrearsBefore: cls.arrearsBefore,
    shortfall: cls.shortfall,
    advanceAmount: cls.advanceAmount,
    principalRecovered,
    interestRecovered,
    principalOutstanding: position.principalOutstanding,
    balance: position.balance,
    closed,
    allocations,
  };
}

/** Reverses one recovery record and its repayment (history is kept, flagged as reversed). */
export async function reverseRecoveryRecord(conn: Executor, recordId: number, actorId: number, reason: string): Promise<{ loanId: number; repaymentId: number | null }> {
  const [record] = await query<{ id: number; loanId: number; repaymentId: number | null; reversedAt: string | null }[]>(
    "SELECT id, loanId, repaymentId, reversedAt FROM loan_recovery_records WHERE id = ? FOR UPDATE",
    [recordId],
    conn,
  );
  if (!record) throw new Error("Recovery record not found");
  if (record.reversedAt) throw new Error("Recovery record is already reversed");
  const generatedKey = await isImportKeyGenerated(conn);
  await execute(
    generatedKey
      ? "UPDATE loan_recovery_records SET reversedAt = CURRENT_TIMESTAMP(3), reversedById = ?, reversalReason = ? WHERE id = ?"
      : "UPDATE loan_recovery_records SET reversedAt = CURRENT_TIMESTAMP(3), reversedById = ?, reversalReason = ?, importKey = NULL WHERE id = ?",
    [actorId, reason, recordId],
    conn,
  );
  if (record.repaymentId) {
    await execute(
      "UPDATE loan_repayments SET reversedAt = CURRENT_TIMESTAMP(3), reversedById = ?, reversalReason = ? WHERE id = ? AND reversedAt IS NULL",
      [actorId, reason, record.repaymentId],
      conn,
    );
    await execute(
      "INSERT INTO loan_audit_events (loanId, actorId, action, details) VALUES (?, ?, 'REPAYMENT_REVERSED', ?)",
      [record.loanId, actorId, JSON.stringify({ repaymentId: record.repaymentId, recoveryRecordId: recordId, reason })],
      conn,
    );
  }
  await execute(
    "UPDATE loans SET status = 'ACTIVE', actualCompletionDate = NULL, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ? AND status = 'CLOSED'",
    [record.loanId],
    conn,
  );
  return { loanId: record.loanId, repaymentId: record.repaymentId };
}

export type ScheduleSnapshot = { tenure: number; emi: number; expectedCompletionDate: string | null; installments: Installment[] };

/**
 * Changes the EMI of an interest-free loan: untouched future installments are
 * rewritten in place (rows that ever held an allocation are only zeroed, never
 * deleted, so payment history keeps its references). Returns the previous schedule.
 */
export async function rescheduleLoan(state: LoanState, newEmi: number, actorId: number, conn: Executor | null, reason: string): Promise<ScheduleSnapshot> {
  const snapshot: ScheduleSnapshot = {
    tenure: state.tenure,
    emi: state.emi,
    expectedCompletionDate: state.schedule.at(-1)?.dueDate ?? null,
    installments: state.schedule.map((s) => ({ ...s })),
  };
  const { keep, replace } = rescheduleForEmi(state.schedule, state.allocations, newEmi);
  if (!replace.length) throw new Error("No unpaid installments are left to reschedule");
  const next = [...keep, ...replace];
  if (conn) await writeSchedule(conn, state, next, newEmi, actorId, { action: "EMI_RESCHEDULED", reason, previousEmi: snapshot.emi, newEmi });
  state.schedule = next;
  state.emi = newEmi;
  state.tenure = next.length;
  return snapshot;
}

/** Restores a schedule captured by `rescheduleLoan` (used when an import is reversed). */
export async function restoreSchedule(conn: Executor, loanId: number, snapshot: ScheduleSnapshot, actorId: number, reason: string): Promise<void> {
  const state = await loadLoanState(loanId, conn, true);
  if (!state) throw new Error("Loan not found");
  await writeSchedule(conn, state, snapshot.installments, snapshot.emi, actorId, { action: "EMI_RESTORED", reason });
}

async function writeSchedule(conn: Executor, state: LoanState, next: Installment[], emi: number, actorId: number, audit: Record<string, unknown>) {
  const nextNumbers = new Set(next.map((i) => i.number));
  for (const item of next) {
    const id = state.installmentIds.get(item.number);
    if (id) {
      await execute("UPDATE loan_installments SET dueDate = ?, principal = ?, interest = ? WHERE id = ?", [item.dueDate, item.principal, item.interest, id], conn);
    } else {
      const res = await execute("INSERT INTO loan_installments (loanId, number, dueDate, principal, interest) VALUES (?, ?, ?, ?, ?)", [state.id, item.number, item.dueDate, item.principal, item.interest], conn);
      state.installmentIds.set(item.number, res.insertId);
    }
  }
  for (const [number, id] of [...state.installmentIds.entries()]) {
    if (nextNumbers.has(number)) continue;
    const [{ n }] = await query<{ n: number | string }[]>("SELECT COUNT(*) AS n FROM loan_allocations WHERE installmentId = ?", [id], conn);
    if (num(n) === 0) {
      await execute("DELETE FROM loan_installments WHERE id = ?", [id], conn);
      state.installmentIds.delete(number);
    } else {
      // Referenced by reversed payments: keep the row, owe nothing on it.
      await execute("UPDATE loan_installments SET principal = 0, interest = 0 WHERE id = ?", [id], conn);
    }
  }
  const active = next.filter((i) => i.due > 0);
  await execute(
    "UPDATE loans SET monthlyInstallment = ?, tenure = ?, expectedCompletionDate = ?, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ?",
    [emi, active.length, active.at(-1)?.dueDate ?? null, state.id],
    conn,
  );
  await execute(
    "INSERT INTO loan_audit_events (loanId, actorId, action, details) VALUES (?, ?, 'SCHEDULE_EDITED', ?)",
    [state.id, actorId, JSON.stringify({ ...audit, tenure: active.length })],
    conn,
  );
}

/** Live repayments of a loan that fall inside a calendar month. */
export function repaymentsInPeriod(state: LoanState, period: { year: number; month: number }) {
  const start = `${period.year}-${String(period.month).padStart(2, "0")}-01`;
  const end = lastDayOfPeriod(period.year, period.month);
  return state.repayments.filter((r) => r.paymentDate >= start && r.paymentDate <= end);
}
