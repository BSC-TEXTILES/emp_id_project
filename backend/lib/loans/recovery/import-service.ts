/**
 * Monthly Excel import: upload → preview (nothing written to the ledger) →
 * confirm (one database transaction) → optional audited reversal.
 *
 * Safety rules enforced here and by the schema:
 *  - Employee ID is the only matching key; employees are never created or edited.
 *  - The exact same file cannot be committed twice (loan_excel_imports.committedHash is UNIQUE).
 *  - One loan cannot receive two imported recoveries for the same month
 *    (loan_recovery_records.importKey is UNIQUE), and rows already recorded are skipped.
 *  - Rows that were invalid in the preview are never applied, and a commit aborts
 *    completely if any previewed row has become invalid since.
 *  - History is never deleted: reversal flags records and repayments as reversed.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { PoolConnection } from "mysql2/promise";
import { query, execute, withTransaction } from "../../../database/connection";
import type { SessionUser } from "../../auth";
import { HttpError } from "../../http";
import { STORAGE_ROOT } from "../../storage";
import { broadcast } from "../../realtime";
import { employeeInScope } from "../../data-scope";
import {
  applyRecovery,
  cloneState,
  createImportedLoan,
  loadLoanStates,
  repaymentsInPeriod,
  rescheduleLoan,
  isImportKeyGenerated,
  isGeneratedColumn,
  restoreSchedule,
  reverseRecoveryRecord,
  virtualLoan,
  type LoanState,
  type RecoveryOutcome,
  type ScheduleSnapshot,
} from "./ledger";
import { addDays, addMonthsToPeriod, lastDayOfPeriod, periodKey } from "./engine";
import {
  compactEmployeeCode,
  defaultRecoveryDate,
  FIELD_LABELS,
  loadWorkbook,
  parseSheet,
  pickSheet,
  type ColumnMapping,
  type Field,
  type Layout,
  type ParsedRow,
} from "./spreadsheet";
import { loadLoanSettings, monthLabel, num, rupees, todayIst, writeLoanAudit, type LoanSettings } from "./common";
import { loadEmployeeInfo, publishLoanEvents, type EmployeeInfo, type LoanEvent } from "./notifications";

export type RowAction = "RECORD" | "CREATE_LOAN_AND_RECORD" | "CREATE_LOAN" | "MARK_MISSED" | "ALREADY_RECORDED" | "NONE";
export type RowStatus = "VALID" | "WARNING" | "INVALID" | "DUPLICATE" | "APPLIED" | "SKIPPED" | "REVERSED";

export type RowPlan = {
  rowNumber: number;
  employeeId: number | null;
  loanId: number | null;
  loanReference: string | null;
  action: RowAction;
  status: RowStatus;
  errors: string[];
  warnings: string[];
  amountToRecord: number;
  split: { principal: number; interest: number } | null;
  recoveryDate: string | null;
  outcome: Pick<RecoveryOutcome, "status" | "principalRecovered" | "interestRecovered" | "balance" | "principalOutstanding" | "shortfall" | "advanceAmount" | "closed"> | null;
  newLoan: { principal: number; emi: number; tenure: number; disbursementDate: string; firstDueDate: string } | null;
  opening: number;
  emiChange: { from: number; to: number } | null;
  emiSnapshot: ScheduleSnapshot | null;
  supersedeRecordId: number | null;
  recoveryRecordIds: number[];
  createdLoanId: number | null;
};

type EmployeeRow = { id: number; employeeCode: string; fullName: string; mobile: string; statusCode: string; locationId: number | null; departmentId: number | null };

type ExistingImportRecord = { id: number; loanId: number; periodYear: number; periodMonth: number; total: number; principal: number; interest: number; status: string; importCode: string | null };

type ProcessContext = {
  user: SessionUser;
  settings: LoanSettings;
  today: string;
  layout: Layout;
  importId: number | null;
  importCode: string;
  conn: PoolConnection | null; // null = preview (no writes)
  rowIds?: Map<number, number>;
  skipRows?: Set<number>;
};

const normName = (s: string) => s.normalize("NFC").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();
const lastDigits = (s: string) => s.replace(/\D/g, "").slice(-10);

function emptyPlan(row: ParsedRow): RowPlan {
  return {
    rowNumber: row.rowNumber,
    employeeId: null,
    loanId: null,
    loanReference: null,
    action: "NONE",
    status: "INVALID",
    errors: [...row.errors],
    warnings: [...row.warnings],
    amountToRecord: 0,
    split: null,
    recoveryDate: null,
    outcome: null,
    newLoan: null,
    opening: 0,
    emiChange: null,
    emiSnapshot: null,
    supersedeRecordId: null,
    recoveryRecordIds: [],
    createdLoanId: null,
  };
}

/**
 * Validates and (when ctx.conn is set) applies parsed rows against the ledger.
 * Preview and commit share this code path, so the preview is exactly what a commit does.
 */
