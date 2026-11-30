import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { seedTextileCatalog } from "./catalog-data";
import { kn } from "../../backend/lib/i18n/dictionary";

const prisma = new PrismaClient();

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
  { key: "documents.view", label: "View employee documents" },
  { key: "documents.upload", label: "Upload employee documents" },
  { key: "documents.verify", label: "Verify employee documents" },
  { key: "documents.delete", label: "Delete employee documents" },
  { key: "qr.view", label: "View employee QR codes" },
  { key: "qr.manage", label: "Generate, regenerate and revoke QR codes" },
  { key: "scan.use", label: "Scan employee QR codes" },
  { key: "exports.view", label: "Export reports" },
  { key: "masters.manage", label: "Manage departments, sections and master data" },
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

async function main() {
  // Permissions
  for (const p of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key: p.key },
      update: { label: p.label },
      create: p,
    });
  }
  const allPermissions = await prisma.permission.findMany();

  for (const role of ROLES) {
    const created = await prisma.role.upsert({
      where: { code: role.code },
      update: { name: role.name, description: role.description },
      create: { code: role.code, name: role.name, description: role.description },
    });
    const keys = role.permissions === "ALL" ? allPermissions.map((p) => p.key) : role.permissions;
    await prisma.rolePermission.deleteMany({ where: { roleId: created.id } });
    await prisma.rolePermission.createMany({
      data: allPermissions
        .filter((p) => keys.includes(p.key))
        .map((p) => ({ roleId: created.id, permissionId: p.id })),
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
    await prisma.location.upsert({ where: { code: l.code }, update: { name: l.name }, create: l });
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
    const dept = await prisma.department.upsert({ where: { name }, update: {}, create: { name } });
    for (const s of sections) {
      const existing = await prisma.employeeSection.findFirst({
        where: { name: s, departmentId: dept.id },
      });
      if (!existing) {
        await prisma.employeeSection.create({ data: { name: s, departmentId: dept.id } });
      }
    }
  }

  // Textile / retail organisation catalogue (idempotent, never duplicates).
  const catalog = await seedTextileCatalog(prisma);
  console.log("Catalogue:", catalog);

  // Reviewed Kannada interface translations, cached in the database.
  for (const [key, value] of Object.entries(kn)) {
    await prisma.translation.upsert({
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
    await prisma.designation.upsert({ where: { name }, update: {}, create: { name } });
  }

  const employmentTypes = ["Permanent", "Probation", "Contract", "Part Time", "Trainee"];
  for (const name of employmentTypes) {
    await prisma.employmentType.upsert({ where: { name }, update: {}, create: { name } });
  }

  const statuses = [
    { code: "ACTIVE", name: "Active", sortOrder: 1 },
    { code: "INACTIVE", name: "Inactive", sortOrder: 2 },
    { code: "ON_LEAVE", name: "On Leave", sortOrder: 3 },
    { code: "RESIGNED", name: "Resigned", sortOrder: 4 },
    { code: "TERMINATED", name: "Terminated", sortOrder: 5 },
  ];
  for (const s of statuses) {
    await prisma.employeeStatus.upsert({ where: { code: s.code }, update: { name: s.name }, create: s });
  }

  const regStatuses = [
    { code: "PENDING", name: "Pending HR Verification", sortOrder: 1 },
    { code: "APPROVED", name: "Approved", sortOrder: 2 },
    { code: "REJECTED", name: "Rejected", sortOrder: 3 },
    { code: "CORRECTION_REQUESTED", name: "Correction Requested", sortOrder: 4 },
  ];
  for (const s of regStatuses) {
    await prisma.registrationStatus.upsert({ where: { code: s.code }, update: { name: s.name }, create: s });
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
    await prisma.documentCategory.upsert({
      where: { name: categories[i] },
      update: {},
      create: { name: categories[i], sortOrder: i + 1 },
    });
  }

  for (const name of ["Ramesh Patil", "Suresh Kulkarni", "Anita Desai"]) {
    const existing = await prisma.reportingManager.findFirst({ where: { name } });
    if (!existing) await prisma.reportingManager.create({ data: { name } });
  }

  const settings: Record<string, string> = {
    company_name: "BSC Textiles",
    company_tagline: "Employee Management & Digital Records",
    company_address: "BSC Textiles, Hubballi, Karnataka",
    company_phone: "+91 00000 00000",
    company_email: "hr@bsctextiles.com",
    employee_id_prefix: "BSC",
    employee_id_padding: "4",
  };
  for (const [key, value] of Object.entries(settings)) {
    await prisma.systemSetting.upsert({ where: { key }, update: {}, create: { key, value } });
  }

  await prisma.idSequence.upsert({ where: { name: "employee" }, update: {}, create: { name: "employee", value: 0 } });

  // Default accounts (change passwords after first login)
  const superRole = await prisma.role.findUniqueOrThrow({ where: { code: "SUPER_ADMIN" } });
  const hrRole = await prisma.role.findUniqueOrThrow({ where: { code: "HR_ADMIN" } });
  const hq = await prisma.location.findUnique({ where: { code: "HUB" } });

  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@bsctextiles.com";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "Admin@12345";
  const hrEmail = process.env.SEED_HR_EMAIL ?? "hr@bsctextiles.com";
  const hrPassword = process.env.SEED_HR_PASSWORD ?? "HrAdmin@12345";

  const passwordHash = await hash(adminPassword, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      name: "System Administrator",
      email: adminEmail,
      passwordHash,
      roleId: superRole.id,
      locationId: hq?.id,
    },
  });

  const hrHash = await hash(hrPassword, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  await prisma.user.upsert({
    where: { email: hrEmail },
    update: {},
    create: {
      name: "HR Administrator",
      email: hrEmail,
      passwordHash: hrHash,
      roleId: hrRole.id,
      locationId: hq?.id,
    },
  });

  console.log("Seed complete.");
  // Never write passwords into production build logs.
  const showPw = process.env.NODE_ENV !== "production";
  console.log(`Super Admin: ${adminEmail}${showPw ? ` / ${adminPassword}` : ""}`);
  console.log(`HR Admin:    ${hrEmail}${showPw ? ` / ${hrPassword}` : ""}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
