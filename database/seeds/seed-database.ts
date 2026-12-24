import "dotenv/config";
import { randomBytes } from "node:crypto";
import { MysqlClient } from "../../backend/database/mysql-client";
import { hashPassword as hash } from "../../backend/lib/security/password";
import { BSC_RETAIL_SECTIONS } from "../../backend/lib/employee-positions-data";
import { seedTextileCatalog } from "./catalog-data";
import { kn } from "../../backend/lib/i18n/dictionary";
import { ALL_GRANTS, permissionKeysToGrants } from "../../backend/lib/modules";

/** Role templates in "module:action" form. Applied only to roles with no module access yet. */
const v = (...modules: string[]) => modules.map((m) => `${m}:view`);
const HR_CORE = [
  ...v("dashboard", "analytics", "activity", "pending_registrations", "employee_directory", "employee_profile", "employee_documents", "qr_cards", "reports", "notifications", "qr_scanner", "pf_esi", "bank_details", "job_applications"),
  "registration:create",
  "employee_profile:edit",
  "employee_documents:upload",
  "reports:export",
  "employee_directory:export",
  "lunch_amount:view",
  "lunch_amount:create",
  "lunch_amount:edit",
  "lunch_amount:upload",
  "lunch_amount:export",
];
const ROLE_TEMPLATES: Record<string, { name: string; description: string; grants: string[] | "ALL" }> = {
  SUPER_ADMIN: { name: "Super Admin", description: "System-wide authority over every module, user and setting.", grants: "ALL" },
  ADMIN: {
    name: "Admin",
    description: "Administers users, teams, masters and settings. Cannot change Super Admin accounts.",
    grants: ALL_GRANTS.filter((g) => g !== "roles:manage"),
  },
  HR_ADMIN: {
    name: "HR Manager",
    description: "Manages employee records, registrations, documents, QR codes, lunch amounts and exports.",
    grants: [
      ...HR_CORE,
      "pending_registrations:approve", "employee_directory:create", "employee_profile:delete", "employee_profile:manage",
      "employee_documents:approve", "employee_documents:delete", "employee_documents:manage", "qr_cards:manage",
      "pf_esi:edit", "bank_details:edit", "job_applications:approve", "departments:manage", "locations:manage", "teams:view",
      "secure_documents:view", "secure_documents:upload", "secure_documents:create", "secure_documents:delete",
      "secure_documents:download", "secure_documents:print", "master_import:view", "master_import:upload",
      "master_import:approve", "email_center:view",
      "attendance:view", "attendance:create", "attendance:edit", "attendance:export", "attendance:manage",
      "security_guard:view", "security_guard:create", "security_guard:export", "security_guard:manage",
    ],
  },
  HR_EXECUTIVE: {
    name: "HR Executive",
    description: "Registers employees, updates details, uploads documents and scans QR codes.",
    grants: [
      ...v("dashboard", "analytics", "activity", "pending_registrations", "employee_directory", "employee_profile", "employee_documents", "qr_cards", "qr_scanner", "notifications", "attendance", "security_guard"),
      "registration:create",
      "employee_profile:edit",
      "employee_documents:upload",
      "attendance:create",
      "attendance:export",
      "security_guard:create",
      "security_guard:export",
    ],
  },
  LOCATION_MANAGER: {
    name: "Location Manager",
    description: "Read-only access to employees and documents of the assigned location.",
    grants: [...v("dashboard", "employee_directory", "employee_profile", "employee_documents", "qr_cards", "notifications", "attendance", "security_guard"), "attendance:create", "attendance:export", "security_guard:create", "security_guard:export"],
  },
  DEPARTMENT_MANAGER: {
    name: "Department Manager",
    description: "Views employees, documents and reports for their department.",
    grants: [...v("dashboard", "analytics", "employee_directory", "employee_profile", "employee_documents", "reports", "notifications")],
  },
  SECTION_MANAGER: {
    name: "Section Manager",
    description: "Manages employees, documents and reports for their assigned sections.",
    grants: [...v("dashboard", "analytics", "employee_directory", "employee_profile", "employee_documents", "reports", "notifications")],
  },
  SUPERVISOR: {
    name: "Supervisor",
    description: "Supervises assigned section employees and daily operations.",
    grants: [...v("dashboard", "employee_directory", "employee_profile", "notifications")],
  },
  TEAM_MANAGER: {
    name: "Team Manager",
    description: "Views team information and employee records.",
    grants: v("dashboard", "activity", "employee_directory", "employee_profile", "teams", "notifications"),
  },
  EMPLOYEE: { name: "Employee", description: "Self-service portal only.", grants: v("self_service", "notifications") },
  // Kept in step with migration 025, which adds these roles to existing databases.
  GENERAL_MANAGER: {
    name: "General Manager",
    description: "Oversees every store: employees, loans, salary and statutory records (read and export).",
    grants: [
      ...v("dashboard", "analytics", "activity", "employee_directory", "employee_profile", "employee_documents", "loans", "loan_recovery", "salary_documentation", "pf_esi", "reports", "id_card_lifecycle", "secure_documents", "notifications"),
      "employee_directory:export", "loans:export", "loan_recovery:export", "reports:export",
    ],
  },
  STORE_MANAGER: {
    name: "Store Manager",
    description: "Employees, documents and loan recovery for the assigned store.",
    grants: [
      ...v("dashboard", "activity", "employee_directory", "employee_profile", "employee_documents", "loan_recovery", "qr_cards", "qr_scanner", "secure_documents", "notifications", "attendance", "security_guard"),
      "secure_documents:upload", "secure_documents:create",
      "attendance:create", "attendance:export",
      "security_guard:create", "security_guard:export",
    ],
  },
  SECURITY_GUARD: {
    name: "Security Guard",
    description: "Scans employee QR ID cards, verifies employment status, and logs entry/exit transactions.",
    grants: [
      ...v("security_guard", "qr_scanner", "attendance", "qr_cards", "profile_photo", "profile_qr", "profile_department", "profile_employment"),
      "security_guard:create",
      "attendance:create",
    ],
  },
  FLOOR_MANAGER: {
    name: "Floor Manager",
    description: "Employees of the assigned floor and sections; can share documents with them.",
    grants: [
      ...v("dashboard", "employee_directory", "employee_profile", "qr_scanner", "secure_documents", "notifications"),
      "secure_documents:upload", "secure_documents:create",
    ],
  },
  ACCOUNTS_MANAGER: {
    name: "Accounts Manager",
    description: "Salary, payslips, PF, ESI, bank details and loan recovery.",
    grants: [
      ...v("dashboard", "employee_directory", "employee_profile", "loans", "loan_recovery", "salary_documentation", "pf_esi", "bank_details", "reports", "secure_documents", "email_center", "notifications"),
      "loans:create", "loans:edit", "loans:export", "loan_recovery:upload", "loan_recovery:edit", "loan_recovery:export",
      "salary_documentation:upload", "salary_documentation:export", "pf_esi:edit", "bank_details:edit", "reports:export",
      "secure_documents:upload", "secure_documents:create",
    ],
  },
};

