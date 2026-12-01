import type { MysqlClient as PrismaClient } from "../../backend/database/mysql-client";
import crypto from "node:crypto";

const prisma = new PrismaClient();

const CATEGORIES = [
  // A. Personal Documents
  { group: "PERSONAL", code: "PERSONAL_AADHAAR", name: "Aadhaar Card", description: "Government issued Aadhaar card copy", isMandatory: true, sortOrder: 1 },
  { group: "PERSONAL", code: "PERSONAL_PAN", name: "PAN Card", description: "Income Tax PAN card", isMandatory: true, sortOrder: 2 },
  { group: "PERSONAL", code: "PERSONAL_PASSPORT", name: "Passport", description: "Passport bio page copy", isMandatory: false, sortOrder: 3 },
  { group: "PERSONAL", code: "PERSONAL_DL", name: "Driving Licence", description: "Motor driving licence", isMandatory: false, sortOrder: 4 },
  { group: "PERSONAL", code: "PERSONAL_VOTER_ID", name: "Voter ID", description: "Election Commission voter identity card", isMandatory: false, sortOrder: 5 },
  { group: "PERSONAL", code: "PERSONAL_PHOTO", name: "Employee Photograph", description: "Passport size color photograph", isMandatory: true, sortOrder: 6 },
  { group: "PERSONAL", code: "PERSONAL_ADDRESS_PROOF", name: "Address Proof", description: "Electricity / Water / Domicile bill", isMandatory: false, sortOrder: 7 },
  { group: "PERSONAL", code: "PERSONAL_OTHER", name: "Other Personal Documents", description: "Other personal identification records", isMandatory: false, sortOrder: 8 },

  // B. Education Documents
  { group: "EDUCATION", code: "EDU_10TH", name: "10th Certificate", description: "Secondary school certificate / marks card", isMandatory: true, sortOrder: 10 },
  { group: "EDUCATION", code: "EDU_12TH", name: "12th Certificate", description: "Higher secondary / PUC marks card", isMandatory: false, sortOrder: 11 },
  { group: "EDUCATION", code: "EDU_DEGREE", name: "Degree Certificate", description: "Bachelor or Master degree certificate", isMandatory: false, sortOrder: 12 },
  { group: "EDUCATION", code: "EDU_DIPLOMA", name: "Diploma Certificate", description: "Polytechnic / Vocational diploma certificate", isMandatory: false, sortOrder: 13 },
  { group: "EDUCATION", code: "EDU_TECH", name: "Technical Certificates", description: "Textile machinery / IT / Trade certifications", isMandatory: false, sortOrder: 14 },
  { group: "EDUCATION", code: "EDU_OTHER", name: "Other Education Documents", description: "Other scholastic or training certificates", isMandatory: false, sortOrder: 15 },

  // C. Employment Documents
  { group: "EMPLOYMENT", code: "EMP_EXP_LETTER", name: "Previous Company Experience Letter", description: "Service / experience certificate from prior employers", isMandatory: false, sortOrder: 20 },
  { group: "EMPLOYMENT", code: "EMP_RELIEVING", name: "Relieving Letter", description: "Relieving letter from immediate prior employer", isMandatory: false, sortOrder: 21 },
  { group: "EMPLOYMENT", code: "EMP_APPOINTMENT", name: "Appointment Letter", description: "Original letter of appointment", isMandatory: false, sortOrder: 22 },
  { group: "EMPLOYMENT", code: "EMP_OFFER", name: "Offer Letter", description: "Signed job offer letter", isMandatory: false, sortOrder: 23 },
  { group: "EMPLOYMENT", code: "EMP_SALARY_CERT", name: "Salary Certificate", description: "Last drawn payslip or salary certificate", isMandatory: false, sortOrder: 24 },
  { group: "EMPLOYMENT", code: "EMP_RECORDS", name: "Previous Employment Records", description: "Other previous company employment documents", isMandatory: false, sortOrder: 25 },

  // D. PF and ESI Documents
  { group: "PF_ESI", code: "PF_REG_DETAILS", name: "PF Registration Details", description: "Provident fund enrollment and declaration form", isMandatory: false, sortOrder: 30 },
  { group: "PF_ESI", code: "PF_UAN", name: "UAN Number Document", description: "Universal Account Number card or printout", isMandatory: false, sortOrder: 31 },
  { group: "PF_ESI", code: "PF_MEMBER_ID", name: "PF Member ID", description: "EPFO Member ID document", isMandatory: false, sortOrder: 32 },
  { group: "PF_ESI", code: "PF_PASSBOOK_STMT", name: "PF Passbook Statement", description: "Latest EPFO passbook / contribution statement", isMandatory: false, sortOrder: 33 },
  { group: "PF_ESI", code: "PF_NOMINATION_FORM", name: "PF Nomination Form", description: "Form 2 / e-Nomination filing receipt", isMandatory: false, sortOrder: 34 },
  { group: "PF_ESI", code: "ESI_REG_DETAILS", name: "ESI Registration Details", description: "ESIC registration form / Pehchan document", isMandatory: false, sortOrder: 35 },
  { group: "PF_ESI", code: "ESI_INSURANCE_NO", name: "ESIC Insurance Number Document", description: "ESI insurance number confirmation sheet", isMandatory: false, sortOrder: 36 },
  { group: "PF_ESI", code: "ESI_CARD", name: "ESI Card", description: "ESIC Pehchan smart card copy", isMandatory: false, sortOrder: 37 },
  { group: "PF_ESI", code: "ESI_DOCS", name: "ESI Documents", description: "ESI hospital dispensary registration copy", isMandatory: false, sortOrder: 38 },
  { group: "PF_ESI", code: "PF_ESI_SUPPORTING", name: "PF and ESI Supporting Documents", description: "Other statutory declaration forms", isMandatory: false, sortOrder: 39 },

  // E. Bank Documents
  { group: "BANK", code: "BANK_PASSBOOK", name: "Bank Passbook", description: "Front page copy of bank passbook with photo and account details", isMandatory: true, sortOrder: 40 },
  { group: "BANK", code: "BANK_ACCOUNT_DETAILS", name: "Bank Account Details", description: "Official bank mandate / account confirmation letter", isMandatory: false, sortOrder: 41 },
  { group: "BANK", code: "BANK_CANCELLED_CHEQUE", name: "Cancelled Cheque", description: "Personal cancelled cheque leaf showing IFSC and name", isMandatory: false, sortOrder: 42 },
  { group: "BANK", code: "BANK_VERIFICATION_DOC", name: "Bank Verification Document", description: "HR bank account verification slip", isMandatory: false, sortOrder: 43 },
  { group: "BANK", code: "BANK_IFSC_BRANCH", name: "IFSC and Branch Details", description: "Branch IFSC confirmation letter", isMandatory: false, sortOrder: 44 },
  { group: "BANK", code: "BANK_ACCOUNT_HOLDER", name: "Account Holder Name Proof", description: "Proof of exact name match in bank records", isMandatory: false, sortOrder: 45 },
  { group: "BANK", code: "BANK_PROOF", name: "Bank Proof", description: "Bank statement / other bank documentation", isMandatory: false, sortOrder: 46 },

  // F. HR and Company Documents
  { group: "HR_COMPANY", code: "HR_JOB_APP", name: "Job Application", description: "Initial employment job application form", isMandatory: false, sortOrder: 50 },
  { group: "HR_COMPANY", code: "HR_APP_FORM", name: "Employee Application Form", description: "Detailed HR on-boarding application", isMandatory: false, sortOrder: 51 },
  { group: "HR_COMPANY", code: "HR_APPT_ORDER", name: "Appointment Order", description: "Official company appointment order", isMandatory: false, sortOrder: 52 },
  { group: "HR_COMPANY", code: "HR_AGREEMENT", name: "Employment Agreement", description: "Signed employment contract and NDA", isMandatory: false, sortOrder: 53 },
  { group: "HR_COMPANY", code: "HR_CONFIRMATION", name: "Confirmation Letter", description: "Probation completion and confirmation letter", isMandatory: false, sortOrder: 54 },
  { group: "HR_COMPANY", code: "HR_PROMOTION", name: "Promotion Letter", description: "Internal promotion / increment order", isMandatory: false, sortOrder: 55 },
  { group: "HR_COMPANY", code: "HR_WARNING", name: "Warning Letter", description: "Disciplinary warning or show-cause notice", isMandatory: false, sortOrder: 56 },
  { group: "HR_COMPANY", code: "HR_RESIGNATION", name: "Resignation Letter", description: "Formal resignation notice submitted by employee", isMandatory: false, sortOrder: 57 },
  { group: "HR_COMPANY", code: "HR_SETTLEMENT", name: "Full and Final Settlement", description: "Signed F&F calculation and clearance sheet", isMandatory: false, sortOrder: 58 },
  { group: "HR_COMPANY", code: "HR_OTHER", name: "Other HR Documents", description: "Other general HR correspondence", isMandatory: false, sortOrder: 59 },
];

