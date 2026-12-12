import { NextRequest } from "next/server";
import type { DbTypes } from "../database/types";
import { db } from "../lib/db";
import { requireApiUser, handler, HttpError, clientIp } from "../lib/http";
import { writeAudit } from "../lib/audit";
import { noteAudit } from "../lib/audit-trail/context";
import { filtersFromQuery, trackDownload } from "../lib/audit-trail/tracker";
import { employeeWhereFor, registrationWhereFor, assertEmployeeIdInScope, narrow } from "../lib/scope";
import { createCsv, csvResponse } from "../lib/exports/csv";
import { createWorkbook, xlsxResponse, loadEmployeePhotos } from "../lib/exports/xlsx";
import { createTablePdf, createProfilePdf, createEmployeeCardPdf, createRejectedRecordDossierPdf } from "../lib/exports/pdf";
import { getSettings } from "../lib/settings";
import { tryReadLocal } from "../lib/storage";
import { generateQrPng, qrVerifyUrl, createQrToken } from "../lib/qr";
import { formatDate } from "../lib/format";
import { calculateExactExperience } from "../lib/experience";
import { composeAddress, readAddress } from "../lib/address";
import { decryptSecret, maskAccount } from "../lib/crypto";
import type { SessionUser } from "../lib/auth";

type Report =
  | "employees"
  | "master"
  | "personal"
  | "idcard"
  | "id-card-details"
  | "departments"
  | "sections"
  | "locations"
  | "joining"
  | "registrations"
  | "documents"
  | "pf-esi"
  | "bank-verification"
  | "profile"
  | "registration-form"
  | "id-card"
  | "checklist"
  | "rejected-record"
  | "rejected-list";
type Format = "csv" | "xlsx" | "pdf" | "zip";

type Column = { header: string; key: string; width: number; numFmt?: string };

const MAX_ROWS = 10000;
const NOT_AVAILABLE = "Not Available";

/** Reports whose rows are one employee per line: these get identity, photo and address columns in Excel. */
const EMPLOYEE_REPORTS = new Set(["personal", "idcard", "id-card-details", "joining", "documents", "pf-esi", "bank-verification"]);

/** Complete saved address (structured present, then permanent, then the legacy free-text field). */
function employeeAddress(employee: Record<string, unknown>): string {
  const present = composeAddress(readAddress(employee, "present"));
  const permanent = composeAddress(readAddress(employee, "permanent"));
  const legacy = typeof employee.currentAddress === "string" ? employee.currentAddress.trim() : "";
  return present || permanent || legacy || NOT_AVAILABLE;
}

/** Shared Excel identity block: real photo, QR code, ID, name, mobile, full address and branch. */
const identityColumns: Column[] = [
  { header: "Employee Photo", key: "photo", width: 16 },
  { header: "Employee QR Code", key: "qrCode", width: 16 },
  { header: "Employee ID", key: "employeeCode", width: 18 },
  { header: "Employee Name", key: "fullName", width: 24 },
  { header: "Mobile Number", key: "mobile", width: 16, numFmt: "@" },
  { header: "Complete Address", key: "fullAddress", width: 42 },
  { header: "Branch / Location", key: "location", width: 20 },
];
const identityKeys = new Set(["employeeCode", "fullName", "mobile", "location", "photo", "qrCode", "fullAddress"]);

function buildEmployeeWhere(user: SessionUser, p: URLSearchParams): DbTypes.EmployeeWhereInput {
  const where: DbTypes.EmployeeWhereInput = { ...employeeWhereFor(user) };
  const idsParam = p.get("ids")?.trim();
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const sectionId = p.get("sectionId");
  const designationId = p.get("designationId");
  const locationId = p.get("locationId");
  const teamId = p.get("teamId");
  const statusCode = p.get("statusCode");
  const from = p.get("from");
  const to = p.get("to");
  if (idsParam) {
    const ids = idsParam
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length > 0) where.id = { in: ids };
  }
  if (departmentId) where.departmentId = Number(departmentId);
  if (sectionId) where.sectionId = Number(sectionId);
  if (designationId) where.designationId = Number(designationId);
  if (locationId) where.locationId = Number(locationId);
  if (teamId) where.user = { teamId: Number(teamId) };
  narrow(where, employeeWhereFor(user));
  if (statusCode) where.statusCode = statusCode;
  if (from || to) {
    where.joiningDate = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
  }
  if (q) {
    where.OR = [
      { employeeCode: { contains: q } },
      { fullName: { contains: q } },
      { fatherName: { contains: q } },
      { mobile: { contains: q } },
    ];
  }
  return where;
}

async function generateEmployeeQrMap(
  rows: Awaited<ReturnType<typeof loadFullEmployees>>,
  actorUserId: number,
): Promise<Map<number, Uint8Array>> {
  const qrData = new Map<number, Uint8Array>();
  const batchSize = 25;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (r, offset) => {
        const rowIndex = i + offset + 1;
        let token = r.qrTokens[0];
        if (!token) {
          try {
            token = await createQrToken(r.id, actorUserId);
          } catch {
            return;
          }
        }
        if (token) {
          try {
            const qrPng = await generateQrPng(qrVerifyUrl(token.token), 240);
            qrData.set(rowIndex, new Uint8Array(qrPng));
          } catch (err) {
            console.warn(`[export xlsx] Failed to generate QR for ${r.employeeCode}:`, err);
          }
        }
      }),
    );
  }
  return qrData;
}

export async function loadFullEmployees(user: SessionUser, p: URLSearchParams) {
  return db.employee.findMany({
    where: buildEmployeeWhere(user, p),
    orderBy: { employeeCode: "asc" },
    take: MAX_ROWS,
    include: {
      department: true,
      section: true,
      subsection: true,
      designation: true,
      location: true,
      floor: true,
      status: true,
      employmentType: true,
      reportingManager: true,
      user: { include: { team: true } },
      pfDetail: { include: { verifiedBy: true } },
      esiDetail: { include: { verifiedBy: true } },
      bankDetail: { include: { verifiedBy: true } },
      qrTokens: { where: { isActive: true }, take: 1 },
      documents: { where: { isCurrent: true }, include: { category: true } },
    },
  });
}

function tablePdfResponse(
  title: string,
  subtitle: string,
  table: { columns: Column[]; data: Record<string, string>[] },
  settings: Awaited<ReturnType<typeof getSettings>>,
  filename: string,
) {
  return createTablePdf({
    title,
    subtitle,
    company: settings.companyName,
    companyAddress: settings.companyAddress,
    columns: table.columns.map((c) => ({ header: c.header, width: c.width })),
    rows: table.data.map((row) => table.columns.map((c) => row[c.key] ?? "")),
  }).then(
    (pdf) =>
      new Response(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      }),
  );
}