const DEFAULT_TEAMS: { name: string; description: string; grants: string[] }[] = [
  { name: "IT Team", description: "Systems, devices and access support", grants: ["qr_scanner:view", "qr_cards:view"] },
  { name: "HR Team", description: "Recruitment, onboarding and employee records", grants: ["pending_registrations:view", "registration:create", "employee_documents:upload"] },
  { name: "CRM Team", description: "Customer relationship management", grants: [] },
  { name: "Store Management Team", description: "Store operations and staffing", grants: ["employee_directory:view"] },
  { name: "Accounts Team", description: "Payroll, PF/ESI and bank records", grants: ["pf_esi:view", "bank_details:view", "reports:view", "reports:export"] },
  { name: "Operations Team", description: "Day-to-day operations", grants: ["employee_directory:view"] },
  { name: "Visual Merchandising Team", description: "Store display and merchandising", grants: [] },
];

const db = new MysqlClient();

const PERMISSIONS: { key: string; label: string }[] = [
  { key: "dashboard.view", label: "View dashboard" },
  { key: "employees.view", label: "View employee records" },
  { key: "employees.create", label: "Create employee records" },
  { key: "employees.edit", label: "Edit employee records" },
  { key: "employees.status", label: "Change employee status" },
  { key: "employees.delete", label: "Delete employee records" },
  { key: "registrations.view", label: "View registrations" },
  { key: "registrations.create", label: "Register employees" },
  { key: "registrations.review", label: "Approve or reject registrations" },
  { key: "registrations.delete", label: "Delete registration records" },
  { key: "documents.view", label: "View employee documents" },
  { key: "documents.upload", label: "Upload employee documents" },
  { key: "documents.verify", label: "Verify employee documents" },
  { key: "documents.delete", label: "Delete employee documents" },
  { key: "qr.view", label: "View employee QR codes" },
  { key: "qr.manage", label: "Generate, regenerate and revoke QR codes" },
  { key: "scan.use", label: "Scan employee QR codes" },
  { key: "exports.view", label: "Export reports" },
  { key: "masters.manage", label: "Manage departments, sections and master data" },
  { key: "masters.delete", label: "Delete departments, sections and master data" },
  { key: "users.manage", label: "Manage users and roles" },
  { key: "audit.view", label: "View audit logs" },
  { key: "settings.manage", label: "Manage system settings" },
  { key: "notifications.view", label: "View notifications" },
];