const NEW_PERMISSIONS = [
  { key: "documents.manage_categories", label: "Manage document categories and subcategories" },
  { key: "pf_esi.view", label: "View PF and ESI statutory records" },
  { key: "pf_esi.manage", label: "Manage PF and ESI statutory records" },
  { key: "bank.view", label: "View employee bank records" },
  { key: "bank.manage", label: "Manage employee bank records and passbook" },
  { key: "bank.view_unmasked", label: "View unmasked bank account numbers" },
  { key: "job_applications.view", label: "View job applications" },
  { key: "job_applications.manage", label: "Manage job applications and candidate conversion" },
  { key: "employee.self_service", label: "Access employee self service portal" },
];

export async function seedAdvancedDocumentsAndQr() {
  console.log("Seeding Document Categories & Subcategories...");

  for (const cat of CATEGORIES) {
    await prisma.documentCategory.upsert({
      where: { name: cat.name },
      update: {
        group: cat.group,
        code: cat.code,
        description: cat.description,
        isMandatory: cat.isMandatory,
        sortOrder: cat.sortOrder,
        isActive: true,
      },
      create: {
        name: cat.name,
        group: cat.group,
        code: cat.code,
        description: cat.description,
        isMandatory: cat.isMandatory,
        sortOrder: cat.sortOrder,
        isActive: true,
      },
    });
  }

  console.log(`Seeded ${CATEGORIES.length} document categories.`);

  console.log("Seeding New Permissions...");
  const adminRole = await prisma.role.findUnique({ where: { code: "SUPER_ADMIN" } });
  const hrAdminRole = await prisma.role.findUnique({ where: { code: "HR_ADMIN" } });
  const hrExecRole = await prisma.role.findUnique({ where: { code: "HR_EXECUTIVE" } });

  for (const p of NEW_PERMISSIONS) {
    const perm = await prisma.permission.upsert({
      where: { key: p.key },
      update: { label: p.label },
      create: { key: p.key, label: p.label },
    });

    if (adminRole) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: adminRole.id, permissionId: perm.id } },
        update: {},
        create: { roleId: adminRole.id, permissionId: perm.id },
      });
    }

    if (hrAdminRole) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: hrAdminRole.id, permissionId: perm.id } },
        update: {},
        create: { roleId: hrAdminRole.id, permissionId: perm.id },
      });
    }

    // HR Exec can view and upload
    if (hrExecRole && !["documents.manage_categories", "bank.view_unmasked"].includes(p.key)) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: hrExecRole.id, permissionId: perm.id } },
        update: {},
        create: { roleId: hrExecRole.id, permissionId: perm.id },
      });
    }
  }

  console.log("Seeded permissions.");

  console.log("Checking and backfilling unique QR codes for existing employees...");
  const employees = await prisma.employee.findMany({
    include: {
      qrTokens: { where: { isActive: true } },
    },
  });

  let qrCreated = 0;
  for (const emp of employees) {
    if (emp.qrTokens.length === 0) {
      const token = `QR_${emp.employeeCode}_${crypto.randomBytes(16).toString("hex")}`;
      await prisma.employeeQrToken.create({
        data: {
          employeeId: emp.id,
          token,
          isActive: true,
        },
      });
      qrCreated++;
    }
  }

  console.log(`Verified QR codes. Created ${qrCreated} missing QR codes for employees.`);
}

async function main() {
  try {
    await seedAdvancedDocumentsAndQr();
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && process.argv[1].endsWith("seed_advanced_documents_qr.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
