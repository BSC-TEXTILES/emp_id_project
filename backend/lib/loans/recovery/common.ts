import type { PoolConnection } from "mysql2/promise";
import { query, execute, type QueryExecutor } from "../../../database/connection";
import type { SessionUser } from "../../auth";
import { HttpError } from "../../http";

export type Executor = QueryExecutor | PoolConnection;

/** Calendar date in India (the business time zone), YYYY-MM-DD. */
export function todayIst(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export const num = (value: unknown): number => {
  if (value === null || value === undefined) return 0;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const numOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : num(value));

/**
 * SQL form of data-scope.ts: the employees a user may see.
 * `alias` is the employees table alias in the surrounding query.
 */
export function employeeScopeSql(user: SessionUser, alias = "e"): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  const ids = (list: number[]) => (list.length ? list : [-1]);
  if (user.scopeLocationIds.length) {
    parts.push(`${alias}.locationId IN (?)`);
    params.push(user.scopeLocationIds);
  }
  if (user.dataScope === "DEPARTMENTS") {
    parts.push(`${alias}.departmentId IN (?)`);
    params.push(ids(user.scopeDepartmentIds));
  } else if (user.dataScope === "SELECTED") {
    parts.push(`${alias}.id IN (?)`);
    params.push(ids(user.scopeEmployeeIds));
  } else if (user.dataScope === "OWN") {
    parts.push(`${alias}.id = ?`);
    params.push(user.employeeId ?? -1);
  }
  return { sql: parts.length ? parts.join(" AND ") : "1=1", params };
}

/** Rejects (404, like a missing record) employees outside the user's data scope. */
export async function assertEmployeeVisible(user: SessionUser, employeeId: number, conn?: Executor): Promise<void> {
  const scope = employeeScopeSql(user, "e");
  const rows = await query<{ id: number }[]>(`SELECT e.id FROM employees e WHERE e.id = ? AND ${scope.sql}`, [employeeId, ...scope.params], conn);
  if (!rows.length) throw new HttpError(404, "Employee not found");
}

export type LoanSettings = {
  reminderDaysBefore: number;
  overdueGraceDays: number;
  monthlyUploadDueDay: number;
  allowNewLoansFromImport: boolean;
  allowEmiUpdateFromImport: boolean;
  allowMultipleActiveLoans: boolean;
  importMaxRows: number;
};

export const SETTING_DEFS: Record<
  string,
  { field: keyof LoanSettings; type: "integer" | "boolean"; min?: number; max?: number; label: string; fallback: string }
> = {
  reminder_days_before: { field: "reminderDaysBefore", type: "integer", min: 0, max: 60, label: "Reminder days before due date", fallback: "5" },
  overdue_grace_days: { field: "overdueGraceDays", type: "integer", min: 0, max: 60, label: "Grace days before overdue", fallback: "0" },
  monthly_upload_due_day: { field: "monthlyUploadDueDay", type: "integer", min: 1, max: 28, label: "Monthly upload due by (day of month)", fallback: "10" },
  allow_new_loans_from_import: { field: "allowNewLoansFromImport", type: "boolean", label: "Create loans from imported rows", fallback: "true" },
  allow_emi_update_from_import: { field: "allowEmiUpdateFromImport", type: "boolean", label: "Update EMI from imported rows", fallback: "true" },
  allow_multiple_active_loans: { field: "allowMultipleActiveLoans", type: "boolean", label: "Allow multiple active loans per employee", fallback: "false" },
  import_max_rows: { field: "importMaxRows", type: "integer", min: 10, max: 20000, label: "Maximum rows per import", fallback: "5000" },
};

export async function loadLoanSettings(conn?: Executor): Promise<LoanSettings> {
  const rows = await query<{ key: string; value: string | null }[]>("SELECT `key`, `value` FROM loan_settings", [], conn);
  const map = new Map(rows.map((r) => [r.key, r.value ?? ""]));
  const out = {} as Record<keyof LoanSettings, number | boolean>;
  for (const [key, def] of Object.entries(SETTING_DEFS)) {
    const raw = map.get(key) ?? def.fallback;
    if (def.type === "boolean") out[def.field] = raw === "true";
    else {
      const n = Number(raw);
      out[def.field] = Number.isInteger(n) && n >= (def.min ?? 0) && n <= (def.max ?? 1e9) ? n : Number(def.fallback);
    }
  }
  return out as LoanSettings;
}

export async function writeLoanAudit(
  entry: {
    actor?: Pick<SessionUser, "id" | "name" | "roleCode"> | null;
    action: string;
    entityType: string;
    entityId?: number | null;
    loanId?: number | null;
    employeeId?: number | null;
    importId?: number | null;
    details?: unknown;
    ip?: string | null;
  },
  conn?: Executor,
): Promise<void> {
  await execute(
    "INSERT INTO loan_audit_logs (actorId, actorName, actorRole, action, entityType, entityId, loanId, employeeId, importId, details, ip) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    [
      entry.actor?.id ?? null,
      entry.actor?.name?.slice(0, 120) ?? null,
      entry.actor?.roleCode?.slice(0, 40) ?? null,
      entry.action.slice(0, 60),
      entry.entityType.slice(0, 40),
      entry.entityId ?? null,
      entry.loanId ?? null,
      entry.employeeId ?? null,
      entry.importId ?? null,
      entry.details === undefined ? null : JSON.stringify(entry.details),
      entry.ip?.slice(0, 64) ?? null,
    ],
    conn,
  );
}

export function rupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function monthLabel(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
}
