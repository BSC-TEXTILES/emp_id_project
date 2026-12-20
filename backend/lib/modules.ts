/**
 * Module registry for role/team/user access control.
 *
 * Every protected page and API checks a server permission key (e.g.
 * "employees.edit"). Administrators configure access per module and action;
 * each granted module action expands to the server keys listed here.
 *
 * To register a new module, add it to MODULES with the actions it supports.
 * It then appears automatically in every permission screen. Client-safe: this
 * file must not import the database.
 */

export const ACTIONS = ["view", "create", "edit", "delete", "approve", "export", "upload", "download", "print", "manage"] as const;
export type ModuleAction = (typeof ACTIONS)[number];

export const ACTION_LABELS: Record<ModuleAction, string> = {
  view: "View",
  create: "Create",
  edit: "Edit",
  delete: "Delete",
  approve: "Approve",
  export: "Export",
  upload: "Upload",
  download: "Download",
  print: "Print",
  manage: "Manage",
};

import { SECTION_KEYS, SECTION_MODULES, sectionPermission } from "./sections";

export type ModuleDef = {
  key: string;
  label: string;
  group: string;
  description: string;
  /** Supported actions → server permission keys they grant. */
  actions: Partial<Record<ModuleAction, string[]>>;
};

export const MODULE_GROUPS = ["Dashboard", "Employee Management", "Employee Profile Sections", "Organisation", "Administration"] as const;