export async function processRows(rows: ParsedRow[], ctx: ProcessContext): Promise<RowPlan[]> {
  const { conn } = ctx;
  const reader = conn ?? undefined;

  // Employees by code (exact, then separator-insensitive).
  const codes = [...new Set(rows.map((r) => r.employeeCode).filter(Boolean))];
  const compactCodes = [...new Set(codes.map(compactEmployeeCode))];
  const employees = compactCodes.length
    ? await query<EmployeeRow[]>(
        `SELECT id, employeeCode, fullName, mobile, statusCode, locationId, departmentId FROM employees
          WHERE UPPER(employeeCode) IN (?) OR REGEXP_REPLACE(UPPER(employeeCode), '[^A-Z0-9]', '') IN (?)`,
        [codes, compactCodes],
        reader,
      )
    : [];
  const byExact = new Map(employees.map((e) => [e.employeeCode.toUpperCase(), e]));
  const byCompact = new Map<string, EmployeeRow[]>();
  for (const e of employees) {
    const key = compactEmployeeCode(e.employeeCode);
    byCompact.set(key, [...(byCompact.get(key) ?? []), e]);
  }

  // Loans of these employees, locked for the commit.
  const employeeIds = employees.map((e) => e.id);
  const loanRows = employeeIds.length
    ? await query<{ id: number }[]>("SELECT id FROM loans WHERE employeeId IN (?) AND status IN ('ACTIVE', 'CLOSED')", [employeeIds], reader)
    : [];
  const dbStates = await loadLoanStates(loanRows.map((l) => l.id), reader, Boolean(conn));
  const states = new Map<number, LoanState>();
  for (const [id, s] of dbStates) states.set(id, conn ? s : cloneState(s));
  const loansByEmployee = new Map<number, LoanState[]>();
  for (const s of states.values()) loansByEmployee.set(s.employeeId, [...(loansByEmployee.get(s.employeeId) ?? []), s]);

  const existing = new Map<string, ExistingImportRecord>();
  if (states.size) {
    const recs = await query<{ id: number; loanId: number; periodYear: number; periodMonth: number; totalRecovered: number | string; principalRecovered: number | string; interestRecovered: number | string; status: string; importCode: string | null }[]>(
      `SELECT rr.id, rr.loanId, rr.periodYear, rr.periodMonth, rr.totalRecovered, rr.principalRecovered, rr.interestRecovered, rr.status, i.importCode
         FROM loan_recovery_records rr LEFT JOIN loan_excel_imports i ON i.id = rr.importId
        WHERE rr.loanId IN (?) AND rr.reversedAt IS NULL AND rr.source = 'EXCEL_IMPORT'`,
      [[...states.keys()]],
      reader,
    );
    for (const r of recs) {
      existing.set(`${r.loanId}-${r.periodYear}-${r.periodMonth}`, {
        id: r.id, loanId: r.loanId, periodYear: r.periodYear, periodMonth: r.periodMonth,
        total: num(r.totalRecovered), principal: num(r.principalRecovered), interest: num(r.interestRecovered), status: r.status, importCode: r.importCode,
      });
    }
  }

  const created = new Map<string, LoanState>();
  const seen = new Map<string, number>();
  const plans: RowPlan[] = [];

  for (const row of rows) {
    const plan = emptyPlan(row);
    plans.push(plan);
    if (ctx.skipRows?.has(row.rowNumber)) {
      if (!plan.errors.length) plan.errors.push("Skipped: this row was invalid when the import was previewed");
      continue;
    }
    if (plan.errors.length) continue;
    const fail = (message: string) => {
      plan.errors.push(message);
      plan.status = "INVALID";
    };

    // 1. Employee (primary key: Employee ID).
    let employee = byExact.get(row.employeeCode);
    if (!employee) {
      const candidates = byCompact.get(compactEmployeeCode(row.employeeCode)) ?? [];
      if (candidates.length === 1) {
        employee = candidates[0];
        plan.warnings.push(`Employee ID '${row.employeeCode}' matched ${employee.employeeCode}`);
      } else if (candidates.length > 1) {
        fail(`Employee ID '${row.employeeCode}' matches more than one employee; use the exact ID`);
        continue;
      }
    }
    if (!employee || !employeeInScope({ ...ctx.user }, employee)) {
      fail(`Employee ID '${row.employeeCode}' was not found${ctx.user.restricted ? " in the locations you can access" : ""}`);
      continue;
    }
    plan.employeeId = employee.id;
    if (employee.statusCode !== "ACTIVE") plan.warnings.push(`Employee status is ${employee.statusCode}`);
    if (row.employeeName && normName(row.employeeName) !== normName(employee.fullName)) {
      plan.warnings.push(`Name '${row.employeeName}' differs from the employee record (${employee.fullName})`);
    }
    if (row.mobile && lastDigits(row.mobile) && lastDigits(row.mobile) !== lastDigits(employee.mobile)) {
      plan.warnings.push(`Mobile ${row.mobile} differs from the employee record`);
    }

    // 2. Loan.
    const empLoans = [...(loansByEmployee.get(employee.id) ?? [])];
    let state: LoanState | undefined;
    let isNewLoan = false;
    const createdKey = `${employee.id}|${row.loanAmount ?? ""}|${row.loanMonth ?? periodKey(row.period.year, row.period.month)}`;
    if (row.loanReference) {
      state = empLoans.find((l) => l.reference.toUpperCase() === row.loanReference!.toUpperCase());
      if (!state) {
        fail(`Loan reference '${row.loanReference}' does not belong to an active or closed loan of ${employee.employeeCode}`);
        continue;
      }
    } else if (created.has(createdKey)) {
      state = created.get(createdKey);
    } else if (ctx.layout === "EMI_REGISTER") {
      const sameAmount = empLoans.filter((l) => l.principal === row.loanAmount);
      const sameMonth = sameAmount.filter((l) => l.disbursementDate?.slice(0, 7) === row.loanMonth);
      const activeSame = sameAmount.filter((l) => l.status === "ACTIVE");
      state = sameMonth[0] ?? (activeSame.length === 1 ? activeSame[0] : undefined);
    } else {
      const active = empLoans.filter((l) => l.status === "ACTIVE");
      if (row.loanAmount !== null) {
        const same = active.filter((l) => l.principal === row.loanAmount);
        if (same.length === 1) state = same[0];
        else if (same.length > 1) {
          fail("More than one active loan has this loan amount; add the LOAN REF column");
          continue;
        } else if (active.length === 1 && !ctx.settings.allowMultipleActiveLoans) {
          state = active[0];
          plan.warnings.push(`Loan amount ${rupees(row.loanAmount)} differs from the active loan (${rupees(active[0].principal)})`);
        } else if (active.length > 1) {
          fail("The employee has more than one active loan; add the LOAN REF column");
          continue;
        }
      } else if (active.length === 1) state = active[0];
      else if (active.length > 1) {
        fail("The employee has more than one active loan; add the LOAN REF or LOAN AMOUNT column");
        continue;
      } else if ((row.total ?? 0) === 0 && empLoans.some((l) => l.status === "CLOSED")) {
        plan.action = "NONE";
        plan.status = "SKIPPED";
        plan.warnings.push("The employee's loan is already fully recovered; nothing to record");
        continue;
      }
    }

    if (!state) {
      if ((row.total ?? 0) === 0 && ctx.layout === "MONTHLY_RECOVERY" && row.loanAmount === null) {
        fail("No active loan was found for this employee");
        continue;
      }
      if (!ctx.settings.allowNewLoansFromImport) {
        fail("No active loan was found for this employee (creating loans from imports is disabled in Loan Settings)");
        continue;
      }
      if (row.loanAmount === null || row.loanAmount === 0) {
        fail("No active loan was found for this employee. Add LOAN AMOUNT and EMI to create the loan.");
        continue;
      }
      if (row.emi === null && row.tenure === null) {
        fail("No active loan was found. Add EMI (or TENURE) to create the loan.");
        continue;
      }
      const otherActive = empLoans.filter((l) => l.status === "ACTIVE");
      if (otherActive.length && !ctx.settings.allowMultipleActiveLoans) {
        fail(`The employee already has an active loan (${otherActive[0].reference}, ${rupees(otherActive[0].principal)}); add LOAN REF or check LOAN AMOUNT`);
        continue;
      }
      const disbursementDate = row.disbursementDate ?? (row.loanMonth ? `${row.loanMonth}-01` : `${periodKey(row.period.year, row.period.month)}-01`);
      if (disbursementDate > ctx.today) {
        fail(`Disbursement date ${disbursementDate} is in the future`);
        continue;
      }
      const [dy, dm] = disbursementDate.split("-").map(Number);
      const afterDisbursement = addMonthsToPeriod(dy, dm, 1);
      const firstPeriod =
        ctx.layout === "EMI_REGISTER"
          ? periodKey(row.period.year, row.period.month) < periodKey(afterDisbursement.year, afterDisbursement.month)
            ? row.period
            : afterDisbursement
          : row.disbursementDate && row.sheetBalance !== null && row.disbursementDate.slice(0, 7) < periodKey(row.period.year, row.period.month)
            ? afterDisbursement
            : row.period;
      const firstDueDate = lastDayOfPeriod(firstPeriod.year, firstPeriod.month);
      try {
        const input = { employeeId: employee.id, principal: row.loanAmount, emi: row.emi, tenure: row.tenure, disbursementDate, firstDueDate };
        state = conn
          ? await createImportedLoan(conn, { ...input, actorId: ctx.user.id, remarks: row.remarks, importCode: ctx.importCode })
          : virtualLoan(input);
      } catch (error) {
        fail((error as Error).message);
        continue;
      }
      isNewLoan = true;
      created.set(createdKey, state);
      loansByEmployee.set(employee.id, [...empLoans, state]);
      plan.newLoan = { principal: state.principal, emi: state.emi, tenure: state.schedule.length, disbursementDate, firstDueDate };
      plan.createdLoanId = conn ? state.id : null;
    } else if (row.loanAmount !== null && row.loanAmount !== state.principal && !row.loanReference && ctx.layout === "MONTHLY_RECOVERY" && !plan.warnings.some((w) => w.startsWith("Loan amount"))) {
      plan.warnings.push(`Loan amount ${rupees(row.loanAmount)} differs from the loan (${rupees(state.principal)})`);
    }
    plan.loanId = state.virtual ? null : state.id;
    plan.loanReference = state.reference;
    if (row.createOnly) {
      if (isNewLoan) {
        plan.action = "CREATE_LOAN";
        plan.warnings.push("New loan registered; no deduction in this sheet yet");
        plan.status = "WARNING";
      } else {
        plan.action = "NONE";
        plan.status = "SKIPPED";
        plan.warnings.push("Loan already registered; no deduction in this sheet yet");
      }
      continue;
    }

    // 3. Duplicates (same loan + month twice in this file, or already recorded).
    const key = `${state.id}-${row.period.year}-${row.period.month}`;
    if (seen.has(key)) {
      fail(`Duplicate: row ${seen.get(key)} already has ${employee.employeeCode} for ${periodKey(row.period.year, row.period.month)}`);
      continue;
    }
    seen.set(key, row.rowNumber);
    const total = row.total ?? 0;
    let amount = total;
    let split = row.allocation === "EXPLICIT" && row.principal !== null && row.interest !== null ? { principal: row.principal, interest: row.interest } : null;
    const prior = existing.get(key);
    if (prior) {
      const same = prior.total === total && (!split || (prior.principal === split.principal && prior.interest === split.interest));
      if (same) {
        plan.action = "ALREADY_RECORDED";
        plan.status = "DUPLICATE";
        plan.warnings.push(`Already recorded for ${periodKey(row.period.year, row.period.month)} by import ${prior.importCode ?? ""}`.trim());
        continue;
      }
      if (prior.total === 0 && total > 0) {
        plan.supersedeRecordId = prior.id;
        plan.warnings.push(`Replaces the missed-payment entry recorded by ${prior.importCode ?? "an earlier import"}`);
      } else {
        fail(`${periodKey(row.period.year, row.period.month)} was already imported as ${rupees(prior.total)} (${prior.importCode ?? "earlier import"}). Reverse that import first to correct it.`);
        continue;
      }
    } else {
      const manual = repaymentsInPeriod(state, row.period).filter((r) => r.recordSource !== "EXCEL_IMPORT");
      const manualTotal = manual.reduce((s, r) => s + r.amount, 0);
      if (manualTotal > 0) {
        if (manualTotal === total) {
          plan.action = "ALREADY_RECORDED";
          plan.status = "DUPLICATE";
          plan.warnings.push(`${rupees(manualTotal)} is already recorded for this month (${manual.map((r) => r.reference).join(", ")})`);
          continue;
        }
        if (total < manualTotal) {
          fail(`${rupees(manualTotal)} is already recorded for this month, more than the sheet amount ${rupees(total)}`);
          continue;
        }
        amount = total - manualTotal;
        split = null;
        plan.warnings.push(`${rupees(manualTotal)} was already recorded for this month; only the difference ${rupees(amount)} will be recorded`);
      }
    }

    if (state.status === "CLOSED" && amount > 0) {
      fail(`Loan ${state.reference} is already fully recovered`);
      continue;
    }
    if (state.status === "CLOSED") {
      plan.action = "NONE";
      plan.status = "SKIPPED";
      plan.warnings.push("Loan is already fully recovered; nothing to record");
      continue;
    }

    // 4. EMI change.
    if (!isNewLoan && row.emi !== null && row.emi > 0 && row.emi !== state.emi) {
      const interestFree = state.schedule.every((i) => i.interest === 0);
      if (ctx.settings.allowEmiUpdateFromImport && interestFree) {
        plan.emiChange = { from: state.emi, to: row.emi };
        plan.warnings.push(`EMI changes from ${rupees(state.emi)} to ${rupees(row.emi)}; unpaid installments will be rescheduled`);
      } else {
        plan.warnings.push(`EMI ${rupees(row.emi)} differs from the loan EMI ${rupees(state.emi)} and was not changed${interestFree ? " (disabled in Loan Settings)" : " (interest-bearing loan)"}`);
      }
    }

    // 5. Apply (in memory for preview, written for commit).
    let recoveryDate = row.recoveryDate ?? defaultRecoveryDate(row.period, ctx.today);
    if (state.disbursementDate && recoveryDate < state.disbursementDate && !row.recoveryDate) recoveryDate = state.disbursementDate;
    plan.recoveryDate = recoveryDate;
    plan.amountToRecord = amount;
    plan.split = split;
    const rowId = ctx.rowIds?.get(row.rowNumber) ?? null;
    try {
      if (plan.supersedeRecordId && conn) {
        await reverseRecoveryRecord(conn, plan.supersedeRecordId, ctx.user.id, `Superseded by import ${ctx.importCode}`);
        existing.delete(key);
      }
      // Opening balance for a loan brought into the system mid-way (monthly sheet with BALANCE).
      if (isNewLoan && ctx.layout === "MONTHLY_RECOVERY" && row.sheetBalance !== null && row.loanAmount !== null) {
        const opening = row.loanAmount - row.sheetBalance - amount;
        const disbursedEarlier = Boolean(row.disbursementDate && row.disbursementDate.slice(0, 7) < periodKey(row.period.year, row.period.month));
        if (opening > 0 && !disbursedEarlier) {
          plan.warnings.push(
            `BALANCE implies ${rupees(opening)} was recovered before this month; add a DISBURSEMENT DATE before ${monthLabel(row.period.year, row.period.month)} to record it as the opening balance`,
          );
        } else if (opening > 0) {
          const prev = addMonthsToPeriod(row.period.year, row.period.month, -1);
          const openingDate = [addDays(`${periodKey(row.period.year, row.period.month)}-01`, -1), state.disbursementDate ?? ""].sort().at(-1)!;
          const res = await applyRecovery(
            state,
            {
              period: prev, total: opening, split: null, recoveryDate: openingDate, reference: `${ctx.importCode}-OPENING`,
              paymentMode: "OTHER", remarks: `Recovered before this system (opening balance from ${ctx.importCode})`, actorId: ctx.user.id,
              source: "OPENING", importId: ctx.importId, importRowId: rowId, today: ctx.today,
            },
            conn,
          );
          plan.opening = opening;
          if (res.recordId) plan.recoveryRecordIds.push(res.recordId);
          plan.warnings.push(`${rupees(opening)} recovered before this system is recorded as the opening balance`);
        } else if (opening < 0) {
          plan.warnings.push(`BALANCE ${rupees(row.sheetBalance)} is more than LOAN AMOUNT minus this recovery`);
        }
      }
      const outcome = await applyRecovery(
        state,
        {
          period: row.period,
          total: amount,
          split,
          recoveryDate,
          reference: `${ctx.importCode}-${periodKey(row.period.year, row.period.month)}`,
          paymentMode: "SALARY_DEDUCTION",
          remarks: [`Monthly import ${ctx.importCode}`, row.remarks].filter(Boolean).join(" — ").slice(0, 500),
          actorId: ctx.user.id,
          source: "EXCEL_IMPORT",
          importId: ctx.importId,
          importRowId: rowId,
          today: ctx.today,
        },
        conn,
      );
      if (outcome.recordId) plan.recoveryRecordIds.push(outcome.recordId);
      plan.outcome = {
        status: outcome.status, principalRecovered: outcome.principalRecovered, interestRecovered: outcome.interestRecovered,
        balance: outcome.balance, principalOutstanding: outcome.principalOutstanding, shortfall: outcome.shortfall,
        advanceAmount: outcome.advanceAmount, closed: outcome.closed,
      };
      plan.action = isNewLoan ? "CREATE_LOAN_AND_RECORD" : amount === 0 ? "MARK_MISSED" : "RECORD";
      if (outcome.status === "NO_DUE" && amount === 0) plan.warnings.push("Nothing was due this month");
      if (outcome.status === "ADVANCE") plan.warnings.push(`Advance payment of ${rupees(outcome.advanceAmount)}`);
      if (outcome.status === "PARTIAL") plan.warnings.push(`Partial payment: ${rupees(outcome.shortfall)} short`);
      if (outcome.status === "MISSED") plan.warnings.push(`Missed payment: ${rupees(outcome.shortfall)} due`);
    } catch (error) {
      if (conn) throw new HttpError(409, `Row ${row.sheetRow} (${row.employeeCode}): ${(error as Error).message}`);
      fail((error as Error).message);
      continue;
    }
    if (plan.emiChange && !state.virtual && !plan.outcome?.closed) {
      try {
        plan.emiSnapshot = await rescheduleLoan(state, plan.emiChange.to, ctx.user.id, conn, `Monthly import ${ctx.importCode}`);
      } catch (error) {
        plan.warnings.push(`EMI not changed: ${(error as Error).message}`);
        plan.emiChange = null;
      }
    }
    if (row.lastOfSheetRow && row.sheetBalance !== null && plan.outcome && !(isNewLoan && plan.opening > 0)) {
      const systemBalance = ctx.layout === "EMI_REGISTER" ? plan.outcome.principalOutstanding : plan.outcome.balance;
      if (systemBalance !== row.sheetBalance) {
        plan.warnings.push(`Sheet balance ${rupees(row.sheetBalance)} differs from the calculated balance ${rupees(systemBalance)}`);
      }
    }
    plan.status = plan.warnings.length ? "WARNING" : "VALID";
  }
  return plans;
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

function sha256(buffer: Buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function importCodeFor(period: { year: number; month: number }) {
  return `LRI-${period.year}${String(period.month).padStart(2, "0")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

async function storeSourceFile(code: string, buffer: Buffer, format: string): Promise<string> {
  const relDir = "loans/monthly-imports";
  const dir = path.join(STORAGE_ROOT, relDir);
  await fs.mkdir(dir, { recursive: true });
  const name = `${code}.${format.toLowerCase()}`;
  await fs.writeFile(path.join(dir, name), buffer, { mode: 0o600 });
  return `${relDir}/${name}`;
}

async function readSourceFile(relative: string | null): Promise<Buffer> {
  if (!relative) throw new HttpError(409, "The uploaded file is no longer available; upload it again");
  const absolute = path.resolve(STORAGE_ROOT, relative);
  if (!absolute.startsWith(path.resolve(STORAGE_ROOT))) throw new HttpError(400, "Invalid stored file path");
  try {
    return await fs.readFile(absolute);
  } catch {
    throw new HttpError(409, "The uploaded file is no longer available; upload it again");
  }
}

export function validatePeriod(year: number, month: number, today: string) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || year < 2000 || year > 2100) {
    throw new HttpError(422, "Select a valid recovery month");
  }
  if (periodKey(year, month) > today.slice(0, 7)) throw new HttpError(422, "The recovery month cannot be in the future");
}

type StoredMapping = { manual?: Partial<Record<Field, string>>; detected: ColumnMapping; headers: string[]; sheetName: string };

export async function previewImport(input: {
  buffer: Buffer;
  fileName: string;
  year: number;
  month: number;
  manualMapping?: Partial<Record<Field, string>>;
  sheetName?: string | null;
  user: SessionUser;
  ip?: string | null;
}) {
  const today = todayIst();
  validatePeriod(input.year, input.month, today);
  const period = { year: input.year, month: input.month };
  const hash = sha256(input.buffer);
  const [already] = await query<{ importCode: string; committedAt: string }[]>(
    "SELECT importCode, DATE_FORMAT(committedAt, '%d-%m-%Y %H:%i') AS committedAt FROM loan_excel_imports WHERE committedHash = ?",
    [hash],
  );
  if (already) {
    throw new HttpError(409, `This exact file was already imported on ${already.committedAt} (${already.importCode}). Nothing was changed.`);
  }

  let workbook;
  try {
    workbook = await loadWorkbook(input.buffer, input.fileName);
  } catch (error) {
    throw new HttpError(422, (error as Error).message);
  }
  const settings = await loadLoanSettings();
  let parsed;
  try {
    const sheet = pickSheet(workbook, input.sheetName);
    parsed = parseSheet(sheet, period, { manualMapping: input.manualMapping, maxRows: settings.importMaxRows, today });
  } catch (error) {
    const sheet = workbook.sheets.find((x) => x.name === input.sheetName) ?? workbook.sheets[0];
    const headerRow = sheet?.rows.find((r) => r.filter((c) => c !== null && String(c).trim() !== "").length >= 2) ?? [];
    throw new HttpError(422, (error as Error).message, {
      needsMapping: true,
      sheets: workbook.sheets.map((s) => s.name),
      headers: headerRow.map((c) => (c === null ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c).trim())).filter(Boolean),
      fields: FIELD_LABELS,
    });
  }
  if (!parsed.rows.length) throw new HttpError(422, "The sheet has no employee rows to import");

  const notices = [...parsed.notices];
  const [periodDone] = await query<{ importCode: string }[]>(
    "SELECT importCode FROM loan_excel_imports WHERE periodYear = ? AND periodMonth = ? AND status = 'COMMITTED' ORDER BY id DESC LIMIT 1",
    [period.year, period.month],
  );
  if (periodDone) {
    notices.push(`${monthLabel(period.year, period.month)} already has a committed import (${periodDone.importCode}). Rows already recorded are skipped; different amounts are flagged.`);
  }

  const importCode = importCodeFor(period);
  const plans = await processRows(parsed.rows, { user: input.user, settings, today, layout: parsed.layout, importId: null, importCode, conn: null });

  // Active loans with an installment due this month that the sheet does not mention.
  const missing = await missingActiveLoans(input.user, period, plans);
  if (missing.length && parsed.layout === "MONTHLY_RECOVERY") {
    notices.push(`${missing.length} active loan(s) with an installment due in ${monthLabel(period.year, period.month)} are not in this sheet. They stay unpaid and will show as overdue.`);
  }

  const storedPath = await storeSourceFile(importCode, input.buffer, workbook.format);
  const counts = summarise(plans);
  const mapping: StoredMapping = { manual: input.manualMapping, detected: parsed.mapping, headers: parsed.headers, sheetName: parsed.sheetName };

  const importId = await withTransaction(async (conn) => {
    await execute("UPDATE loan_excel_imports SET status = 'DISCARDED' WHERE fileHash = ? AND status = 'PREVIEWED'", [hash], conn);
    const res = await execute(
      `INSERT INTO loan_excel_imports (importCode, fileName, fileHash, fileSize, fileFormat, sheetName, layout, periodYear, periodMonth,
          storedPath, status, totalRows, validRows, warningRows, invalidRows, duplicateRows, newLoans, totalPrincipal, totalInterest,
          totalRecovered, columnMapping, notices, uploadedById)
       VALUES (?,?,?,?,?,?,?,?,?,?, 'PREVIEWED', ?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        importCode, input.fileName.slice(0, 255), hash, input.buffer.length, workbook.format, parsed.sheetName.slice(0, 120), parsed.layout,
        period.year, period.month, storedPath, plans.length, counts.valid, counts.warning, counts.invalid, counts.duplicate, counts.newLoans,
        counts.principal, counts.interest, counts.total, JSON.stringify(mapping), JSON.stringify({ notices, missing }), input.user.id,
      ],
      conn,
    );
    const id = res.insertId;
    const values = parsed.rows.map((row, i) => {
      const p = plans[i];
      return [
        id, row.rowNumber, row.sheetRow, row.employeeCode.slice(0, 40) || null, row.employeeName?.slice(0, 160) ?? null, p.employeeId, p.loanId,
        p.loanReference?.slice(0, 60) ?? null, row.period.year, row.period.month, row.loanAmount, row.emi,
        p.split ? p.split.principal : p.outcome?.principalRecovered ?? row.principal, p.split ? p.split.interest : p.outcome?.interestRecovered ?? row.interest,
        row.total, row.sheetBalance, p.recoveryDate ?? row.recoveryDate, row.allocation, p.action, p.status,
        JSON.stringify(p.errors), JSON.stringify(p.warnings), JSON.stringify(row.raw), JSON.stringify(publicPlan(p)),
      ];
    });
    for (let i = 0; i < values.length; i += 500) {
      await execute(
        `INSERT INTO loan_excel_import_rows (importId, rowNumber, sheetRow, employeeCode, employeeName, employeeId, loanId, loanReference,
            periodYear, periodMonth, loanAmount, emiAmount, principalAmount, interestAmount, totalAmount, sheetBalance, recoveryDate,
            allocation, action, status, errors, warnings, rawData, plan) VALUES ?`,
        [values.slice(i, i + 500)],
        conn,
      );
    }
    await writeLoanAudit(
      { actor: input.user, action: "IMPORT_PREVIEWED", entityType: "loan_excel_import", entityId: id, importId: id, ip: input.ip, details: { importCode, fileName: input.fileName, period: periodKey(period.year, period.month), ...counts } },
      conn,
    );
    return id;
  });

  if (counts.invalid > 0) {
    await publishLoanEvents([
      {
        type: "IMPORT_INVALID_ROWS",
        severity: "WARNING",
        title: `${counts.invalid} invalid row(s) in ${input.fileName}`,
        message: `Import ${importCode} for ${monthLabel(period.year, period.month)} has ${counts.invalid} invalid row(s) that will not be imported. Review the errors before confirming.`,
        dedupeKey: `IMPORT_INVALID:${importId}`,
        importId,
        link: `/dashboard/loan-management/import?id=${importId}`,
        paymentStatus: "NEEDS REVIEW",
      },
    ]).catch((error) => console.error("[loans] notification failed", error));
  }
  return getImportDetail(importId, input.user);
}

