/**
 * Loan notifications for HR / Admin. Every notification is generated from a
 * database fact (a committed import, a recovery record, an installment state)
 * and is stored once per recipient thanks to (recipientUserId, dedupeKey).
 */
import { query, execute } from "../../../database/connection";
import { grantsToPermissionKeys, resolveGrants } from "../../modules";
import { employeeInScope, resolveDataScope, type ScopeHolder } from "../../data-scope";
import { broadcast } from "../../realtime";
import { loadLoanStates } from "./ledger";
import { daysBetween, lastDayOfPeriod, loanPosition, addMonthsToPeriod, periodKey } from "./engine";
import { loadLoanSettings, monthLabel, num, rupees, todayIst, type Executor } from "./common";

export const NOTIFICATION_PERMISSION = "loan_notifications.view";

export type NotificationType =
  | "DUE_SOON"
  | "OVERDUE"
  | "IMPORT_COMPLETED"
  | "IMPORT_INVALID_ROWS"
  | "IMPORT_REVERSED"
  | "BALANCE_UPDATED"
  | "RECOVERY_RECORDED"
  | "LOAN_COMPLETED"
  | "PARTIAL_RECOVERY"
  | "MISSING_UPLOAD";

export type EmployeeInfo = {
  id: number;
  employeeCode: string;
  fullName: string;
  mobile: string;
  locationId: number | null;
  locationCode: string | null;
  locationName: string | null;
  departmentId: number | null;
  departmentName: string | null;
  designationName: string | null;
  statusCode: string;
  hasPhoto: boolean;
};

export async function loadEmployeeInfo(ids: number[], conn?: Executor): Promise<Map<number, EmployeeInfo>> {
  const out = new Map<number, EmployeeInfo>();
  const unique = [...new Set(ids)].filter((id) => id > 0);
  if (!unique.length) return out;
  const rows = await query<(Omit<EmployeeInfo, "hasPhoto"> & { hasPhoto: number })[]>(
    `SELECT e.id, e.employeeCode, e.fullName, e.mobile, e.locationId, loc.code AS locationCode, loc.name AS locationName,
            e.departmentId, d.name AS departmentName, des.name AS designationName, e.statusCode, (e.photoPath IS NOT NULL AND e.photoPath <> '') AS hasPhoto
       FROM employees e
       LEFT JOIN locations loc ON loc.id = e.locationId
       LEFT JOIN departments d ON d.id = e.departmentId
       LEFT JOIN designations des ON des.id = e.designationId
      WHERE e.id IN (?)`,
    [unique],
    conn,
  );
  for (const r of rows) out.set(r.id, { ...r, hasPhoto: Boolean(num(r.hasPhoto)) });
  return out;
}

type Recipient = { id: number; scope: ScopeHolder };

/**
 * Active users whose effective access includes `permission` (loan
 * notifications by default), with their data scope.
 */
export async function loadRecipients(conn?: Executor, permission: string = NOTIFICATION_PERMISSION): Promise<Recipient[]> {
  const users = await query<{ id: number; roleId: number; roleCode: string; teamId: number | null; teamActive: number | null; locationId: number | null; dataScope: string | null; employeeId: number | null }[]>(
    `SELECT u.id, u.roleId, r.code AS roleCode, u.teamId, t.isActive AS teamActive, u.locationId, u.dataScope, u.employeeId
       FROM users u JOIN roles r ON r.id = u.roleId LEFT JOIN teams t ON t.id = u.teamId
      WHERE u.status = 'ACTIVE'`,
    [],
    conn,
  );
  if (!users.length) return [];
  const [roleGrants, teamGrants, userGrants, scopes] = await Promise.all([
    query<{ roleId: number; grant: string }[]>("SELECT roleId, `grant` FROM role_module_access", [], conn),
    query<{ teamId: number; grant: string }[]>("SELECT teamId, `grant` FROM team_module_access", [], conn),
    query<{ userId: number; grant: string; effect: string }[]>("SELECT userId, `grant`, effect FROM user_module_access", [], conn),
    query<{ userId: number; kind: string; refId: number }[]>("SELECT userId, kind, refId FROM user_data_scopes", [], conn),
  ]);
  const out: Recipient[] = [];
  for (const u of users) {
    const isSuperAdmin = u.roleCode === "SUPER_ADMIN";
    const grants = resolveGrants({
      isSuperAdmin,
      role: roleGrants.filter((g) => g.roleId === u.roleId).map((g) => g.grant),
      teams: u.teamId && num(u.teamActive) ? teamGrants.filter((g) => g.teamId === u.teamId).map((g) => g.grant) : [],
      userGrants: userGrants.filter((g) => g.userId === u.id && g.effect === "GRANT").map((g) => g.grant),
      userDenies: userGrants.filter((g) => g.userId === u.id && g.effect === "DENY").map((g) => g.grant),
    });
    if (!isSuperAdmin && !grantsToPermissionKeys(grants).includes(permission)) continue;
    const scope = resolveDataScope({ isSuperAdmin, locationId: u.locationId, dataScope: u.dataScope, rows: scopes.filter((s) => s.userId === u.id) });
    out.push({ id: u.id, scope: { ...scope, employeeId: u.employeeId } });
  }
  return out;
}