export const MODULES: ModuleDef[] = [
  { key: "loans", label: "Loan Management", group: "Employee Management", description: "Employee loans and repayment ledger", actions: { view: ["loans.view"], create: ["loans.create"], edit: ["loans.repay"], approve: ["loans.approve"], export: ["loans.export"], manage: ["loans.reverse"] } },
  {
    key: "loan_recovery",
    label: "Loan Recovery & Monthly Import",
    group: "Employee Management",
    description: "Loan dashboard, monthly Excel recovery import, due/overdue tracking and loan reports",
    actions: {
      view: ["loan_recovery.view"],
      upload: ["loan_recovery.import"],
      edit: ["loan_recovery.record"],
      approve: ["loan_recovery.reverse"],
      export: ["loan_recovery.export"],
      manage: ["loan_recovery.settings"],
    },
  },
  {
    key: "loan_notifications",
    label: "Loan Notifications",
    group: "Employee Management",
    description: "Due, overdue, recovery and import alerts for HR and Admin",
    actions: { view: ["loan_notifications.view"] },
  },
  {
    key: "lunch_amount",
    label: "Lunch Amount Management",
    group: "Employee Management",
    description: "Monthly employee lunch amounts: dashboard, manual entry, Excel import, import history, reports and exports",
    actions: {
      view: ["lunch.view"],
      create: ["lunch.create"],
      edit: ["lunch.edit"],
      upload: ["lunch.import"],
      export: ["lunch.export"],
      delete: ["lunch.delete"],
      // Module settings, the module-wide audit trail and data corrections.
      manage: ["lunch.settings"],
    },
  },
  { key: "loan_documents", label: "Loan Documents", group: "Employee Management", description: "Private loan documents", actions: { view: ["loan_documents.view"], upload: ["loan_documents.upload"], approve: ["loan_documents.approve"], delete: ["loan_documents.delete"] } },
  {
    key: "salary_documentation",
    label: "Salary Documentation",
    group: "Employee Management",
    description: "Employee salary documentation, structures, slips & Google Sheets sync",
    actions: {
      view: ["salary_docs.view"],
      create: ["salary_docs.create"],
      edit: ["salary_docs.edit"],
      upload: ["salary_docs.upload"],
      export: ["salary_docs.export"],
      manage: ["salary_docs.sync"],
    },
  },
  {
    key: "error_tracking",
    label: "Error Tracking & Monitoring",
    group: "Administration",
    description: "Real-time error tracking, deduplication, resolution workflow & performance metrics",
    actions: {
      view: ["error_tracking.view"],
      edit: ["error_tracking.manage"],
      export: ["error_tracking.view"],
    },
  },
  // Dashboard
  { key: "dashboard", label: "Dashboard", group: "Dashboard", description: "Home dashboard and headline counts", actions: { view: ["dashboard.view"] } },
  { key: "analytics", label: "Analytics", group: "Dashboard", description: "Charts and breakdowns on the dashboard", actions: { view: ["analytics.view"] } },
  { key: "activity", label: "Activity Overview", group: "Dashboard", description: "Recent activity feed on the dashboard", actions: { view: ["activity.view"] } },

  // Employee management
  { key: "registration", label: "Employee Registration", group: "Employee Management", description: "Register new employees", actions: { create: ["registrations.create"] } },
  {
    key: "pending_registrations",
    label: "Pending Registrations",
    group: "Employee Management",
    description: "Review submitted registrations",
    actions: { view: ["registrations.view"], approve: ["registrations.review"], delete: ["registrations.delete"] },
  },
  {
    key: "employee_directory",
    label: "Employee Directory",
    group: "Employee Management",
    description: "Search and list employees",
    actions: { view: ["employees.view"], create: ["employees.create"], export: ["exports.view"] },
  },
  {
    key: "employee_profile",
    label: "Employee Profile",
    group: "Employee Management",
    description: "Employee details, status and records",
    actions: {
      view: ["employees.view"],
      edit: ["employees.edit"],
      delete: ["employees.delete"],
      manage: ["employees.status"],
    },
  },
  {
    key: "employee_documents",
    label: "Employee Documents",
    group: "Employee Management",
    description: "Employee document library",
    actions: {
      view: ["documents.view"],
      upload: ["documents.upload"],
      download: ["documents.download"],
      approve: ["documents.verify"],
      delete: ["documents.delete"],
      manage: ["documents.manage_categories"],
    },
  },
  {
    key: "secure_documents",
    label: "Secure Document Sharing",
    group: "Employee Management",
    description: "Payslips, PF/ESI, bank and HR documents shared privately with individual employees (view-only viewer, watermark, access logs)",
    actions: {
      view: ["secure_docs.view"],
      upload: ["secure_docs.upload"],
      create: ["secure_docs.share"],
      delete: ["secure_docs.archive"],
      download: ["secure_docs.download"],
      print: ["secure_docs.print"],
      // Open any document, revoke any share, read every access log.
      manage: ["secure_docs.manage"],
    },
  },
  {
    key: "master_import",
    label: "Employee Master Data Import",
    group: "Employee Management",
    description: "Excel import of employee, bank, PF, ESI and salary data with comparison, approval and rollback",
    actions: {
      view: ["master_import.view"],
      upload: ["master_import.upload"],
      approve: ["master_import.commit"],
      manage: ["master_import.rollback"],
    },
  },
  {
    key: "email_center",
    label: "Email Notifications",
    group: "Administration",
    description: "Email delivery history, failed-email retry and SMTP test",
    actions: { view: ["email.view"], manage: ["email.manage"] },
  },
  { key: "pf_esi", label: "PF & ESI", group: "Employee Management", description: "Statutory PF and ESI records", actions: { view: ["pf_esi.view"], edit: ["pf_esi.manage"] } },
  {
    key: "bank_details",
    label: "Bank Details",
    group: "Employee Management",
    description: "Employee bank records",
    actions: { view: ["bank.view"], edit: ["bank.manage"], manage: ["bank.view_unmasked"] },
  },
  {
    key: "job_applications",
    label: "Job Applications",
    group: "Employee Management",
    description: "Candidate applications",
    actions: { view: ["job_applications.view"], approve: ["job_applications.manage"] },
  },
  { key: "self_service", label: "Self-Service Portal", group: "Employee Management", description: "Employee's own portal", actions: { view: ["employee.self_service"] } },
  {
    key: "attendance",
    label: "Employee Scan & Attendance",
    group: "Employee Management",
    description: "Employee Scan & Check-In screen, live working status, daily counts, store-wise tracking, alerts and attendance reports (store users see only their own store)",
    actions: {
      view: ["attendance.view"],
      // Operate the Employee Scan & Check-In screen.
      create: ["attendance.scan"],
      // Change an employee's working / employment status, close an open check-in.
      edit: ["attendance.status"],
      export: ["attendance.export"],
      manage: ["attendance.settings"],
    },
  },
  {
    key: "security_guard",
    label: "Security Guard & Entry/Exit Tracking",
    group: "Employee Management",
    description: "Security Guard dashboard, QR employee verification, entry/exit gate monitoring, and complete scan audit history",
    actions: {
      view: ["security.view"],
      create: ["security.scan"],
      export: ["security.export"],
      manage: ["security.manage"],
    },
  },
  { key: "qr_scanner", label: "QR Code Scanner", group: "Employee Management", description: "Scan employee QR codes", actions: { view: ["scan.use"] } },
  {
    key: "qr_cards",
    label: "Employee QR Cards",
    group: "Employee Management",
    description: "ID cards, templates, photo uploads, QR generation, print, download and history",
    actions: {
      view: ["qr.view"],
      create: ["qr.manage"],
      edit: ["qr.manage"],
      download: ["qr.print"],
      print: ["qr.print"],
      export: ["exports.view"],
      manage: ["qr.manage"],
    },
  },
  {
    key: "id_card_lifecycle",
    label: "Employee Lifecycle Tracking",
    group: "Employee Management",
    description: "Registration-to-issue workflow diagram and timeline; management approval and card issue steps",
    actions: {
      view: ["lifecycle.view"],
      approve: ["lifecycle.approve"],
      print: ["lifecycle.issue"],
      manage: ["lifecycle.manage"],
    },
  },
  { key: "reports", label: "Reports & Exports", group: "Employee Management", description: "Reports and Excel/PDF exports", actions: { view: ["exports.view"], export: ["exports.view"] } },
  { key: "birthday_dashboard", label: "Birthday Dashboard", group: "Employee Management", description: "Today's birthdays and upcoming birthdays widget", actions: { view: ["birthdays.view"] } },
  { key: "birthday_wishes", label: "Birthday Wishes", group: "Employee Management", description: "Send and view birthday wishes", actions: { view: ["birthdays.view"], create: ["birthdays.wish"] } },
  { key: "birthday_notifications", label: "Birthday Notifications", group: "Employee Management", description: "Birthday notification history and management", actions: { view: ["birthdays.notifications"], manage: ["birthdays.send_notifications"] } },

  // Organisation
  { key: "departments", label: "Departments & Sections", group: "Organisation", description: "Department, section and master data", actions: { manage: ["masters.manage"], delete: ["masters.delete"] } },
  { key: "locations", label: "Locations", group: "Organisation", description: "Store locations", actions: { manage: ["masters.manage"] } },
  { key: "teams", label: "Team Management", group: "Organisation", description: "Teams, members and team permissions", actions: { view: ["teams.view"], manage: ["teams.manage"] } },

  // Administration
  { key: "notifications", label: "Notifications", group: "Administration", description: "In-app notifications", actions: { view: ["notifications.view"] } },
  { key: "notification_settings", label: "Notification Settings", group: "Administration", description: "Configure birthday and upcoming birthday notifications", actions: { view: ["notifications.view"], manage: ["notifications.manage_settings"] } },
  { key: "users", label: "User Management", group: "Administration", description: "User accounts and individual access", actions: { manage: ["users.manage"] } },
  { key: "roles", label: "Roles & Permissions", group: "Administration", description: "Role templates and access overview", actions: { manage: ["roles.manage"] } },
  { key: "audit_logs", label: "Audit Logs", group: "Administration", description: "System audit trail", actions: { view: ["audit.view"] } },
  {
    key: "audit_trail",
    label: "Audit & Activity Tracking",
    group: "Administration",
    description: "Tamper-evident activity ledger, audit dashboard, reports and integrity checks (location-scoped users see only their locations)",
    actions: {
      view: ["audit_trail.view"],
      export: ["audit_trail.export"],
      // Precise GPS, full IP addresses, integrity verification.
      manage: ["audit_trail.manage", "audit_trail.sensitive"],
    },
  },
  { key: "settings", label: "System Settings", group: "Administration", description: "Company and system configuration", actions: { manage: ["settings.manage"] } },

  // Employee profile sections (see sections.ts)
  ...SECTION_MODULES,
];