function publicPlan(p: RowPlan) {
  return {
    newLoan: p.newLoan,
    opening: p.opening,
    emiChange: p.emiChange,
    emiSnapshot: p.emiSnapshot,
    outcome: p.outcome,
    amountToRecord: p.amountToRecord,
    supersedeRecordId: p.supersedeRecordId,
    recoveryRecordIds: p.recoveryRecordIds,
  };
}

function summarise(plans: RowPlan[]) {
  const applies = (p: RowPlan) => p.status === "VALID" || p.status === "WARNING" || p.status === "APPLIED";
  return {
    valid: plans.filter((p) => p.status === "VALID").length,
    warning: plans.filter((p) => p.status === "WARNING").length,
    invalid: plans.filter((p) => p.status === "INVALID").length,
    duplicate: plans.filter((p) => p.status === "DUPLICATE").length,
    skipped: plans.filter((p) => p.status === "SKIPPED").length,
    applied: plans.filter(applies).length,
    newLoans: plans.filter((p) => applies(p) && (p.action === "CREATE_LOAN_AND_RECORD" || p.action === "CREATE_LOAN")).length,
    principal: plans.filter(applies).reduce((s, p) => s + (p.outcome?.principalRecovered ?? 0), 0),
    interest: plans.filter(applies).reduce((s, p) => s + (p.outcome?.interestRecovered ?? 0), 0),
    total: plans.filter(applies).reduce((s, p) => s + p.amountToRecord, 0),
  };
}

