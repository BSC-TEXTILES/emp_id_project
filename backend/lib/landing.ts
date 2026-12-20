import type { SessionUser } from "./auth";

// Same rule as can() in ./auth (kept local: auth imports this module).
const allowed = (user: SessionUser, permission: string) => user.roleCode === "SUPER_ADMIN" || user.permissions.includes(permission);

/**
 * Pages a signed-in user can land on, in navigation order. The first one the
 * user may open is their home page. Keep in step with the sidebar
 * (frontend/src/components/layout/shell.tsx).
 */
const LANDING_PAGES: ReadonlyArray<readonly [path: string, permissions: readonly string[]]> = [
  ["/dashboard", ["dashboard.view"]],
  ["/dashboard/security", ["security.view"]],
  ["/dashboard/attendance/scan", ["attendance.scan", "security.scan"]],
  ["/employee/portal", ["employee.self_service"]],
  ["/dashboard/employees", ["employees.view"]],
  ["/dashboard/registrations", ["registrations.view"]],
  ["/dashboard/qr-cards", ["qr.view"]],
  ["/dashboard/loan-management", ["loan_recovery.view"]],
  ["/dashboard/loans", ["loans.view"]],
  ["/dashboard/lunch-amount", ["lunch.view"]],
  ["/dashboard/lifecycle", ["lifecycle.view"]],
  ["/dashboard/documents", ["documents.view"]],
  ["/dashboard/pf-esi", ["pf_esi.view"]],
  ["/dashboard/bank-details", ["bank.view"]],
  ["/dashboard/salary-documentation", ["salary_docs.view"]],
  ["/dashboard/job-applications", ["job_applications.view"]],
  ["/dashboard/attendance", ["attendance.view"]],
  ["/dashboard/attendance/scan", ["attendance.scan"]],
  ["/dashboard/scan", ["scan.use"]],
  ["/dashboard/reports", ["exports.view"]],
  ["/dashboard/teams", ["teams.view"]],
  ["/dashboard/notifications", ["notifications.view"]],
  ["/dashboard/users", ["users.manage"]],
  ["/dashboard/audit", ["audit_trail.view"]],
  ["/dashboard/settings", ["settings.manage"]],
];

/** Shown when an account has no section assigned; needs only a session. */
export const NO_ACCESS_PATH = "/dashboard/no-access";

/** The first page this user is allowed to open. Never a page that would deny them. */
export function landingPathFor(user: SessionUser): string {
  for (const [path, permissions] of LANDING_PAGES) {
    if (permissions.some((p) => allowed(user, p))) return path;
  }
  return NO_ACCESS_PATH;
}