/** "module:action" identifier stored in the database. */
export type Grant = string;

export const grantKey = (module: string, action: string): Grant => `${module}:${action}`;

const MODULE_MAP = new Map(MODULES.map((m) => [m.key, m]));

export function isValidGrant(grant: string): boolean {
  const [module, action] = grant.split(":");
  return !!MODULE_MAP.get(module)?.actions[action as ModuleAction];
}

export const ALL_GRANTS: Grant[] = MODULES.flatMap((m) =>
  (Object.keys(m.actions) as ModuleAction[]).map((a) => grantKey(m.key, a)),
);

/** Every server permission key referenced by any module. */
export const ALL_PERMISSION_KEYS: string[] = [
  ...new Set(MODULES.flatMap((m) => Object.values(m.actions).flat() as string[])),
];

/** Expands module grants to the server permission keys the APIs check. */
export function grantsToPermissionKeys(grants: Iterable<Grant>): string[] {
  const keys = new Set<string>();
  for (const grant of grants) {
    const [module, action] = grant.split(":");
    for (const key of MODULE_MAP.get(module)?.actions[action as ModuleAction] ?? []) keys.add(key);
  }
  return [...keys];
}

/** Converts legacy role permission keys into module grants (used once when migrating roles). */
export function permissionKeysToGrants(keys: Iterable<string>): Grant[] {
  const have = new Set(keys);
  // Before module access existed, the dashboard always showed charts and recent activity.
  if (have.has("dashboard.view")) {
    have.add("analytics.view");
    have.add("activity.view");
  }
  // Before section/download/print access existed, these came with view/edit.
  for (const key of SECTION_KEYS) {
    if (have.has("employees.view")) have.add(sectionPermission(key, "view"));
    if (have.has("employees.edit")) have.add(sectionPermission(key, "edit"));
  }
  if (have.has("documents.view")) have.add("documents.download");
  if (have.has("qr.view")) have.add("qr.print");
  return ALL_GRANTS.filter((grant) => {
    const [module, action] = grant.split(":");
    const needed = MODULE_MAP.get(module)?.actions[action as ModuleAction] ?? [];
    return needed.length > 0 && needed.every((k) => have.has(k));
  });
}