async function exportsImpl(req: NextRequest): Promise<Response> {
  const user = await requireApiUser("exports.view");
  const p = req.nextUrl.searchParams;
  const report = (p.get("report") ?? "master") as Report;
  const format = (p.get("format") ?? "csv") as Format;
  if (!["csv", "xlsx", "pdf", "zip"].includes(format)) throw new HttpError(422, "Unsupported export format");
  const settings = await getSettings();

  // Individual exports
  if (report === "rejected-record") {
    const regId = Number(p.get("id") || p.get("registrationId"));
    if (!regId) throw new HttpError(422, "Select a registration record");
    const reg = await db.employeeRegistration.findUnique({
      where: { id: regId },
      include: {
        department: true,
        section: true,
        designation: true,
        location: true,
        reviewedBy: true,
        documents: true,
      },
    });
    if (!reg) throw new HttpError(404, "Rejected record not found");
    const { assertRegistrationInScope } = await import("../lib/scope");
    await assertRegistrationInScope(user, reg.id);

    const pdf = await createRejectedRecordDossierPdf({
      company: settings.companyName,
      companyAddress: settings.companyAddress,
      registration: {
        referenceNo: reg.referenceNo,
        fullName: reg.fullName,
        guardianRelation: reg.guardianRelation ?? "FATHER",
        fatherName: reg.fatherName,
        mobile: reg.mobile,
        email: reg.email,
        dateOfBirth: reg.dateOfBirth ? formatDate(reg.dateOfBirth) : null,
        gender: reg.gender,
        currentAddress: reg.currentAddress,
        permanentAddress: reg.permanentAddress,
        location: reg.location?.name,
        department: reg.department?.name,
        section: reg.section?.name,
        designation: reg.designation?.name,
        createdAt: reg.createdAt.toISOString(),
        reviewedAt: reg.reviewedAt ? reg.reviewedAt.toISOString() : null,
        reviewedByName: reg.reviewedBy?.name,
        rejectionReason: reg.hrRemarks,
        documents: reg.documents.map((d: any) => ({ title: d.title, fileName: d.fileName })),
      },
    });

    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${reg.referenceNo}-Rejection-Dossier.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (report === "profile" || report === "registration-form" || report === "id-card" || report === "checklist") {
    const employeeId = Number(p.get("employeeId"));
    if (!employeeId) throw new HttpError(422, "Select an employee");
    const employee = await db.employee.findUnique({
      where: { id: employeeId },
      include: {
        department: true,
        section: true,
        designation: true,
        location: true,
        status: true,
        employmentType: true,
        documents: { where: { isCurrent: true }, include: { category: true } },
      },
    });
    if (!employee) throw new HttpError(404, "Employee not found");
    await assertEmployeeIdInScope(user, employee.id);

    if (report === "checklist") {
      const categories = await db.documentCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
      const table: { columns: Column[]; data: Record<string, string>[] } = {
        columns: [
          { header: "Document Category", key: "category", width: 200 },
          { header: "Verification Status", key: "status", width: 120 },
          { header: "Documents Uploaded", key: "count", width: 80 },
        ],
        data: categories.map((cat) => {
          const docs = employee.documents.filter((d: any) => d.categoryId === cat.id);
          return {
            category: cat.name,
            status: docs.length === 0 ? "Missing" : docs.some((d: any) => d.verificationStatus !== "VERIFIED") ? "Pending Verification" : "Verified",
            count: String(docs.length),
          };
        }),
      };
      if (format === "pdf") {
        return tablePdfResponse(`Document Checklist — ${employee.employeeCode}`, employee.fullName, table, settings, `${employee.employeeCode}-checklist.pdf`);
      }
      if (format === "csv") {
        return csvResponse(
          createCsv(table.columns.map((c) => c.header), table.data.map((r) => table.columns.map((c) => r[c.key]))),
          `${employee.employeeCode}-checklist.csv`,
        );
      }
      return xlsxResponse(
        await createWorkbook([{ name: "Checklist", columns: table.columns.map((c) => ({ header: c.header, key: c.key })), rows: table.data }], {
          title: "Document checklist",
          company: settings.companyName,
        }),
        `${employee.employeeCode}-checklist.xlsx`,
      );
    }

    const token = await db.employeeQrToken.findFirst({ where: { employeeId, isActive: true } });
    const qrUrl = token ? qrVerifyUrl(token.token) : null;

    if (report === "id-card") {
      if (!qrUrl) throw new HttpError(409, "This employee has no active QR code. Generate one first.");
      const [qrPng, photo] = await Promise.all([generateQrPng(qrUrl, 400), tryReadLocal(employee.photoPath)]);
      const sideParam = p.get("side");
      const side = sideParam === "front" ? "front" : sideParam === "back" ? "back" : "both";
      const pdf = await createEmployeeCardPdf({
        company: settings.companyName,
        side,
        employee: {
          employeeCode: employee.employeeCode,
          fullName: employee.fullName,
          designation: employee.designation?.name ?? null,
          department: employee.department?.name ?? null,
          section: employee.section?.name ?? null,
          role: employee.employmentType?.name ?? null,
          location: employee.location?.name ?? null,
          locationCode: employee.location?.code ?? null,
          bloodGroup: employee.bloodGroup,
          mobile: employee.mobile,
        },
        qrPng,
        photo,
      });
      return new Response(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${employee.employeeCode}-id-card.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const [photo, qr] = await Promise.all([tryReadLocal(employee.photoPath), qrUrl ? generateQrPng(qrUrl, 300) : null]);
    const pdf = await createProfilePdf({
      company: settings.companyName,
      companyAddress: settings.companyAddress,
      title: report === "registration-form" ? "Employee Registration Form" : "Employee Profile Record",
      employee: {
        employeeCode: employee.employeeCode,
        fullName: employee.fullName,
        guardianRelation: employee.guardianRelation ?? "FATHER",
        fatherName: employee.fatherName,
        mobile: employee.mobile,
        email: employee.email,
        department: employee.department?.name ?? null,
        section: employee.section?.name ?? null,
        designation: employee.designation?.name ?? null,
        location: employee.location?.name ?? null,
        status: employee.status.name,
        joiningDate: employee.joiningDate ? formatDate(employee.joiningDate) : null,
        bloodGroup: employee.bloodGroup,
        gender: employee.gender,
        dateOfBirth: employee.dateOfBirth ? formatDate(employee.dateOfBirth) : null,
        currentAddress: employee.currentAddress,
        highestQualification: employee.highestQualification,
        totalExperience: employee.totalExperience,
        emergencyContactName: employee.emergencyContactName,
        emergencyContactPhone: employee.emergencyContactPhone,
      },
      photo,
      qrUrl,
    });
    void qr;
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${employee.employeeCode}-${report === "registration-form" ? "registration-form" : "profile"}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // 11 Bulk Reports
  let table: { columns: Column[]; data: Record<string, any>[] };
  let title = "";
  let baseFilename = "";

  if (report === "master" || report === "employees") {
    // 1. Comprehensive Employee Master Report (ALL fields in MySQL)
    const rows = await loadFullEmployees(user, p);
    const columns: Column[] = [
      { header: "Serial Number", key: "serialNumber", width: 14 },
      { header: "Employee ID", key: "employeeCode", width: 16 },
      { header: "Photograph", key: "photo", width: 16 },
      { header: "Full Name", key: "fullName", width: 24 },
      { header: "Father / Husband Relation", key: "guardianRelation", width: 22 },
      { header: "Father / Husband Name", key: "fatherName", width: 24 },
      { header: "Date of Birth", key: "dateOfBirth", width: 22, numFmt: "@" },
      { header: "Gender", key: "gender", width: 12 },
      { header: "Blood Group", key: "bloodGroup", width: 12 },
      { header: "Marital Status", key: "maritalStatus", width: 15 },
      { header: "Mobile Number", key: "mobile", width: 18, numFmt: "@" },
      { header: "Alternate Mobile", key: "altMobile", width: 18, numFmt: "@" },
      { header: "Email Address", key: "email", width: 26 },
      { header: "Permanent Address", key: "permanentAddress", width: 34 },
      { header: "Permanent District", key: "district", width: 20 },
      { header: "Permanent State", key: "state", width: 18 },
      { header: "Permanent PIN", key: "pincode", width: 15, numFmt: "@" },
      { header: "Present Address", key: "presentAddress", width: 34 },
      { header: "Location (Showroom)", key: "location", width: 22 },
      { header: "Location Code", key: "locationCode", width: 15 },
      { header: "Department", key: "department", width: 22 },
      { header: "Section", key: "section", width: 20 },
      { header: "Subsection", key: "subsection", width: 20 },
      { header: "Designation", key: "designation", width: 24 },
      { header: "Employee Role", key: "role", width: 18 },
      { header: "Employment Type", key: "employmentType", width: 18 },
      { header: "Joining Date", key: "joiningDate", width: 22, numFmt: "@" },
      { header: "Work Experience (BSC)", key: "bscExperience", width: 28, numFmt: "@" },
      { header: "Employment Status", key: "status", width: 16 },
      { header: "Reporting Manager", key: "manager", width: 22 },
      { header: "Floor Manager", key: "floorManager", width: 20 },
      { header: "Highest Qualification", key: "qualification", width: 22 },
      { header: "Education Details", key: "educationDetails", width: 26 },
      { header: "Total Experience", key: "experience", width: 18 },
      { header: "Previous Company", key: "prevCompany", width: 22 },
      { header: "Previous Experience", key: "previousExperience", width: 24 },
      { header: "Skills", key: "skills", width: 24 },
      { header: "Certifications", key: "certifications", width: 22 },
      { header: "Other Information", key: "otherInformation", width: 22 },
      { header: "Emergency Contact", key: "emergencyName", width: 22 },
      { header: "Emergency Mobile", key: "emergencyPhone", width: 18, numFmt: "@" },
      { header: "Emergency Relation", key: "emergencyRelation", width: 18 },
      { header: "PF UAN", key: "uan", width: 18, numFmt: "@" },
      { header: "PF Member ID", key: "pfMemberId", width: 22, numFmt: "@" },
      { header: "PF Status", key: "pfStatus", width: 16 },
      { header: "ESIC Number", key: "esic", width: 20, numFmt: "@" },
      { header: "ESI Eligibility", key: "esiEligible", width: 16 },
      { header: "ESI Status", key: "esiStatus", width: 16 },
      { header: "Bank Name", key: "bankName", width: 22 },
      { header: "Account Holder Name", key: "accountHolder", width: 24 },
      { header: "Account Number", key: "accountNumber", width: 22, numFmt: "@" },
      { header: "IFSC Code", key: "ifscCode", width: 16, numFmt: "@" },
      { header: "Branch Name", key: "branch", width: 20 },
      { header: "Bank Verification", key: "bankStatus", width: 18 },
      { header: "Unique QR Code", key: "qrCode", width: 16 },
      { header: "QR Verification URL", key: "qrVerifyUrl", width: 34, numFmt: "@" },
      { header: "Active QR Status", key: "qrStatus", width: 16 },
      { header: "Document Count", key: "docCount", width: 15 },
      { header: "Created Date", key: "createdAt", width: 22, numFmt: "@" },
      { header: "Updated Date", key: "updatedAt", width: 22, numFmt: "@" },
    ];

    const data = rows.map((r, idx) => {
      const ext = r.photoPath ? r.photoPath.split(".").pop() || "jpg" : "jpg";
      const activeQr = r.qrTokens[0];
      return {
        serialNumber: idx + 1,
        employeeCode: r.employeeCode,
        photo: r.photoPath ? `photos/${r.employeeCode}.${ext}` : "Not Available",
        fullName: r.fullName,
        guardianRelation: r.guardianRelation === "HUSBAND" ? "Husband" : "Father",
        fatherName: r.fatherName,
        dateOfBirth: formatDate(r.dateOfBirth),
        gender: r.gender ?? "",
        bloodGroup: r.bloodGroup ?? "",
        maritalStatus: r.maritalStatus ?? "",
        mobile: r.mobile,
        altMobile: r.altMobile ?? "",
        email: r.email ?? "",
        permanentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "permanent")) || r.permanentAddress || "Not Available",
        district: r.district ?? "",
        state: r.state ?? "",
        pincode: r.pincode ?? "",
        presentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "present")) || r.currentAddress || "Not Available",
        location: r.location?.name ?? "",
        locationCode: r.location?.code ?? "",
        department: r.department?.name ?? "",
        section: r.section?.name ?? "",
        subsection: r.subsection?.name ?? "",
        designation: r.designation?.name ?? "",
        role: r.employmentType?.name ?? "Permanent Staff",
        employmentType: r.employmentType?.name ?? "",
        joiningDate: formatDate(r.joiningDate),
        bscExperience: calculateExactExperience(r.joiningDate).formatted,
        status: r.status.name,
        manager: r.reportingManager?.name ?? "",
        floorManager: r.assignedFloor ?? "—",
        qualification: r.highestQualification ?? "",
        educationDetails: r.educationDetails ?? "",
        experience: r.totalExperience ?? "",
        prevCompany: r.previousCompany ?? "",
        previousExperience: r.previousExperience ?? "",
        skills: r.skills ?? "",
        certifications: r.certifications ?? "",
        otherInformation: r.otherInformation ?? "",
        emergencyName: r.emergencyContactName ?? "",
        emergencyPhone: r.emergencyContactPhone ?? "",
        emergencyRelation: r.emergencyContactRelation ?? "",
        uan: r.uanNumber || r.pfDetail?.uanNumber || "",
        pfMemberId: r.pfMemberId || r.pfDetail?.pfMemberId || "",
        pfStatus: r.pfDetail?.verificationStatus ?? (r.uanNumber ? "RECORDED" : "—"),
        esic: r.esicNumber || r.esiDetail?.esicNumber || "",
        esiEligible: r.esiDetail?.isEligible !== false ? "Yes" : "No",
        esiStatus: r.esiDetail?.verificationStatus ?? (r.esicNumber ? "RECORDED" : "—"),
        bankName: r.bankName || r.bankDetail?.bankName || "",
        accountHolder: r.accountHolderName || r.bankDetail?.accountHolderName || "",
        accountNumber: r.bankDetail?.accountNumberMasked || maskAccount(decryptSecret(r.accountNumberEnc)) || "",
        ifscCode: r.ifscCode || r.bankDetail?.ifscCode || "",
        branch: r.branch || r.bankDetail?.branchName || "",
        bankStatus: r.bankDetail?.verificationStatus ?? (r.bankName ? "RECORDED" : "—"),
        qrCode: "",
        qrVerifyUrl: activeQr ? qrVerifyUrl(activeQr.token) : "—",
        qrStatus: r.qrTokens.length ? "Active" : "Not Issued",
        docCount: String(r.documents.length),
        createdAt: formatDate(r.createdAt),
        updatedAt: formatDate(r.updatedAt),
      };
    });

    table = { columns, data };
    title = "BSC Textiles — Employee Master Report";
    baseFilename = "BSC_Employee_Master_Report";
  } else if (report === "personal") {
    // 2. Employee Personal Details Report
    const rows = await loadFullEmployees(user, p);
    const columns: Column[] = [
      { header: "Employee ID", key: "employeeCode", width: 85 },
      { header: "Full Name", key: "fullName", width: 130 },
      { header: "Relation", key: "guardianRelation", width: 70 },
      { header: "Father / Husband Name", key: "fatherName", width: 120 },
      { header: "Date of Birth", key: "dateOfBirth", width: 85 },
      { header: "Gender", key: "gender", width: 60 },
      { header: "Blood Group", key: "bloodGroup", width: 60 },
      { header: "Marital Status", key: "maritalStatus", width: 75 },
      { header: "Mobile Number", key: "mobile", width: 90 },
      { header: "Alternate Mobile", key: "altMobile", width: 90 },
      { header: "Email Address", key: "email", width: 130 },
      { header: "Emergency Contact", key: "emergencyName", width: 100 },
      { header: "Emergency Mobile", key: "emergencyPhone", width: 90 },
      { header: "Permanent Address", key: "permanentAddress", width: 180 },
      { header: "Present Address", key: "presentAddress", width: 180 },
    ];
    const data = rows.map((r) => ({
      employeeCode: r.employeeCode,
      fullName: r.fullName,
      guardianRelation: r.guardianRelation === "HUSBAND" ? "Husband" : "Father",
      fatherName: r.fatherName,
      dateOfBirth: formatDate(r.dateOfBirth),
      gender: r.gender ?? "",
      bloodGroup: r.bloodGroup ?? "",
      maritalStatus: r.maritalStatus ?? "",
      mobile: r.mobile,
      altMobile: r.altMobile ?? "",
      email: r.email ?? "",
      emergencyName: r.emergencyContactName ?? "",
      emergencyPhone: r.emergencyContactPhone ?? "",
      permanentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "permanent")) || r.permanentAddress || "Not Available",
      presentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "present")) || r.currentAddress || "Not Available",
    }));
    table = { columns, data };
    title = "BSC Textiles — Employee Personal Details Report";
    baseFilename = "BSC_Employee_Personal_Details";
  } else if (report === "idcard" || report === "id-card-details") {
    // 3. Dedicated Employee ID Card Details Report (STRICTLY ID card fields, no sensitive data)
    const rows = await loadFullEmployees(user, p);
    const columns: Column[] = [
      { header: "Employee ID", key: "employeeCode", width: 85 },
      { header: "Photograph Status", key: "photoStatus", width: 90 },
      { header: "Full Name", key: "fullName", width: 130 },
      { header: "Father / Husband Name", key: "fatherName", width: 120 },
      { header: "Department", key: "department", width: 100 },
      { header: "Section", key: "section", width: 90 },
      { header: "Designation", key: "designation", width: 105 },
      { header: "Assigned Location", key: "location", width: 100 },
      { header: "Joining Date", key: "joiningDate", width: 85 },
      { header: "Mobile Number", key: "mobile", width: 90 },
      { header: "Blood Group", key: "bloodGroup", width: 60 },
      { header: "Status", key: "status", width: 70 },
      { header: "QR Code Token", key: "qrToken", width: 110 },
      { header: "QR Verification URL", key: "qrVerifyUrl", width: 160 },
    ];
    const data = rows.map((r) => {
      const activeQr = r.qrTokens[0];
      return {
        employeeCode: r.employeeCode,
        photoStatus: r.photoPath ? "Available" : "Missing",
        fullName: r.fullName,
        fatherName: r.fatherName,
        department: r.department?.name ?? "",
        section: r.section?.name ?? "",
        designation: r.designation?.name ?? "",
        location: r.location?.name ?? "",
        joiningDate: formatDate(r.joiningDate),
        mobile: r.mobile,
        bloodGroup: r.bloodGroup ?? "",
        status: r.status.name,
        qrToken: activeQr ? activeQr.token : "Not Generated",
        qrVerifyUrl: activeQr ? qrVerifyUrl(activeQr.token) : "—",
      };
    });
    table = { columns, data };
    title = "BSC Textiles — Employee ID Card Details Report";
    baseFilename = "BSC_Employee_ID_Card_Details";
  } else if (report === "departments") {
    // 4. Department-Wise Report
    const departments = await db.department.findMany({
      orderBy: { name: "asc" },
      include: {
        store: true,
        _count: { select: { employees: true } },
        employees: { select: { statusCode: true } },
      },
    });
    table = {
      columns: [
        { header: "Department Name", key: "name", width: 160 },
        { header: "Store Location", key: "location", width: 120 },
        { header: "Total Employees", key: "total", width: 90 },
        { header: "Active Employees", key: "active", width: 90 },
        { header: "On Leave", key: "leave", width: 75 },
        { header: "Resigned / Terminated", key: "inactive", width: 110 },
      ],
      data: departments.map((d) => ({
        name: d.name,
        location: d.store?.name ?? "All Stores",
        total: String(d._count.employees),
        active: String(d.employees.filter((e: any) => e.statusCode === "ACTIVE").length),
        leave: String(d.employees.filter((e: any) => e.statusCode === "ON_LEAVE").length),
        inactive: String(d.employees.filter((e: any) => e.statusCode === "RESIGNED" || e.statusCode === "TERMINATED").length),
      })),
    };
    title = "BSC Textiles — Department-Wise Employee Report";
    baseFilename = "BSC_Department_Wise_Report";
  } else if (report === "sections") {
    // 5. Section-Wise Report
    const sections = await db.employeeSection.findMany({
      orderBy: [{ name: "asc" }],
      include: {
        department: true,
        _count: { select: { employees: true } },
        employees: { select: { statusCode: true } },
      },
    });
    table = {
      columns: [
        { header: "Department", key: "department", width: 140 },
        { header: "Section Name", key: "section", width: 140 },
        { header: "Total Headcount", key: "total", width: 90 },
        { header: "Active Staff", key: "active", width: 90 },
      ],
      data: sections.map((s) => ({
        department: s.department?.name ?? "Unassigned",
        section: s.name,
        total: String(s._count.employees),
        active: String(s.employees.filter((e: any) => e.statusCode === "ACTIVE").length),
      })),
    };
    title = "BSC Textiles — Section-Wise Employee Report";
    baseFilename = "BSC_Section_Wise_Report";
  } else if (report === "locations") {
    // 6. Location-Wise Report
    const locations = await db.location.findMany({
      orderBy: { code: "asc" },
      include: {
        _count: { select: { employees: true, departments: true } },
        employees: { select: { statusCode: true } },
      },
    });
    table = {
      columns: [
        { header: "Showroom / Location", key: "name", width: 140 },
        { header: "Store Code", key: "code", width: 70 },
        { header: "Address", key: "address", width: 160 },
        { header: "Phone", key: "phone", width: 90 },
        { header: "Departments", key: "departments", width: 85 },
        { header: "Total Staff", key: "total", width: 85 },
        { header: "Active Staff", key: "active", width: 85 },
      ],
      data: locations.map((l) => ({
        name: l.name,
        code: l.code,
        address: l.address ?? "—",
        phone: l.phone ?? "—",
        departments: String(l._count.departments),
        total: String(l._count.employees),
        active: String(l.employees.filter((e: any) => e.statusCode === "ACTIVE").length),
      })),
    };
    title = "BSC Textiles — Location-Wise Employee Report";
    baseFilename = "BSC_Location_Wise_Report";
  } else if (report === "joining") {
    // 7. Employee Joining Report
    const rows = await loadFullEmployees(user, p);
    table = {
      columns: [
        { header: "Employee ID", key: "employeeCode", width: 85 },
        { header: "Full Name", key: "fullName", width: 130 },
        { header: "Designation", key: "designation", width: 105 },
        { header: "Department", key: "department", width: 100 },
        { header: "Location", key: "location", width: 90 },
        { header: "Joining Date", key: "joiningDate", width: 85 },
        { header: "Employment Type", key: "employmentType", width: 90 },
        { header: "Reporting Manager", key: "manager", width: 110 },
        { header: "Status", key: "status", width: 70 },
      ],
      data: rows.map((r) => ({
        employeeCode: r.employeeCode,
        fullName: r.fullName,
        designation: r.designation?.name ?? "",
        department: r.department?.name ?? "",
        location: r.location?.name ?? "",
        joiningDate: formatDate(r.joiningDate),
        employmentType: r.employmentType?.name ?? "",
        manager: r.reportingManager?.name ?? "",
        status: r.status.name,
      })),
    };
    title = "BSC Textiles — Employee Joining Report";
    baseFilename = "BSC_Employee_Joining_Report";
  } else if (report === "registrations") {
    // 8. Registration Report
    const where: DbTypes.EmployeeRegistrationWhereInput = {};
    narrow(where, registrationWhereFor(user));
    const status = p.get("status");
    if (status) where.statusCode = status;
    const from = p.get("from");
    const to = p.get("to");
    if (from || to) {
      where.createdAt = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}) };
    }
    const rows = await db.employeeRegistration.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
      include: { status: true, department: true, location: true, reviewedBy: true, approvedEmployee: true },
    });
    table = {
      columns: [
        { header: "Reference No", key: "referenceNo", width: 110 },
        { header: "Applicant Full Name", key: "fullName", width: 130 },
        { header: "Mobile Number", key: "mobile", width: 90 },
        { header: "Location", key: "location", width: 90 },
        { header: "Department", key: "department", width: 100 },
        { header: "Submission Date", key: "createdAt", width: 90 },
        { header: "Approval Status", key: "status", width: 100 },
        { header: "Reviewed By", key: "reviewedBy", width: 100 },
        { header: "Generated ID", key: "employeeCode", width: 85 },
      ],
      data: rows.map((r) => ({
        referenceNo: r.referenceNo,
        fullName: r.fullName,
        mobile: r.mobile,
        location: r.location?.name ?? "",
        department: r.department?.name ?? "",
        createdAt: formatDate(r.createdAt),
        status: r.status.name,
        reviewedBy: r.reviewedBy?.name ?? "Pending",
        employeeCode: r.approvedEmployee?.employeeCode ?? "—",
      })),
    };
    title = "BSC Textiles — Employee Registration Queue Report";
    baseFilename = "BSC_Registration_Report";
  } else if (report === "rejected-list") {
    // Dedicated Rejected Records & Applications Audit Report
    const where: DbTypes.EmployeeRegistrationWhereInput = { statusCode: "REJECTED" };
    const locationId = p.get("locationId");
    if (locationId) where.locationId = Number(locationId);
    const departmentId = p.get("departmentId");
    if (departmentId) where.departmentId = Number(departmentId);
    const { narrow: narrowReg, registrationWhereFor: regScope } = await import("../lib/scope");
    narrowReg(where, regScope(user));

    const from = p.get("from");
    const to = p.get("to");
    if (from || to) {
      where.reviewedAt = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
      };
    }
    const reason = p.get("reason");
    if (reason) where.hrRemarks = { contains: reason };
    const q = p.get("q")?.trim();
    if (q) {
      where.OR = [
        { fullName: { contains: q } },
        { fatherName: { contains: q } },
        { mobile: { contains: q } },
        { referenceNo: { contains: q } },
        { hrRemarks: { contains: q } },
      ];
    }

    const rows = await db.employeeRegistration.findMany({
      where,
      orderBy: { reviewedAt: "desc" },
      take: MAX_ROWS,
      include: { department: true, location: true, section: true, reviewedBy: true },
    });

    table = {
      columns: [
        { header: "Reference No", key: "referenceNo", width: 110 },
        { header: "Candidate Name", key: "fullName", width: 130 },
        { header: "Mobile Number", key: "mobile", width: 95 },
        { header: "Location", key: "location", width: 95 },
        { header: "Department", key: "department", width: 105 },
        { header: "Submission Date", key: "createdAt", width: 90 },
        { header: "Rejection Date", key: "reviewedAt", width: 100 },
        { header: "Rejected By", key: "reviewedBy", width: 110 },
        { header: "Rejection Reason", key: "hrRemarks", width: 180 },
      ],
      data: rows.map((r) => ({
        referenceNo: r.referenceNo,
        fullName: r.fullName,
        mobile: r.mobile,
        location: r.location?.name ?? "—",
        department: r.department?.name ?? "—",
        createdAt: formatDate(r.createdAt),
        reviewedAt: r.reviewedAt ? formatDate(r.reviewedAt) : "—",
        reviewedBy: r.reviewedBy?.name ?? "HR Administrator",
        hrRemarks: r.hrRemarks || "Criteria not met",
      })),
    };
    title = "BSC Textiles — Rejected Registrations Audit Report";
    baseFilename = "BSC_Rejected_Records_Report";
  } else if (report === "documents") {
    // 9. Employee Document Status Report
    const rows = await loadFullEmployees(user, p);
    const categoriesCount = await db.documentCategory.count({ where: { isActive: true } });
    table = {
      columns: [
        { header: "Employee ID", key: "employeeCode", width: 85 },
        { header: "Employee Name", key: "fullName", width: 130 },
        { header: "Department", key: "department", width: 100 },
        { header: "Location", key: "location", width: 90 },
        { header: "Total Uploaded", key: "totalDocs", width: 85 },
        { header: "Verified Documents", key: "verifiedDocs", width: 95 },
        { header: "Pending Verification", key: "pendingDocs", width: 95 },
        { header: "Rejected Documents", key: "rejectedDocs", width: 95 },
        { header: "Missing Categories", key: "missingCategories", width: 95 },
      ],
      data: rows.map((r) => {
        const uniqueCatCount = new Set(r.documents.map((d: any) => d.categoryId)).size;
        return {
          employeeCode: r.employeeCode,
          fullName: r.fullName,
          department: r.department?.name ?? "",
          location: r.location?.name ?? "",
          totalDocs: String(r.documents.length),
          verifiedDocs: String(r.documents.filter((d: any) => d.verificationStatus === "VERIFIED").length),
          pendingDocs: String(r.documents.filter((d: any) => d.verificationStatus === "PENDING").length),
          rejectedDocs: String(r.documents.filter((d: any) => d.verificationStatus === "REJECTED").length),
          missingCategories: String(Math.max(0, categoriesCount - uniqueCatCount)),
        };
      }),
    };
    title = "BSC Textiles — Employee Document Status Report";
    baseFilename = "BSC_Employee_Document_Status_Report";
  } else if (report === "pf-esi") {
    // 10. PF & ESI Statutory Compliance Report
    const rows = await loadFullEmployees(user, p);
    table = {
      columns: [
        { header: "Employee ID", key: "employeeCode", width: 85 },
        { header: "Full Name", key: "fullName", width: 130 },
        { header: "Department", key: "department", width: 100 },
        { header: "Location", key: "location", width: 90 },
        { header: "UAN Number", key: "uan", width: 95 },
        { header: "PF Member ID", key: "pfMemberId", width: 95 },
        { header: "PF Rate", key: "pfRate", width: 65 },
        { header: "PF Verification", key: "pfStatus", width: 85 },
        { header: "ESIC Number", key: "esic", width: 95 },
        { header: "ESI Eligibility", key: "esiEligible", width: 80 },
        { header: "ESI Verification", key: "esiStatus", width: 85 },
      ],
      data: rows.map((r) => ({
        employeeCode: r.employeeCode,
        fullName: r.fullName,
        department: r.department?.name ?? "",
        location: r.location?.name ?? "",
        uan: r.uanNumber || r.pfDetail?.uanNumber || "—",
        pfMemberId: r.pfMemberId || r.pfDetail?.pfMemberId || "—",
        pfRate: `${r.pfDetail?.employeeContributionRate ?? 12}%`,
        pfStatus: r.pfDetail?.verificationStatus ?? (r.uanNumber ? "RECORDED" : "PENDING"),
        esic: r.esicNumber || r.esiDetail?.esicNumber || "—",
        esiEligible: r.esiDetail?.isEligible !== false ? "Eligible" : "Not Applicable",
        esiStatus: r.esiDetail?.verificationStatus ?? (r.esicNumber ? "RECORDED" : "PENDING"),
      })),
    };
    title = "BSC Textiles — PF & ESI Statutory Compliance Report";
    baseFilename = "BSC_PF_ESI_Status_Report";
  } else if (report === "bank-verification") {
    // 11. Employee Bank Verification Report
    const rows = await loadFullEmployees(user, p);
    table = {
      columns: [
        { header: "Employee ID", key: "employeeCode", width: 85 },
        { header: "Full Name", key: "fullName", width: 130 },
        { header: "Department", key: "department", width: 100 },
        { header: "Location", key: "location", width: 90 },
        { header: "Bank Name", key: "bankName", width: 110 },
        { header: "Account Holder Name", key: "accountHolder", width: 120 },
        { header: "Bank Account (Masked)", key: "accountNumber", width: 110 },
        { header: "IFSC Code", key: "ifscCode", width: 85 },
        { header: "Branch Name", key: "branch", width: 90 },
        { header: "Verification Status", key: "status", width: 85 },
        { header: "Verified By", key: "verifiedBy", width: 100 },
      ],
      data: rows.map((r) => ({
        employeeCode: r.employeeCode,
        fullName: r.fullName,
        department: r.department?.name ?? "",
        location: r.location?.name ?? "",
        bankName: r.bankName || r.bankDetail?.bankName || "—",
        accountHolder: r.accountHolderName || r.bankDetail?.accountHolderName || "—",
        accountNumber: r.bankDetail?.accountNumberMasked || maskAccount(decryptSecret(r.accountNumberEnc)) || "—",
        ifscCode: r.ifscCode || r.bankDetail?.ifscCode || "—",
        branch: r.branch || r.bankDetail?.branchName || "—",
        status: r.bankDetail?.verificationStatus ?? (r.bankName ? "RECORDED" : "PENDING"),
        verifiedBy: r.bankDetail?.verifiedBy?.name ?? "Pending HR Verification",
      })),
    };
    title = "BSC Textiles — Employee Bank Verification Report";
    baseFilename = "BSC_Employee_Bank_Verification_Report";
  } else {
    throw new HttpError(422, "Unknown report type");
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  noteAudit({ recordCount: table.data.length });

  if (format === "csv") {
    return csvResponse(
      createCsv(
        table.columns.map((c) => c.header),
        table.data.map((row) => table.columns.map((c) => row[c.key] ?? "")),
      ),
      `${baseFilename}_${dateStamp}.csv`,
    );
  }
  if (format === "xlsx") {
    const rows = await loadFullEmployees(user, p);
    const photosById = await loadEmployeePhotos(rows.map((r) => r.id));
    const photoData = new Map<number, Uint8Array>();
    rows.forEach((r, idx) => {
      const buf = photosById.get(r.id);
      if (buf) photoData.set(idx + 1, buf);
    });

    // Generate unique QR codes for each employee in bounded parallel batches
    const qrData = await generateEmployeeQrMap(rows, user.id);
    noteAudit({ recordCount: rows.length });

    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleCode,
      action: "EXPORT_GENERATED",
      entity: "export",
      details: `Exported ${report} (xlsx) — ${rows.length} employee record(s)`,
      ip: clientIp(req),
      skipLedger: true, // trackDownload records the export phases in the ledger
    });

    if (report === "master" || report === "employees") {
      // Comprehensive Multi-Sheet Workbook for Master / Employee Export
      const categoriesCount = await db.documentCategory.count({ where: { isActive: true } });

      // Sheet 1: 18-Column Employee Directory with Embedded Photographs & QR Codes
      const sheetDirectory = {
        name: "Employee Directory",
        columns: [
          { header: "Employee ID", key: "employeeCode", width: 16 },
          { header: "Employee Photograph", key: "photo", width: 16 },
          { header: "Employee QR Code", key: "qrCode", width: 16 },
          { header: "Employee Name", key: "fullName", width: 24 },
          { header: "Father's / Husband's Name", key: "guardianDisplay", width: 26 },
          { header: "Date of Birth", key: "dateOfBirth", width: 16, numFmt: "@" },
          { header: "Gender", key: "gender", width: 12 },
          { header: "Mobile Number", key: "mobile", width: 16, numFmt: "@" },
          { header: "Email Address", key: "email", width: 26 },
          { header: "Department", key: "department", width: 20 },
          { header: "Team", key: "team", width: 18 },
          { header: "Section", key: "section", width: 18 },
          { header: "Designation", key: "designation", width: 22 },
          { header: "Store Location", key: "location", width: 20 },
          { header: "Permanent Address", key: "permanentAddress", width: 34 },
          { header: "Present Address", key: "presentAddress", width: 34 },
          { header: "Date of Joining", key: "joiningDate", width: 16, numFmt: "@" },
          { header: "Employment Status", key: "status", width: 18 },
        ],
        rows: rows.map((r) => ({
          employeeCode: r.employeeCode,
          photo: "",
          qrCode: "",
          fullName: r.fullName,
          guardianDisplay: `${r.guardianRelation === "HUSBAND" ? "Husband" : "Father"}: ${r.fatherName}`,
          dateOfBirth: formatDate(r.dateOfBirth),
          gender: r.gender ?? "—",
          mobile: r.mobile,
          email: r.email ?? "—",
          department: r.department?.name ?? "—",
          team: r.user?.team?.name ?? "—",
          section: r.section?.name ?? "—",
          designation: r.designation?.name ?? "—",
          location: r.location?.name ?? "—",
          permanentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "permanent")) || r.permanentAddress || NOT_AVAILABLE,
          presentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "present")) || r.currentAddress || NOT_AVAILABLE,
          joiningDate: formatDate(r.joiningDate),
          status: r.status.name,
        })),
        photoColumnKey: "photo",
        photoData,
        qrColumnKey: "qrCode",
        qrData,
        rowHeight: 65,
        freezeCols: 4,
      };

      // Sheet 2: Full Master Report (all DB fields, embedded photos & QR codes)
      const sheet1 = {
        name: "Employee Master Report",
        columns: table.columns.map((c) => ({ header: c.header, key: c.key, width: c.width, numFmt: c.numFmt })),
        rows: table.data,
        photoColumnKey: "photo",
        photoData,
        qrColumnKey: "qrCode",
        qrData,
        rowHeight: 65,
        freezeCols: 3,
      };

      // Sheet 2: Employee QR & ID Registry (Exact 14-Column Specification)
      const sheet2 = {
        name: "Employee QR & ID Registry",
        columns: [
          { header: "Serial Number", key: "serialNumber", width: 14 },
          { header: "Employee Photograph", key: "photo", width: 16 },
          { header: "Employee ID", key: "employeeCode", width: 18 },
          { header: "Employee Name", key: "fullName", width: 24 },
          { header: "Mobile Number", key: "mobile", width: 16, numFmt: "@" },
          { header: "Complete Address", key: "fullAddress", width: 42 },
          { header: "Store Location", key: "location", width: 22 },
          { header: "Department", key: "department", width: 22 },
          { header: "Section", key: "section", width: 20 },
          { header: "Designation", key: "designation", width: 24 },
          { header: "Employee Role", key: "role", width: 18 },
          { header: "Reporting Manager", key: "manager", width: 22 },
          { header: "Floor Manager", key: "floorManager", width: 20 },
          { header: "Date of Joining", key: "joiningDate", width: 22, numFmt: "@" },
          { header: "Experience", key: "bscExperience", width: 26, numFmt: "@" },
          { header: "QR Code", key: "qrCode", width: 16 },
        ],
        rows: table.data.map((r, idx) => ({
          serialNumber: r.serialNumber,
          photo: "",
          employeeCode: r.employeeCode,
          fullName: r.fullName,
          mobile: rows[idx].mobile || NOT_AVAILABLE,
          fullAddress: employeeAddress(rows[idx] as unknown as Record<string, unknown>),
          location: r.location,
          department: r.department,
          section: r.section,
          designation: r.designation,
          role: r.role,
          manager: r.manager,
          floorManager: r.floorManager,
          joiningDate: r.joiningDate,
          bscExperience: r.bscExperience,
          qrCode: "",
        })),
        photoColumnKey: "photo",
        photoData,
        qrColumnKey: "qrCode",
        qrData,
        rowHeight: 65,
        freezeCols: 4,
      };

      // Sheet 3: Documents Compliance Summary
      const sheet3 = {
        name: "Documents Summary",
        columns: [
          { header: "Employee Photo", key: "photo", width: 14 },
          { header: "Employee ID", key: "employeeCode", width: 16 },
          { header: "Full Name", key: "fullName", width: 24 },
          { header: "Mobile Number", key: "mobile", width: 16, numFmt: "@" },
          { header: "Complete Address", key: "fullAddress", width: 42 },
          { header: "Department", key: "department", width: 22 },
          { header: "Location", key: "location", width: 22 },
          { header: "Total Uploaded", key: "totalDocs", width: 18 },
          { header: "Verified Documents", key: "verifiedDocs", width: 20 },
          { header: "Pending Verification", key: "pendingDocs", width: 20 },
          { header: "Missing Categories", key: "missingCategories", width: 20 },
        ],
        rows: rows.map((r) => {
          const uniqueCats = new Set(r.documents.map((d: any) => d.categoryId)).size;
          return {
            photo: "",
            employeeCode: r.employeeCode,
            fullName: r.fullName,
            mobile: r.mobile || NOT_AVAILABLE,
            fullAddress: employeeAddress(r as unknown as Record<string, unknown>),
            department: r.department?.name ?? "",
            location: r.location?.name ?? NOT_AVAILABLE,
            totalDocs: r.documents.length,
            verifiedDocs: r.documents.filter((d: any) => d.verificationStatus === "VERIFIED").length,
            pendingDocs: r.documents.filter((d: any) => d.verificationStatus === "PENDING").length,
            missingCategories: Math.max(0, categoriesCount - uniqueCats),
          };
        }),
        photoColumnKey: "photo",
        photoData,
        rowHeight: 62,
        freezeCols: 3,
      };

      // Sheet 4: Employment & Statutory Details
      const sheet4 = {
        name: "Employment & Statutory",
        columns: [
          { header: "Employee Photo", key: "photo", width: 14 },
          { header: "Employee ID", key: "employeeCode", width: 16 },
          { header: "Full Name", key: "fullName", width: 24 },
          { header: "Mobile Number", key: "mobile", width: 16, numFmt: "@" },
          { header: "Complete Address", key: "fullAddress", width: 42 },
          { header: "Branch / Location", key: "location", width: 22 },
          { header: "Joining Date", key: "joiningDate", width: 16 },
          { header: "Employment Type", key: "employmentType", width: 18 },
          { header: "Status", key: "status", width: 16 },
          { header: "Reporting Manager", key: "manager", width: 22 },
          { header: "PF UAN", key: "uan", width: 18 },
          { header: "PF Member ID", key: "pfMemberId", width: 22 },
          { header: "ESIC Number", key: "esic", width: 20 },
          { header: "Bank Name", key: "bankName", width: 22 },
          { header: "Account Holder Name", key: "accountHolder", width: 24 },
          { header: "Account Number", key: "accountNumber", width: 22 },
          { header: "IFSC Code", key: "ifscCode", width: 16 },
          { header: "Branch Name", key: "branch", width: 20 },
        ],
        rows: table.data.map((r, idx) => ({
          photo: "",
          employeeCode: r.employeeCode,
          fullName: r.fullName,
          mobile: rows[idx].mobile || NOT_AVAILABLE,
          fullAddress: employeeAddress(rows[idx] as unknown as Record<string, unknown>),
          location: rows[idx].location?.name || NOT_AVAILABLE,
          joiningDate: r.joiningDate,
          employmentType: r.employmentType,
          status: r.status,
          manager: r.manager,
          uan: r.uan,
          pfMemberId: r.pfMemberId,
          esic: r.esic,
          bankName: r.bankName,
          accountHolder: r.accountHolder,
          accountNumber: r.accountNumber,
          ifscCode: r.ifscCode,
          branch: r.branch,
        })),
        photoColumnKey: "photo",
        photoData,
        rowHeight: 62,
        freezeCols: 3,
      };

      const buffer = await createWorkbook([sheetDirectory, sheet1, sheet2, sheet3, sheet4], {
        title: "Employee Master Management Workbook",
        company: settings.companyName,
      });
      return xlsxResponse(buffer, `${baseFilename}_${dateStamp}.xlsx`);
    }

    // Single-sheet report for other sections. Employee reports get the real photograph,
    // unique QR code, Employee ID, name, mobile, complete saved address and branch before their own fields.
    const withIdentity = EMPLOYEE_REPORTS.has(report);
    const columns = withIdentity
      ? [...identityColumns, ...table.columns.filter((c) => !identityKeys.has(c.key))]
      : table.columns.map((c) => ({ header: c.header, key: c.key, width: c.width, numFmt: c.numFmt }));
    const data = withIdentity
      ? table.data.map((row, idx) => {
        const employee = rows[idx];
        return {
          photo: photosById.has(employee.id) ? "" : NOT_AVAILABLE,
          qrCode: qrData.has(idx + 1) ? "" : "QR Unavailable",
          employeeCode: employee.employeeCode,
          fullName: employee.fullName,
          mobile: employee.mobile || NOT_AVAILABLE,
          fullAddress: employeeAddress(employee as unknown as Record<string, unknown>),
          location: employee.location?.name || NOT_AVAILABLE,
          ...row,
        };
      })
      : table.data;

    const buffer = await createWorkbook(
      [
        {
          name: title.slice(0, 28),
          columns,
          rows: data,
          photoColumnKey: withIdentity ? "photo" : undefined,
          photoData: withIdentity ? photoData : undefined,
          qrColumnKey: withIdentity ? "qrCode" : undefined,
          qrData: withIdentity ? qrData : undefined,
          rowHeight: withIdentity ? 65 : 24,
          freezeCols: withIdentity ? 4 : undefined,
        },
      ],
      { title, company: settings.companyName },
    );
    return xlsxResponse(buffer, `${baseFilename}_${dateStamp}.xlsx`);
  }

  if (format === "zip") {
    // Complete ZIP export: CSV + Excel + Photos + Documents + Manifest
    const archiverMod = (await import("archiver")) as unknown as {
      default?: (format: string, options: { zlib: { level: number } }) => any;
    };
    const archiverFn = archiverMod.default ?? (archiverMod as unknown as (format: string, options: { zlib: { level: number } }) => any);
    if (typeof archiverFn !== "function") {
      throw new HttpError(500, "ZIP archiver module is unavailable");
    }
    const archive = archiverFn("zip", { zlib: { level: 9 } });
    const { PassThrough } = await import("stream");
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    const zipBufferPromise = new Promise<Buffer>((resolve, reject) => {
      stream.on("data", (chunk: Buffer) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      stream.on("end", () => resolve(Buffer.concat(chunks)));
      stream.on("error", reject);
      archive.on("error", reject);
    });

    archive.pipe(stream);

    // 1. Add employees.csv
    const csv = createCsv(
      table.columns.map((c) => c.header),
      table.data.map((row) => table.columns.map((c) => row[c.key] ?? "")),
    );
    archive.append(csv, { name: "employees.csv" });

    // 2. Add employees.xlsx with embedded photos AND embedded QR codes
    const rows = await loadFullEmployees(user, p);
    const photosById = await loadEmployeePhotos(rows.map((r) => r.id));
    const photoData = new Map<number, Uint8Array>();
    rows.forEach((r, idx) => {
      const buf = photosById.get(r.id);
      if (buf) photoData.set(idx + 1, buf);
    });

    const qrData = new Map<number, Uint8Array>();
    await Promise.all(
      rows.map(async (r, idx) => {
        let token = r.qrTokens[0];
        if (!token) {
          try {
            token = await createQrToken(r.id, user.id);
          } catch {
            // continue
          }
        }
        if (token) {
          try {
            const qrPng = await generateQrPng(qrVerifyUrl(token.token), 300);
            qrData.set(idx + 1, new Uint8Array(qrPng));
          } catch (err) {
            console.warn(`[export zip] Failed to generate QR for ${r.employeeCode}:`, err);
          }
        }
      })
    );

    const xlsxBuffer = await createWorkbook(
      [
        {
          name: "Employee Master Report",
          columns: table.columns.map((c) => ({ header: c.header, key: c.key, width: c.width, numFmt: c.numFmt })),
          rows: table.data,
          photoColumnKey: "photo",
          photoData,
          qrColumnKey: "qrCode",
          qrData,
          rowHeight: 65,
          freezeCols: 3,
        },
        {
          name: "Employee QR & ID Registry",
          columns: [
            { header: "Serial Number", key: "serialNumber", width: 14 },
            { header: "Employee Photograph", key: "photo", width: 16 },
            { header: "Employee ID", key: "employeeCode", width: 18 },
            { header: "Employee Name", key: "fullName", width: 24 },
            { header: "Store Location", key: "location", width: 22 },
            { header: "Department", key: "department", width: 22 },
            { header: "Section", key: "section", width: 20 },
            { header: "Designation", key: "designation", width: 24 },
            { header: "Employee Role", key: "role", width: 18 },
            { header: "Reporting Manager", key: "manager", width: 22 },
            { header: "Floor Manager", key: "floorManager", width: 20 },
            { header: "Date of Joining", key: "joiningDate", width: 22, numFmt: "@" },
            { header: "Experience", key: "bscExperience", width: 26, numFmt: "@" },
            { header: "QR Code", key: "qrCode", width: 16 },
          ],
          rows: table.data.map((r) => ({
            serialNumber: r.serialNumber,
            photo: "",
            employeeCode: r.employeeCode,
            fullName: r.fullName,
            location: r.location,
            department: r.department,
            section: r.section,
            designation: r.designation,
            role: r.role,
            manager: r.manager,
            floorManager: r.floorManager,
            joiningDate: r.joiningDate,
            bscExperience: r.bscExperience,
            qrCode: "",
          })),
          photoColumnKey: "photo",
          photoData,
          qrColumnKey: "qrCode",
          qrData,
          rowHeight: 65,
          freezeCols: 4,
        },
      ],
      { title: "Employee Master Report", company: settings.companyName },
    );
    archive.append(xlsxBuffer, { name: "employees.xlsx" });

    // 3. Add Photos folder with standard naming convention BSC_{code}_{name}_Photo.ext
    for (const r of rows) {
      if (r.photoPath) {
        try {
          const photo = await tryReadLocal(r.photoPath);
          if (photo && photo.length > 0) {
            const ext = r.photoPath.split(".").pop() || "jpg";
            const safeName = r.fullName.replace(/[^a-zA-Z0-9]/g, "_");
            archive.append(photo, { name: `photos/BSC_${r.employeeCode}_${safeName}_Photo.${ext}` });
          }
        } catch {
          // Continue if photo cannot be read
        }
      }
    }

    // 4. Add QR Codes folder with standard naming convention BSC_{code}_{name}_QR.png
    for (const r of rows) {
      let token = r.qrTokens[0];
      if (!token) {
        try {
          token = await createQrToken(r.id, user.id);
        } catch {
          // continue
        }
      }
      if (token) {
        try {
          const qrPng = await generateQrPng(qrVerifyUrl(token.token), 512);
          const safeName = r.fullName.replace(/[^a-zA-Z0-9]/g, "_");
          archive.append(qrPng, { name: `qr-codes/BSC_${r.employeeCode}_${safeName}_QR.png` });
        } catch {
          // continue
        }
      }
    }

    // 5. Add ID Cards folder with standard naming convention BSC_{code}_{name}_ID_Card.pdf
    for (const r of rows) {
      let token = r.qrTokens[0];
      if (!token) {
        try {
          token = await createQrToken(r.id, user.id);
        } catch {
          // continue
        }
      }
      if (token) {
        try {
          const [qrPng, photo] = await Promise.all([
            generateQrPng(qrVerifyUrl(token.token), 400),
            r.photoPath ? tryReadLocal(r.photoPath) : Promise.resolve(null),
          ]);
          const pdf = await createEmployeeCardPdf({
            company: settings.companyName,
            employee: {
              employeeCode: r.employeeCode,
              fullName: r.fullName,
              designation: r.designation?.name ?? null,
              department: r.department?.name ?? null,
              section: r.section?.name ?? null,
              role: r.employmentType?.name ?? null,
              location: r.location?.name ?? null,
              bloodGroup: r.bloodGroup,
              mobile: r.mobile,
            },
            qrPng,
            photo,
          });
          const safeName = r.fullName.replace(/[^a-zA-Z0-9]/g, "_");
          archive.append(Buffer.from(pdf), { name: `id-cards/BSC_${r.employeeCode}_${safeName}_ID_Card.pdf` });
        } catch {
          // continue
        }
      }
    }

    // 6. Add Documents folder
    for (const r of rows) {
      if (r.documents && r.documents.length > 0) {
        for (const doc of r.documents) {
          if (doc.filePath) {
            try {
              const docBuf = await tryReadLocal(doc.filePath);
              if (docBuf && docBuf.length > 0) {
                const catName = doc.category?.name?.replace(/[^a-zA-Z0-9_-]/g, "_") || "doc";
                const cleanFileName = doc.fileName ? doc.fileName.replace(/[^a-zA-Z0-9._-]/g, "_") : `${doc.id}.pdf`;
                archive.append(docBuf, { name: `documents/${r.employeeCode}/${catName}_${cleanFileName}` });
              }
            } catch {
              // Continue next doc
            }
          }
        }
      }
    }

    // 5. Add manifest.json
    const manifest = {
      exportTitle: "BSC Textiles Employee Master Package",
      exportedAt: new Date().toISOString(),
      company: settings.companyName,
      totalEmployees: rows.length,
      files: {
        csv: "employees.csv",
        excel: "employees.xlsx",
      },
      employees: rows.map((r) => {
        const ext = r.photoPath ? r.photoPath.split(".").pop() || "jpg" : "jpg";
        return {
          employeeCode: r.employeeCode,
          fullName: r.fullName,
          photo: r.photoPath ? `photos/${r.employeeCode}.${ext}` : null,
          documents: r.documents.map((d: any) => {
            const catName = d.category?.name?.replace(/[^a-zA-Z0-9_-]/g, "_") || "doc";
            const cleanFileName = d.fileName ? d.fileName.replace(/[^a-zA-Z0-9._-]/g, "_") : `${d.id}.pdf`;
            return `documents/${r.employeeCode}/${catName}_${cleanFileName}`;
          }),
        };
      }),
    };
    archive.append(JSON.stringify(manifest, null, 2), { name: "manifest.json" });

    await archive.finalize();
    const zipBuffer = await zipBufferPromise;

    return new Response(new Uint8Array(zipBuffer), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${baseFilename}_${dateStamp}_Complete_Export.zip"`,
        "Content-Length": String(zipBuffer.length),
        "Cache-Control": "no-store",
      },
    });
  }

  return tablePdfResponse(title, `${table.data.length} record(s) · ${dateStamp}`, table, settings, `${baseFilename}_${dateStamp}.pdf`);
}

export const GET = handler(
  trackDownload(exportsImpl, (req) => {
    const p = req.nextUrl.searchParams;
    const ids = (p.get("ids") ?? "")
      .split(",")
      .map((v) => Number(v))
      .filter((v) => Number.isInteger(v) && v > 0);
    const single = Number(p.get("employeeId")) || null;
    return {
      kind: "EXPORT",
      reportName: p.get("report") ?? "master",
      format: p.get("format") ?? "csv",
      employeeId: single,
      employeeIds: ids.length ? ids : single ? [single] : null,
      filters: filtersFromQuery(req, ["report", "format"]),
      permission: "exports.view",
    };
  }),
);