export type LoanEvent = {
  type: NotificationType;
  severity: "INFO" | "SUCCESS" | "WARNING" | "CRITICAL";
  title: string;
  message: string;
  dedupeKey: string;
  employee?: EmployeeInfo | null;
  loanId?: number | null;
  importId?: number | null;
  amountDue?: number | null;
  dueDate?: string | null;
  outstanding?: number | null;
  paymentStatus?: string | null;
  link?: string | null;
};

/** Stores events for every recipient allowed to see them. Returns the number of new notifications. */
export async function publishLoanEvents(events: LoanEvent[], conn?: Executor): Promise<number> {
  if (!events.length) return 0;
  const recipients = await loadRecipients(conn);
  const values: unknown[][] = [];
  for (const ev of events) {
    for (const r of recipients) {
      if (ev.employee && !employeeInScope(r.scope, ev.employee)) continue;
      values.push([
        r.id, ev.type, ev.severity, ev.title.slice(0, 200), ev.message, ev.employee?.id ?? null, ev.loanId ?? null, ev.importId ?? null,
        ev.employee?.employeeCode ?? null, ev.employee?.fullName ?? null, ev.employee?.mobile ?? null,
        ev.employee ? (ev.employee.locationCode ?? ev.employee.locationName) : null,
        ev.amountDue ?? null, ev.dueDate ?? null, ev.outstanding ?? null, ev.paymentStatus ?? null,
        ev.link ?? (ev.employee ? `/dashboard/loan-management/employees/${ev.employee.id}` : null), ev.dedupeKey.slice(0, 160),
      ]);
    }
  }
  let inserted = 0;
  for (let i = 0; i < values.length; i += 500) {
    const res = await execute(
      `INSERT IGNORE INTO loan_notifications
        (recipientUserId, type, severity, title, message, employeeId, loanId, importId, employeeCode, employeeName, employeeMobile,
         locationName, amountDue, dueDate, outstandingBalance, paymentStatus, link, dedupeKey)
       VALUES ?`,
      [values.slice(i, i + 500)],
      conn,
    );
    inserted += res.affectedRows;
  }
  if (inserted > 0) broadcast("LOAN_NOTIFICATION", { count: inserted });
  return inserted;
}

const SCAN_INTERVAL_MS = 30 * 60 * 1000;
const globalScan = globalThis as unknown as { __loanAlertScanAt?: number; __loanAlertScan?: Promise<unknown> | null };

/**
 * Generates due-soon, overdue and missing-upload notifications from the current
 * ledger. Idempotent; throttled to once every 30 minutes unless forced.
 */