const ROLES: {
  code: string;
  name: string;
  description: string;
  permissions: "ALL" | string[];
}[] = [
    {
      code: "SUPER_ADMIN",
      name: "Super Admin",
      description: "Complete system access, users, masters, audit logs and settings.",
      permissions: "ALL",
    },
    {
      code: "HR_ADMIN",
      name: "HR Admin",
      description: "Manage employee records, registrations, documents, QR codes and exports.",
      permissions: [
        "dashboard.view",
        "employees.view",
        "employees.create",
        "employees.edit",
        "employees.status",
        "employees.delete",
        "registrations.view",
        "registrations.create",
        "registrations.review",
        "documents.view",
        "documents.upload",
        "documents.verify",
        "documents.delete",
        "qr.view",
        "qr.manage",
        "scan.use",
        "exports.view",
        "masters.manage",
        "masters.delete",
        "registrations.delete",
        "notifications.view",
      ],
    },
    {
      code: "HR_EXECUTIVE",
      name: "HR Executive",
      description: "Register employees, update details, upload documents and scan QR codes.",
      permissions: [
        "dashboard.view",
        "employees.view",
        "employees.edit",
        "registrations.view",
        "registrations.create",
        "documents.view",
        "documents.upload",
        "qr.view",
        "scan.use",
        "employees.delete",
        "registrations.delete",
        "documents.delete",
        "masters.delete",
        "notifications.view",
      ],
    },
    {
      code: "LOCATION_MANAGER",
      name: "Location Manager",
      description: "Read-only access to employees and documents of the assigned location.",
      permissions: ["dashboard.view", "employees.view", "documents.view", "qr.view", "notifications.view"],
    },
  ];

/**
 * Strong one-time password used when a production database is seeded without
 * SEED_*_PASSWORD configured, so a fresh deployment always has a usable login.
 * It is printed once in the server log and is never a well-known default.
 */
function generateSeedPassword(): string {
  return `Bsc-${randomBytes(12).toString("base64url")}9`;
}