export type EffectiveInput = {
  isSuperAdmin: boolean;
  role: Grant[];
  teams: Grant[];
  userGrants: Grant[];
  userDenies: Grant[];
};

/**
 * Permission precedence:
 *   1. Super Admin: every grant.
 *   2. Role grants are the default.
 *   3. Team grants add to them.
 *   4. Individual grants add to them.
 *   5. Individual denies remove a grant, whatever the role or team gave.
 */
export function resolveGrants(input: EffectiveInput): Grant[] {
  if (input.isSuperAdmin) return [...ALL_GRANTS];
  const deny = new Set(input.userDenies);
  const out = new Set<Grant>();
  for (const g of [...input.role, ...input.teams, ...input.userGrants]) {
    if (isValidGrant(g) && !deny.has(g)) out.add(g);
  }
  return ALL_GRANTS.filter((g) => out.has(g));
}

/** Where each effective grant came from, for the access overview. */
export function grantSources(input: EffectiveInput): Record<Grant, ("super" | "role" | "team" | "user")[]> {
  const result: Record<Grant, ("super" | "role" | "team" | "user")[]> = {};
  const deny = new Set(input.userDenies);
  for (const g of ALL_GRANTS) {
    if (input.isSuperAdmin) {
      result[g] = ["super"];
      continue;
    }
    if (deny.has(g)) continue;
    const s: ("role" | "team" | "user")[] = [];
    if (input.role.includes(g)) s.push("role");
    if (input.teams.includes(g)) s.push("team");
    if (input.userGrants.includes(g)) s.push("user");
    if (s.length) result[g] = s;
  }
  return result;
}