async function missingActiveLoans(user: SessionUser, period: { year: number; month: number }, plans: RowPlan[]) {
  const key = periodKey(period.year, period.month);
  const rows = await query<{ loanId: number; employeeId: number; employeeCode: string; fullName: string; locationId: number | null; departmentId: number | null }[]>(
    `SELECT DISTINCT l.id AS loanId, e.id AS employeeId, e.employeeCode, e.fullName, e.locationId, e.departmentId
       FROM loans l JOIN employees e ON e.id = l.employeeId JOIN loan_installments i ON i.loanId = l.id
      WHERE l.status = 'ACTIVE' AND DATE_FORMAT(i.dueDate, '%Y-%m') = ?`,
    [key],
  );
  const covered = new Set(plans.map((p) => p.loanId).filter(Boolean));
  const coveredEmployees = new Set(plans.map((p) => p.employeeId).filter(Boolean));
  return rows
    .filter((r) => !covered.has(r.loanId) && !coveredEmployees.has(r.employeeId) && employeeInScope(user, { id: r.employeeId, locationId: r.locationId, departmentId: r.departmentId }))
    .slice(0, 200)
    .map((r) => ({ loanId: r.loanId, employeeId: r.employeeId, employeeCode: r.employeeCode, fullName: r.fullName }));
}