export async function runLoanAlertScan(options: { force?: boolean; today?: string } = {}): Promise<{ skipped: boolean; created: number }> {
  if (!options.force && globalScan.__loanAlertScanAt && Date.now() - globalScan.__loanAlertScanAt < SCAN_INTERVAL_MS) {
    return { skipped: true, created: 0 };
  }
  if (globalScan.__loanAlertScan) {
    await globalScan.__loanAlertScan.catch(() => undefined);
    return { skipped: true, created: 0 };
  }
  globalScan.__loanAlertScanAt = Date.now();
  const run = (async () => {
    const today = options.today ?? todayIst();
    const settings = await loadLoanSettings();
    const loans = await query<{ id: number }[]>("SELECT id FROM loans WHERE status = 'ACTIVE'");
    const states = await loadLoanStates(loans.map((l) => l.id));
    const employees = await loadEmployeeInfo([...states.values()].map((s) => s.employeeId));
    const events: LoanEvent[] = [];
    for (const state of states.values()) {
      if (!state.schedule.length) continue;
      const employee = employees.get(state.employeeId);
      if (!employee) continue;
      const pos = loanPosition({
        principal: state.principal,
        emi: state.emi,
        schedule: state.schedule,
        allocations: state.allocations,
        today,
        graceDays: settings.overdueGraceDays,
        reminderDays: settings.reminderDaysBefore,
      });
      if (pos.balance <= 0) continue;
      const overdue = pos.installments.find((i) => i.overdue);
      if (overdue) {
        events.push({
          type: "OVERDUE",
          severity: "CRITICAL",
          title: `Overdue: ${employee.fullName} (${employee.employeeCode})`,
          message: `Installment ${overdue.number} of ${rupees(overdue.due)} was due on ${overdue.dueDate}. ${pos.overdueInstallments} installment(s) overdue, ${rupees(pos.overdueAmount)} pending for ${pos.overdueDays} day(s).`,
          dedupeKey: `OVERDUE:${state.id}:${overdue.number}:${overdue.dueDate}`,
          employee,
          loanId: state.id,
          amountDue: pos.overdueAmount,
          dueDate: overdue.dueDate,
          outstanding: pos.balance,
          paymentStatus: `OVERDUE ${pos.overdueDays} DAYS`,
        });
        continue;
      }
      const next = pos.installments.find((i) => i.remaining > 0);
      if (next && next.dueDate >= today && daysBetween(today, next.dueDate) <= settings.reminderDaysBefore) {
        const days = daysBetween(today, next.dueDate);
        events.push({
          type: "DUE_SOON",
          severity: "WARNING",
          title: days === 0 ? `Due today: ${employee.fullName} (${employee.employeeCode})` : `Due in ${days} day(s): ${employee.fullName} (${employee.employeeCode})`,
          message: `Installment ${next.number} — ${rupees(next.remaining)} due on ${next.dueDate}. Outstanding balance ${rupees(pos.balance)}.`,
          dedupeKey: `DUE:${state.id}:${next.number}:${next.dueDate}`,
          employee,
          loanId: state.id,
          amountDue: next.remaining,
          dueDate: next.dueDate,
          outstanding: pos.balance,
          paymentStatus: next.status === "PARTIAL" ? "PARTIALLY PAID" : days === 0 ? "DUE TODAY" : "DUE SOON",
        });
      }
    }

    // Expected monthly upload not completed.
    const [y, m, d] = today.split("-").map(Number);
    if (d > settings.monthlyUploadDueDay && states.size > 0) {
      const prev = addMonthsToPeriod(y, m, -1);
      const prevEnd = lastDayOfPeriod(prev.year, prev.month);
      const dueInPrev = [...states.values()].some((s) => s.schedule.some((i) => i.dueDate.slice(0, 7) === periodKey(prev.year, prev.month) && i.dueDate <= prevEnd));
      const [done] = await query<{ n: number | string }[]>(
        "SELECT COUNT(*) AS n FROM loan_excel_imports WHERE periodYear = ? AND periodMonth = ? AND status = 'COMMITTED'",
        [prev.year, prev.month],
      );
      if (dueInPrev && num(done.n) === 0) {
        events.push({
          type: "MISSING_UPLOAD",
          severity: "CRITICAL",
          title: `Monthly loan sheet for ${monthLabel(prev.year, prev.month)} not uploaded`,
          message: `The recovery sheet for ${monthLabel(prev.year, prev.month)} was due by day ${settings.monthlyUploadDueDay} of this month and has not been imported. Balances and overdue alerts may be out of date.`,
          dedupeKey: `MISSING_UPLOAD:${periodKey(prev.year, prev.month)}`,
          link: "/dashboard/loan-management/import",
          paymentStatus: "UPLOAD PENDING",
        });
      }
    }
    return publishLoanEvents(events);
  })();
  globalScan.__loanAlertScan = run;
  try {
    const created = await run;
    return { skipped: false, created };
  } catch (error) {
    globalScan.__loanAlertScanAt = 0;
    throw error;
  } finally {
    globalScan.__loanAlertScan = null;
  }
}

/** Fire-and-forget scan used by read endpoints so alerts stay current without a cron job. */
export function triggerLoanAlertScan(): void {
  void runLoanAlertScan().catch((error) => console.error("[loans] alert scan failed", error));
}