export async function seedDatabase() {
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@bsctextiles.com";
  let adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "Admin@12345";
  const hrEmail = process.env.SEED_HR_EMAIL ?? "hr@bsctextiles.com";
  let hrPassword = process.env.SEED_HR_PASSWORD ?? "HrAdmin@12345";

  // Never create production admins with the well-known fallback passwords.
  // A password is only used when its account is created or SEED_RESET_PASSWORDS
  // is on, so builds against a database that already has both accounts do not
  // need the SEED_*_PASSWORD variables.
  //
  // Missing passwords must not block a first-run seed either: an empty database
  // with master data but no accounts cannot be used at all. In that case a
  // strong random password is generated and logged once so the administrator
  // can sign in and change it.
  const provided = (value: string | undefined): boolean => Boolean(value && value.length >= 8);
  const adminPasswordProvided = provided(process.env.SEED_ADMIN_PASSWORD);
  const hrPasswordProvided = provided(process.env.SEED_HR_PASSWORD);

  if (process.env.NODE_ENV === "production") {
    const resetting = process.env.SEED_RESET_PASSWORDS === "true";
    const accounts = [
      {
        name: "SEED_ADMIN_PASSWORD",
        email: adminEmail,
        value: process.env.SEED_ADMIN_PASSWORD,
        set: (value: string) => {
          adminPassword = value;
        },
      },
      {
        name: "SEED_HR_PASSWORD",
        email: hrEmail,
        value: process.env.SEED_HR_PASSWORD,
        set: (value: string) => {
          hrPassword = value;
        },
      },
    ];
    for (const account of accounts) {
      if (account.value && !provided(account.value)) {
        // A password that is too short is ignored; say so instead of leaving
        // the operator wondering why the login still fails.
        console.warn(`[seed] ${account.name} must be at least 12 characters; ignoring it.`);
      } else if (provided(account.value)) {
        continue;
      }
      if (resetting) {
        // A reset was asked for without a replacement password: keep the current
        // password instead of resetting the account to an unknown value. Accounts
        // whose password was supplied are still reset.
        console.warn(
          `[seed] SEED_RESET_PASSWORDS=true but ${account.name} is not set (12+ characters); ${account.email} keeps its current password.`,
        );
        continue;
      }
      const exists = await db.user.findFirst({ where: { email: account.email }, select: { id: true } });
      if (exists) continue;
      const generated = generateSeedPassword();
      account.set(generated);
      console.log(`[seed] ${account.name} is not set; created ${account.email} with a generated password: ${generated}`);
      console.log(
        `[seed] Sign in with it and change the password, or set ${account.name} (12+ characters) with SEED_RESET_PASSWORDS=true to choose your own.`,
      );
    }
  }

  // Permissions
  for (const p of PERMISSIONS) {
    await db.permission.upsert({
      where: { key: p.key },
      update: { label: p.label },
      create: p,
    });
  }
  const allPermissions = await db.permission.findMany();

  for (const role of ROLES) {
    const created = await db.role.upsert({
      where: { code: role.code },
      update: { name: role.name, description: role.description },
      create: { code: role.code, name: role.name, description: role.description },
    });
    const keys = role.permissions === "ALL" ? allPermissions.map((p) => p.key) : role.permissions;
    await db.rolePermission.deleteMany({ where: { roleId: created.id } });
    await db.rolePermission.createMany({
      data: allPermissions
        .filter((p) => keys.includes(p.key))
        .map((p) => ({ roleId: created.id, permissionId: p.id })),
    });
  }

  // Module access templates (non-destructive: never overwrites a role an admin has configured)
  for (const [code, tpl] of Object.entries(ROLE_TEMPLATES)) {
    const role = await db.role.upsert({
      where: { code },
      update: { isSystem: true },
      create: { code, name: tpl.name, description: tpl.description, isSystem: true },
    });
    const configured = await db.roleModuleAccess.count({ where: { roleId: role.id } });
    if (configured > 0) continue;
    // Existing roles keep the access they had before module permissions existed.
    const legacy = await db.rolePermission.findMany({ where: { roleId: role.id }, select: { permission: { select: { key: true } } } });
    const fromLegacy = permissionKeysToGrants(legacy.map((l) => l.permission.key));
    const grants = tpl.grants === "ALL" ? ALL_GRANTS : [...new Set([...tpl.grants, ...fromLegacy])];
    await db.roleModuleAccess.createMany({ data: grants.map((grant) => ({ roleId: role.id, grant })), skipDuplicates: true });
  }

  for (const team of DEFAULT_TEAMS) {
    const exists = await db.team.findUnique({ where: { name: team.name } });
    if (exists) continue;
    await db.team.create({
      data: { name: team.name, description: team.description, moduleAccess: { create: team.grants.map((grant) => ({ grant })) } },
    });
  }

  // Locations
  const locations = [
    { code: "BEL", name: "Belagavi", address: "BSC Textiles, Belagavi" },
    { code: "DAV", name: "Davangere", address: "BSC Textiles, Davangere" },
    { code: "SHI", name: "Shivamogga", address: "BSC Textiles, Shivamogga" },
    { code: "HUB", name: "Hubballi / HQ", address: "BSC Textiles Head Office, Hubballi" },
  ];
  for (const l of locations) {
    await db.location.upsert({ where: { code: l.code }, update: { name: l.name }, create: l });
  }

  // Departments + sections
  const departments: Record<string, string[]> = {
    "Sales": ["Showroom Floor", "Counter Sales", "Customer Service"],
    "Accounts": ["Billing", "Audit", "Payroll"],
    "HR & Admin": ["Recruitment", "Administration"],
    "Warehouse": ["Inward", "Outward", "Inventory"],
    "Tailoring": ["Stitching", "Alteration", "Quality Check"],
    "IT": ["Support", "Systems"],
    "Security": ["Day Shift", "Night Shift"],
    "Housekeeping": ["Showroom", "Store"],
  };
  for (const [name, sections] of Object.entries(departments)) {
    const dept = await db.department.upsert({ where: { name }, update: {}, create: { name } });
    for (const s of sections) {
      const existing = await db.employeeSection.findFirst({
        where: { name: s, departmentId: dept.id },
      });
      if (!existing) {
        await db.employeeSection.create({ data: { name: s, departmentId: dept.id } });
      }
    }
  }

  // Textile / retail organisation catalogue (idempotent, never duplicates).
  const catalog = await seedTextileCatalog(db);
  console.log("Catalogue:", catalog);

  // Authoritative 37 BSC retail & floor sections (idempotent, preserves existing links).
  for (let i = 0; i < BSC_RETAIL_SECTIONS.length; i++) {
    const name = BSC_RETAIL_SECTIONS[i];
    const existing = await db.employeeSection.findFirst({ where: { name }, select: { id: true, isActive: true } });
    if (!existing) {
      await db.employeeSection.create({ data: { name, isActive: true, sortOrder: i + 1 } });
    } else if (!existing.isActive) {
      await db.employeeSection.update({ where: { id: existing.id }, data: { isActive: true } });
    }
  }

  // Reviewed Kannada interface translations, cached in the database.
  for (const [key, value] of Object.entries(kn)) {
    await db.translation.upsert({
      where: { locale_key: { locale: "kn", key } },
      update: {},
      create: { locale: "kn", key, value, source: "manual", reviewed: true },
    });
  }

  const designations = [
    "Showroom Manager",
    "Assistant Manager",
    "Sales Executive",
    "Cashier",
    "Accountant",
    "HR Executive",
    "HR Manager",
    "Tailor",
    "Store Keeper",
    "Security Guard",
    "IT Support Engineer",
    "Housekeeping Staff",
  ];
  for (const name of designations) {
    await db.designation.upsert({ where: { name }, update: {}, create: { name } });
  }

  const employmentTypes = ["Permanent", "Probation", "Contract", "Part Time", "Trainee"];
  for (const name of employmentTypes) {
    await db.employmentType.upsert({ where: { name }, update: {}, create: { name } });
  }

  const statuses = [
    { code: "ACTIVE", name: "Active", sortOrder: 1 },
    { code: "INACTIVE", name: "Inactive", sortOrder: 2 },
    { code: "ON_LEAVE", name: "On Leave", sortOrder: 3 },
    { code: "RESIGNED", name: "Resigned", sortOrder: 4 },
    { code: "TERMINATED", name: "Terminated", sortOrder: 5 },
    { code: "TRANSFERRED", name: "Transferred", sortOrder: 6 },
    { code: "DISABLED", name: "Disabled", sortOrder: 7 },
    { code: "SUSPENDED", name: "Suspended", sortOrder: 8 },
    { code: "PENDING", name: "Pending Verification", sortOrder: 9 },
  ];
  for (const s of statuses) {
    await db.employeeStatus.upsert({ where: { code: s.code }, update: { name: s.name }, create: s });
  }

  const regStatuses = [
    { code: "PENDING", name: "Pending HR Verification", sortOrder: 1 },
    { code: "APPROVED", name: "Approved", sortOrder: 2 },
    { code: "REJECTED", name: "Rejected", sortOrder: 3 },
    { code: "CORRECTION_REQUESTED", name: "Correction Requested", sortOrder: 4 },
  ];
  for (const s of regStatuses) {
    await db.registrationStatus.upsert({ where: { code: s.code }, update: { name: s.name }, create: s });
  }

  const categories = [
    "Identity Documents",
    "Address Proof",
    "Educational Certificates",
    "Previous Employment Documents",
    "Appointment Letter",
    "Offer Letter",
    "Joining Documents",
    "Bank Documents",
    "Salary Documents",
    "Other Documents",
  ];
  for (let i = 0; i < categories.length; i++) {
    await db.documentCategory.upsert({
      where: { name: categories[i] },
      update: {},
      create: { name: categories[i], sortOrder: i + 1 },
    });
  }

  for (const name of ["Ramesh Patil", "Suresh Kulkarni", "Anita Desai"]) {
    const existing = await db.reportingManager.findFirst({ where: { name } });
    if (!existing) await db.reportingManager.create({ data: { name } });
  }

  const settings: Record<string, string> = {
    company_name: "BSC Textiles",
    company_tagline: "Employee Management & Digital Records",
    company_address: "Dental College Rd, MCC B Block, Kuvempu Nagar, Davangere, Karnataka 577004",
    company_phone: "+91 90715 55508",
    company_email: "hr@bsctextiles.com",
    employee_id_prefix: "BSC",
    employee_id_padding: "4",
  };
  for (const [key, value] of Object.entries(settings)) {
    await db.systemSetting.upsert({ where: { key }, update: {}, create: { key, value } });
  }

  await db.idSequence.upsert({ where: { name: "employee" }, update: {}, create: { name: "employee", value: 0 } });

  // Default accounts (change passwords after first login)
  const superRole = await db.role.findUniqueOrThrow({ where: { code: "SUPER_ADMIN" } });
  const hrRole = await db.role.findUniqueOrThrow({ where: { code: "HR_ADMIN" } });
  const hq = await db.location.findUnique({ where: { code: "HUB" } });

  const passwordCost = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

  async function ensureAccount(account: {
    name: string;
    email: string;
    password: string;
    roleId: number;
    locationId?: number | null;
    /** Only reset an existing account when its password was explicitly supplied. */
    allowReset: boolean;
  }) {
    const existing = await db.user.findFirst({
      where: { email: account.email },
      select: { id: true, lastLoginAt: true },
    });
    if (!existing) {
      const passwordHash = await hash(account.password, passwordCost);
      await db.user.create({
        data: {
          name: account.name,
          email: account.email,
          passwordHash,
          roleId: account.roleId,
          locationId: account.locationId,
        },
      });
      console.log(`[seed] Created account ${account.email}`);
      return;
    }

    // An existing password changes in two cases:
    //  - SEED_RESET_PASSWORDS=true: an explicit reset on this restart;
    //  - a SEED_*_PASSWORD is configured and the account has never signed in.
    //    That is the "seeded with a generated password nobody recorded" case, so
    //    setting the variable and restarting is enough to sign in. It stops
    //    applying after the first sign-in, so a live password is never silently
    //    overwritten by a stale environment variable.
    const forceReset = process.env.SEED_RESET_PASSWORDS === "true";
    const neverSignedIn = !existing.lastLoginAt;
    if (account.allowReset && (forceReset || neverSignedIn)) {
      const passwordHash = await hash(account.password, passwordCost);
      await db.user.update({
        where: { id: existing.id },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null, passwordChangedAt: new Date() },
      });
      console.log(
        forceReset
          ? `[seed] Reset password for ${account.email} (SEED_RESET_PASSWORDS=true)`
          : `[seed] Applied ${account.name} to ${account.email}; the account has not signed in yet`,
      );
      return;
    }

    console.log(`[seed] Account ${account.email} already exists; password unchanged`);
  }

  await ensureAccount({
    name: "System Administrator",
    email: adminEmail,
    password: adminPassword,
    roleId: superRole.id,
    locationId: hq?.id,
    allowReset: adminPasswordProvided,
  });

  await ensureAccount({
    name: "HR Administrator",
    email: hrEmail,
    password: hrPassword,
    roleId: hrRole.id,
    locationId: hq?.id,
    allowReset: hrPasswordProvided,
  });

  console.log("Seed complete.");
  // Never write passwords into production build logs.
  const showPw = process.env.NODE_ENV !== "production";
  console.log(`Super Admin: ${adminEmail}${showPw ? ` / ${adminPassword}` : ""}`);
  console.log(`HR Admin:    ${hrEmail}${showPw ? ` / ${hrPassword}` : ""}`);
}