// ---------------------------------------------------------------------------
// Commit
// ---------------------------------------------------------------------------

type ImportRow = {
  id: number;
  importCode: string;
  fileName: string;
  fileHash: string;
  fileFormat: string;
  sheetName: string | null;
  layout: Layout;
  periodYear: number;
  periodMonth: number;
  storedPath: string | null;
  status: string;
  columnMapping: string | StoredMapping | null;
  uploadedById: number;
  committedAt: string | null;
};

function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export async function commitImport(importId: number, user: SessionUser, ip?: string | null) {
  const today = todayIst();
  const result = await withTransaction(async (conn) => {
    const [imp] = await query<ImportRow[]>(
      "SELECT id, importCode, fileName, fileHash, fileFormat, sheetName, layout, periodYear, periodMonth, storedPath, status, columnMapping, uploadedById, committedAt FROM loan_excel_imports WHERE id = ? FOR UPDATE",
      [importId],
      conn,
    );
    if (!imp) throw new HttpError(404, "Import not found");
    if (imp.status !== "PREVIEWED") throw new HttpError(409, `This import is ${imp.status.toLowerCase()} and cannot be confirmed`);
    const [dup] = await query<{ importCode: string }[]>("SELECT importCode FROM loan_excel_imports WHERE committedHash = ?", [imp.fileHash], conn);
    if (dup) throw new HttpError(409, `This exact file was already imported (${dup.importCode})`);

    const mapping = parseJsonColumn<StoredMapping | null>(imp.columnMapping, null);
    const buffer = await readSourceFile(imp.storedPath);
    const workbook = await loadWorkbook(buffer, `source.${imp.fileFormat.toLowerCase()}`);
    const settings = await loadLoanSettings(conn);
    const period = { year: imp.periodYear, month: imp.periodMonth };
    const sheet = pickSheet(workbook, imp.sheetName);
    const parsed = parseSheet(sheet, period, { manualMapping: mapping?.manual, maxRows: settings.importMaxRows, today });

    const previewRows = await query<{ id: number; rowNumber: number; status: string }[]>(
      "SELECT id, rowNumber, status FROM loan_excel_import_rows WHERE importId = ? ORDER BY rowNumber",
      [importId],
      conn,
    );
    if (previewRows.length !== parsed.rows.length) throw new HttpError(409, "The stored file no longer matches its preview; upload it again");
    const previewStatus = new Map(previewRows.map((r) => [r.rowNumber, r.status]));
    const skipRows = new Set(previewRows.filter((r) => r.status === "INVALID").map((r) => r.rowNumber));
    const rowIds = new Map(previewRows.map((r) => [r.rowNumber, r.id]));

    const plans = await processRows(parsed.rows, {
      user, settings, today, layout: imp.layout, importId, importCode: imp.importCode, conn, rowIds, skipRows,
    });
    const category = (status: string) => (status === "VALID" || status === "WARNING" ? "APPLY" : status);
    const changed = plans.filter((p) => category(p.status) !== category(previewStatus.get(p.rowNumber) ?? ""));
    if (changed.length) {
      throw new HttpError(
        409,
        `Loan data changed since the preview, so nothing was imported. Upload the file again to refresh the preview. ${changed
          .slice(0, 5)
          .map((p) => `Row ${parsed.rows[p.rowNumber - 1].sheetRow}: ${p.errors.at(-1) ?? p.warnings.at(-1) ?? `now ${p.status.toLowerCase()}`}`)
          .join(" | ")}`,
      );
    }

    for (const p of plans) {
      const finalStatus: RowStatus = p.status === "VALID" || p.status === "WARNING" ? "APPLIED" : p.status;
      await execute(
        `UPDATE loan_excel_import_rows SET status = ?, action = ?, employeeId = ?, loanId = ?, loanReference = ?, errors = ?, warnings = ?,
                plan = ?, recoveryRecordId = ?, createdLoanId = ?, principalAmount = COALESCE(?, principalAmount), interestAmount = COALESCE(?, interestAmount)
          WHERE importId = ? AND rowNumber = ?`,
        [
          finalStatus, p.action, p.employeeId, p.loanId, p.loanReference?.slice(0, 60) ?? null, JSON.stringify(p.errors), JSON.stringify(p.warnings),
          JSON.stringify(publicPlan(p)), p.recoveryRecordIds.at(-1) ?? null, p.createdLoanId,
          p.outcome?.principalRecovered ?? null, p.outcome?.interestRecovered ?? null, importId, p.rowNumber,
        ],
        conn,
      );
    }
    const counts = summarise(plans);
    const generatedCommittedHash = await isGeneratedColumn("loan_excel_imports", "committedHash", conn);
    try {
      await execute(
        generatedCommittedHash
          ? `UPDATE loan_excel_imports SET status = 'COMMITTED', committedAt = CURRENT_TIMESTAMP(3), committedById = ?, appliedRows = ?, validRows = ?,
                  warningRows = ?, invalidRows = ?, duplicateRows = ?, newLoans = ?, totalPrincipal = ?, totalInterest = ?, totalRecovered = ?
            WHERE id = ?`
          : `UPDATE loan_excel_imports SET status = 'COMMITTED', committedHash = fileHash, committedAt = CURRENT_TIMESTAMP(3), committedById = ?, appliedRows = ?, validRows = ?,
                  warningRows = ?, invalidRows = ?, duplicateRows = ?, newLoans = ?, totalPrincipal = ?, totalInterest = ?, totalRecovered = ?
            WHERE id = ?`,
        [user.id, counts.applied, counts.valid, counts.warning, counts.invalid, counts.duplicate, counts.newLoans, counts.principal, counts.interest, counts.total, importId],
        conn,
      );
    } catch (error) {
      if ((error as { code?: string }).code === "ER_DUP_ENTRY") throw new HttpError(409, "This exact file was already imported");
      throw error;
    }
    await writeLoanAudit(
      { actor: user, action: "IMPORT_COMMITTED", entityType: "loan_excel_import", entityId: importId, importId, ip, details: { importCode: imp.importCode, ...counts } },
      conn,
    );
    return { imp, plans, counts };
  });

  await notifyCommitted(result.imp, result.plans, result.counts).catch((error) => console.error("[loans] notification failed", error));
  broadcast("LOAN_UPDATED", { importId, kind: "IMPORT_COMMITTED" });
  broadcast("METRICS_UPDATED", {});
  return getImportDetail(importId, user);
}

async function notifyCommitted(imp: ImportRow, plans: RowPlan[], counts: ReturnType<typeof summarise>) {
  const applied = plans.filter((p) => (p.status === "VALID" || p.status === "WARNING") && p.employeeId);
  const employees = await loadEmployeeInfo(applied.map((p) => p.employeeId!));
  const label = monthLabel(imp.periodYear, imp.periodMonth);
  const events: LoanEvent[] = [
    {
      type: "IMPORT_COMPLETED",
      severity: "SUCCESS",
      title: `Loan sheet for ${label} imported`,
      message: `${imp.importCode} (${imp.fileName}): ${counts.applied} row(s) applied, ${rupees(counts.total)} recovered (principal ${rupees(counts.principal)}, interest ${rupees(counts.interest)}), ${counts.newLoans} new loan(s), ${counts.duplicate} already recorded, ${counts.invalid} invalid.`,
      dedupeKey: `IMPORT_COMMITTED:${imp.id}`,
      importId: imp.id,
      link: `/dashboard/loan-management/import?id=${imp.id}`,
      amountDue: counts.total,
      paymentStatus: counts.invalid ? "COMPLETED WITH ERRORS" : "COMPLETED",
    },
  ];
  // One event per loan: the last row of each loan carries its final position.
  const lastByLoan = new Map<number, RowPlan>();
  for (const p of applied) if (p.loanId) lastByLoan.set(p.loanId, p);
  for (const p of lastByLoan.values()) {
    const employee = employees.get(p.employeeId!) ?? null;
    if (!employee || !p.outcome) continue;
    const loanRows = applied.filter((x) => x.loanId === p.loanId);
    const recovered = loanRows.reduce((s, x) => s + x.amountToRecord + x.opening, 0);
    const base = { employee, loanId: p.loanId, importId: imp.id, outstanding: p.outcome.balance };
    if (p.outcome.closed) {
      events.push({ ...base, type: "LOAN_COMPLETED", severity: "SUCCESS", title: `Loan completed: ${employee.fullName} (${employee.employeeCode})`, message: `The loan ${p.loanReference} is fully recovered with ${imp.importCode}.`, dedupeKey: `COMPLETED:${p.loanId}`, paymentStatus: "CLOSED", amountDue: 0 });
      continue;
    }
    if (loanRows.some((x) => x.outcome?.status === "PARTIAL" || x.outcome?.status === "MISSED")) {
      const worst = loanRows.find((x) => x.outcome?.status === "MISSED") ?? loanRows.find((x) => x.outcome?.status === "PARTIAL")!;
      events.push({
        ...base,
        type: "PARTIAL_RECOVERY",
        severity: "WARNING",
        title: `${worst.outcome!.status === "MISSED" ? "Missed" : "Partial"} recovery: ${employee.fullName} (${employee.employeeCode})`,
        message: `${label}: recovered ${rupees(recovered)}, ${rupees(worst.outcome!.shortfall)} short of the amount due. Outstanding ${rupees(p.outcome.balance)}.`,
        dedupeKey: `PARTIAL:${imp.id}:${p.loanId}`,
        amountDue: worst.outcome!.shortfall,
        paymentStatus: worst.outcome!.status,
      });
    }
    if (recovered > 0) {
      events.push({
        ...base,
        type: "RECOVERY_RECORDED",
        severity: "INFO",
        title: `Recovery recorded: ${employee.fullName} (${employee.employeeCode})`,
        message: `${rupees(recovered)} recorded from ${imp.importCode}${p.action === "CREATE_LOAN_AND_RECORD" ? " (new loan created)" : ""}. Balance updated to ${rupees(p.outcome.balance)}.`,
        dedupeKey: `RECOVERY:${imp.id}:${p.loanId}`,
        amountDue: recovered,
        paymentStatus: p.outcome.status,
      });
    }
    if (p.emiChange) {
      events.push({
        ...base,
        type: "BALANCE_UPDATED",
        severity: "INFO",
        title: `EMI updated: ${employee.fullName} (${employee.employeeCode})`,
        message: `EMI changed from ${rupees(p.emiChange.from)} to ${rupees(p.emiChange.to)} by ${imp.importCode}; remaining installments rescheduled. Balance ${rupees(p.outcome.balance)}.`,
        dedupeKey: `EMI:${imp.id}:${p.loanId}`,
        amountDue: p.emiChange.to,
        paymentStatus: "RESCHEDULED",
      });
    }
  }
  await publishLoanEvents(events);
}

// ---------------------------------------------------------------------------
// Discard / reverse
// ---------------------------------------------------------------------------

export async function discardImport(importId: number, user: SessionUser, ip?: string | null) {
  await withTransaction(async (conn) => {
    const [imp] = await query<{ status: string; uploadedById: number }[]>("SELECT status, uploadedById FROM loan_excel_imports WHERE id = ? FOR UPDATE", [importId], conn);
    if (!imp) throw new HttpError(404, "Import not found");
    if (imp.status !== "PREVIEWED") throw new HttpError(409, "Only a previewed import can be discarded");
    await execute("UPDATE loan_excel_imports SET status = 'DISCARDED' WHERE id = ?", [importId], conn);
    await writeLoanAudit({ actor: user, action: "IMPORT_DISCARDED", entityType: "loan_excel_import", entityId: importId, importId, ip }, conn);
  });
  return getImportDetail(importId, user);
}

export async function reverseImport(importId: number, user: SessionUser, reason: string, ip?: string | null) {
  const cleanReason = reason.trim();
  if (cleanReason.length < 5) throw new HttpError(422, "Enter a reason of at least 5 characters for the reversal");
  const outcome = await withTransaction(async (conn) => {
    const [imp] = await query<ImportRow[]>(
      "SELECT id, importCode, fileName, periodYear, periodMonth, status, DATE_FORMAT(committedAt, '%Y-%m-%d %H:%i:%s.%f') AS committedAt FROM loan_excel_imports WHERE id = ? FOR UPDATE",
      [importId],
      conn,
    );
    if (!imp) throw new HttpError(404, "Import not found");
    if (imp.status !== "COMMITTED") throw new HttpError(409, "Only a committed import can be reversed");
    const records = await query<{ id: number; loanId: number; employeeId: number }[]>(
      "SELECT id, loanId, employeeId FROM loan_recovery_records WHERE importId = ? AND reversedAt IS NULL ORDER BY id DESC",
      [importId],
      conn,
    );
    const createdLoans = await query<{ loanId: number }[]>(
      "SELECT DISTINCT createdLoanId AS loanId FROM loan_excel_import_rows WHERE importId = ? AND createdLoanId IS NOT NULL",
      [importId],
      conn,
    );
    const loanIds = [...new Set([...records.map((r) => r.loanId), ...createdLoans.map((c) => c.loanId)])];
    if (loanIds.length) {
      await query("SELECT id FROM loans WHERE id IN (?) FOR UPDATE", [loanIds], conn);
      const later = await query<{ loanId: number; importCode: string | null; reference: string }[]>(
        `SELECT r.loanId, i.importCode, r.reference FROM loan_repayments r
           LEFT JOIN loan_recovery_records rr ON rr.repaymentId = r.id
           LEFT JOIN loan_excel_imports i ON i.id = rr.importId
          WHERE r.loanId IN (?) AND r.reversedAt IS NULL AND r.createdAt > ? AND (rr.importId IS NULL OR rr.importId <> ?)
         UNION ALL
         SELECT rr.loanId, i.importCode, CONCAT('missed ', rr.periodYear, '-', rr.periodMonth) FROM loan_recovery_records rr
           LEFT JOIN loan_excel_imports i ON i.id = rr.importId
          WHERE rr.loanId IN (?) AND rr.reversedAt IS NULL AND rr.createdAt > ? AND (rr.importId IS NULL OR rr.importId <> ?)
         LIMIT 5`,
        [loanIds, imp.committedAt, importId, loanIds, imp.committedAt, importId],
        conn,
      );
      if (later.length) {
        throw new HttpError(
          409,
          `Recoveries were recorded on the same loans after this import (${[...new Set(later.map((l) => l.importCode ?? l.reference))].join(", ")}). Reverse the later entries first, newest first.`,
        );
      }
    }
    for (const r of records) await reverseRecoveryRecord(conn, r.id, user.id, `Import ${imp.importCode} reversed: ${cleanReason}`);

    const rows = await query<{ rowNumber: number; plan: unknown; loanId: number | null }[]>(
      "SELECT rowNumber, plan, loanId FROM loan_excel_import_rows WHERE importId = ? AND status = 'APPLIED' ORDER BY rowNumber DESC",
      [importId],
      conn,
    );
    for (const row of rows) {
      const plan = parseJsonColumn<{ emiSnapshot?: ScheduleSnapshot | null; supersedeRecordId?: number | null }>(row.plan, {});
      if (plan.emiSnapshot && row.loanId) {
        await restoreSchedule(conn, row.loanId, plan.emiSnapshot, user.id, `Import ${imp.importCode} reversed`);
      }
      if (plan.supersedeRecordId) {
        // Bring back the earlier "missed payment" entry this import had replaced.
        const generatedKey = await isImportKeyGenerated(conn);
        await execute(
          generatedKey
            ? "UPDATE loan_recovery_records SET reversedAt = NULL, reversedById = NULL, reversalReason = NULL WHERE id = ? AND reversedAt IS NOT NULL"
            : "UPDATE loan_recovery_records SET reversedAt = NULL, reversedById = NULL, reversalReason = NULL, importKey = IF(source = 'EXCEL_IMPORT', CONCAT(loanId, '-', periodYear, '-', periodMonth), NULL) WHERE id = ? AND reversedAt IS NOT NULL",
          [plan.supersedeRecordId],
          conn,
        );
        await writeLoanAudit(
          { actor: user, action: "RECOVERY_RESTORED", entityType: "loan_recovery_record", entityId: plan.supersedeRecordId, loanId: row.loanId, importId, ip, details: { reason: `Import ${imp.importCode} reversed` } },
          conn,
        );
      }
    }
    for (const { loanId } of createdLoans) {
      const [{ n }] = await query<{ n: number | string }[]>("SELECT COUNT(*) AS n FROM loan_repayments WHERE loanId = ? AND reversedAt IS NULL", [loanId], conn);
      if (num(n) === 0) {
        await execute(
          "UPDATE loans SET status = 'CANCELLED', remarks = CONCAT(COALESCE(remarks, ''), ?), updatedAt = CURRENT_TIMESTAMP(3) WHERE id = ?",
          [` [Cancelled: import ${imp.importCode} reversed — ${cleanReason}]`.slice(0, 500), loanId],
          conn,
        );
        await execute("INSERT INTO loan_audit_events (loanId, actorId, action, details) VALUES (?, ?, 'IMPORT_REVERSED', ?)", [loanId, user.id, JSON.stringify({ importCode: imp.importCode, reason: cleanReason })], conn);
      }
    }
    await execute("UPDATE loan_excel_import_rows SET status = 'REVERSED' WHERE importId = ? AND status = 'APPLIED'", [importId], conn);
    const generatedCommittedHash = await isGeneratedColumn("loan_excel_imports", "committedHash", conn);
    await execute(
      generatedCommittedHash
        ? "UPDATE loan_excel_imports SET status = 'REVERSED', reversedAt = CURRENT_TIMESTAMP(3), reversedById = ?, reversalReason = ? WHERE id = ?"
        : "UPDATE loan_excel_imports SET status = 'REVERSED', committedHash = NULL, reversedAt = CURRENT_TIMESTAMP(3), reversedById = ?, reversalReason = ? WHERE id = ?",
      [user.id, cleanReason, importId],
      conn,
    );
    await writeLoanAudit(
      { actor: user, action: "IMPORT_REVERSED", entityType: "loan_excel_import", entityId: importId, importId, ip, details: { importCode: imp.importCode, reason: cleanReason, recordsReversed: records.length, loans: loanIds.length } },
      conn,
    );
    return { imp, records, loanIds };
  });

  const states = await loadLoanStates(outcome.loanIds);
  const employees = await loadEmployeeInfo([...states.values()].map((s) => s.employeeId));
  const today = todayIst();
  const events: LoanEvent[] = [
    {
      type: "IMPORT_REVERSED",
      severity: "WARNING",
      title: `Import ${outcome.imp.importCode} reversed`,
      message: `${outcome.records.length} recovery record(s) on ${outcome.loanIds.length} loan(s) were reversed by ${user.name}. Reason: ${cleanReason}`,
      dedupeKey: `IMPORT_REVERSED:${importId}`,
      importId,
      link: `/dashboard/loan-management/import?id=${importId}`,
      paymentStatus: "REVERSED",
    },
  ];
  const { loanPosition } = await import("./engine");
  for (const s of states.values()) {
    const employee = employees.get(s.employeeId);
    if (!employee) continue;
    const pos = loanPosition({ principal: s.principal, emi: s.emi, schedule: s.schedule, allocations: s.allocations, today });
    events.push({
      type: "BALANCE_UPDATED",
      severity: "INFO",
      title: `Balance updated: ${employee.fullName} (${employee.employeeCode})`,
      message: `Recoveries from ${outcome.imp.importCode} were reversed. Outstanding balance is now ${rupees(pos.balance)}${s.status === "CANCELLED" ? " (loan created by the import was cancelled)" : ""}.`,
      dedupeKey: `BALANCE:REVERSE:${importId}:${s.id}`,
      employee,
      loanId: s.id,
      importId,
      outstanding: pos.balance,
      amountDue: pos.amountDueThisMonth,
      dueDate: pos.nextDueDate,
      paymentStatus: s.status === "CANCELLED" ? "CANCELLED" : pos.dueState,
    });
  }
  await publishLoanEvents(events).catch((error) => console.error("[loans] notification failed", error));
  broadcast("LOAN_UPDATED", { importId, kind: "IMPORT_REVERSED" });
  broadcast("METRICS_UPDATED", {});
  return getImportDetail(importId, user);
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export async function listImports(page: number, pageSize: number) {
  const offset = (page - 1) * pageSize;
  const rows = await query<Record<string, unknown>[]>(
    `SELECT i.id, i.importCode, i.fileName, i.fileFormat, i.layout, i.periodYear, i.periodMonth, i.status, i.totalRows, i.validRows,
            i.warningRows, i.invalidRows, i.duplicateRows, i.appliedRows, i.newLoans, i.totalPrincipal, i.totalInterest, i.totalRecovered,
            DATE_FORMAT(i.createdAt, '%Y-%m-%dT%H:%i:%s') AS createdAt, DATE_FORMAT(i.committedAt, '%Y-%m-%dT%H:%i:%s') AS committedAt,
            DATE_FORMAT(i.reversedAt, '%Y-%m-%dT%H:%i:%s') AS reversedAt, i.reversalReason, u.name AS uploadedBy, cu.name AS committedBy, ru.name AS reversedBy
       FROM loan_excel_imports i
       JOIN users u ON u.id = i.uploadedById
       LEFT JOIN users cu ON cu.id = i.committedById
       LEFT JOIN users ru ON ru.id = i.reversedById
      ORDER BY i.id DESC LIMIT ? OFFSET ?`,
    [pageSize, offset],
  );
  const [{ total }] = await query<{ total: number | string }[]>("SELECT COUNT(*) AS total FROM loan_excel_imports");
  return { items: rows.map(normaliseNumbers), total: num(total), page, pageSize };
}

function normaliseNumbers(row: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = typeof v === "string" && /^-?\d+$/.test(v) && /Rows|total|Loans|Principal|Interest|Recovered|Amount|amount|Balance/.test(k) ? Number(v) : v;
  return out;
}

export async function getImportDetail(importId: number, user: SessionUser) {
  const [imp] = await query<Record<string, unknown>[]>(
    `SELECT i.id, i.importCode, i.fileName, i.fileFormat, i.fileSize, i.sheetName, i.layout, i.periodYear, i.periodMonth, i.status,
            i.totalRows, i.validRows, i.warningRows, i.invalidRows, i.duplicateRows, i.appliedRows, i.newLoans, i.totalPrincipal,
            i.totalInterest, i.totalRecovered, i.columnMapping, i.notices, i.reversalReason,
            DATE_FORMAT(i.createdAt, '%Y-%m-%dT%H:%i:%s') AS createdAt, DATE_FORMAT(i.committedAt, '%Y-%m-%dT%H:%i:%s') AS committedAt,
            DATE_FORMAT(i.reversedAt, '%Y-%m-%dT%H:%i:%s') AS reversedAt, u.name AS uploadedBy, cu.name AS committedBy, ru.name AS reversedBy
       FROM loan_excel_imports i JOIN users u ON u.id = i.uploadedById
       LEFT JOIN users cu ON cu.id = i.committedById LEFT JOIN users ru ON ru.id = i.reversedById
      WHERE i.id = ?`,
    [importId],
  );
  if (!imp) throw new HttpError(404, "Import not found");
  const rows = await query<Record<string, unknown>[]>(
    `SELECT r.id, r.rowNumber, r.sheetRow, r.employeeCode, r.employeeName, r.employeeId, r.loanId, r.loanReference, r.periodYear, r.periodMonth,
            r.loanAmount, r.emiAmount, r.principalAmount, r.interestAmount, r.totalAmount, r.sheetBalance,
            DATE_FORMAT(r.recoveryDate, '%Y-%m-%d') AS recoveryDate, r.allocation, r.action, r.status, r.errors, r.warnings, r.plan,
            e.fullName AS matchedName, e.mobile AS matchedMobile, e.locationId, e.departmentId, loc.code AS locationCode
       FROM loan_excel_import_rows r
       LEFT JOIN employees e ON e.id = r.employeeId
       LEFT JOIN locations loc ON loc.id = e.locationId
      WHERE r.importId = ? ORDER BY r.rowNumber`,
    [importId],
  );
  const mapping = parseJsonColumn<StoredMapping | null>(imp.columnMapping, null);
  const extra = parseJsonColumn<{ notices?: string[]; missing?: unknown[] }>(imp.notices, {});
  const visible = rows.filter((r) => !r.employeeId || employeeInScope(user, { id: Number(r.employeeId), locationId: (r.locationId as number) ?? null, departmentId: (r.departmentId as number) ?? null }));
  return {
    ...normaliseNumbers({ ...imp, columnMapping: undefined, notices: undefined }),
    id: Number(imp.id),
    importCode: String(imp.importCode),
    status: String(imp.status),
    notices: extra.notices ?? [],
    missingLoans: extra.missing ?? [],
    mapping: mapping
      ? Object.fromEntries(Object.entries(mapping.detected).map(([field, col]) => [field, { label: FIELD_LABELS[field as Field] ?? field, header: mapping.headers[col as number] ?? "" }]))
      : {},
    headers: mapping?.headers ?? [],
    hiddenRows: rows.length - visible.length,
    rows: visible.map((r) => ({
      ...(normaliseNumbers(r) as Record<string, unknown>),
      errors: parseJsonColumn<string[]>(r.errors, []),
      warnings: parseJsonColumn<string[]>(r.warnings, []),
      plan: parseJsonColumn<Record<string, unknown>>(r.plan, {}),
    })),
  };
}

export type { EmployeeInfo };
