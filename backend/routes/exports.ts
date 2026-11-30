import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/db";
import { requireApiUser, handler, HttpError } from "../lib/http";
import { employeeWhereFor, assertEmployeeInScope } from "../lib/scope";
import { createCsv, csvResponse } from "../lib/exports/csv";
import { createWorkbook, xlsxResponse, loadEmployeePhotos } from "../lib/exports/xlsx";
import { createTablePdf, createProfilePdf, createEmployeeCardPdf } from "../lib/exports/pdf";
import { getSettings } from "../lib/settings";
import { tryReadLocal } from "../lib/storage";
import { generateQrPng, qrVerifyUrl, createQrToken } from "../lib/qr";
import { formatDate } from "../lib/format";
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
  | "checklist";
type Format = "csv" | "xlsx" | "pdf" | "zip";

type Column = { header: string; key: string; width: number };

const MAX_ROWS = 10000;

function buildEmployeeWhere(user: SessionUser, p: URLSearchParams): Prisma.EmployeeWhereInput {
  const where: Prisma.EmployeeWhereInput = { ...employeeWhereFor(user) };
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const sectionId = p.get("sectionId");
  const designationId = p.get("designationId");
  const locationId = p.get("locationId");
  const statusCode = p.get("statusCode");
  const from = p.get("from");
  const to = p.get("to");
  if (departmentId) where.departmentId = Number(departmentId);
  if (sectionId) where.sectionId = Number(sectionId);
  if (designationId) where.designationId = Number(designationId);
  if (locationId) where.locationId = Number(locationId);
  if (user.roleCode === "LOCATION_MANAGER") where.locationId = user.locationId ?? -1;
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

export async function loadFullEmployees(user: SessionUser, p: URLSearchParams) {
  return prisma.employee.findMany({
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
      pfDetail: { include: { verifiedBy: true } },
      esiDetail: { include: { verifiedBy: true } },
      bankDetail: { include: { verifiedBy: true } },
      qrTokens: { where: { isActive: true }, take: 1 },
      documents: { where: { isCurrent: true } },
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

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("exports.view");
  const p = req.nextUrl.searchParams;
  const report = (p.get("report") ?? "master") as Report;
  const format = (p.get("format") ?? "csv") as Format;
  if (!["csv", "xlsx", "pdf", "zip"].includes(format)) throw new HttpError(422, "Unsupported export format");
  const settings = await getSettings();

  // Individual exports
  if (report === "profile" || report === "registration-form" || report === "id-card" || report === "checklist") {
    const employeeId = Number(p.get("employeeId"));
    if (!employeeId) throw new HttpError(422, "Select an employee");
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        department: true,
        section: true,
        designation: true,
        location: true,
        status: true,
        documents: { where: { isCurrent: true }, include: { category: true } },
      },
    });
    if (!employee) throw new HttpError(404, "Employee not found");
    assertEmployeeInScope(user, employee.locationId);

    if (report === "checklist") {
      const categories = await prisma.documentCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
      const table: { columns: Column[]; data: Record<string, string>[] } = {
        columns: [
          { header: "Document Category", key: "category", width: 200 },
          { header: "Verification Status", key: "status", width: 120 },
          { header: "Documents Uploaded", key: "count", width: 80 },
        ],
        data: categories.map((cat) => {
          const docs = employee.documents.filter((d) => d.categoryId === cat.id);
          return {
            category: cat.name,
            status: docs.length === 0 ? "Missing" : docs.some((d) => d.verificationStatus !== "VERIFIED") ? "Pending Verification" : "Verified",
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

    const token = await prisma.employeeQrToken.findFirst({ where: { employeeId, isActive: true } });
    const qrUrl = token ? qrVerifyUrl(token.token) : null;

    if (report === "id-card") {
      if (!qrUrl) throw new HttpError(409, "This employee has no active QR code. Generate one first.");
      const [qrPng, photo] = await Promise.all([generateQrPng(qrUrl, 400), tryReadLocal(employee.photoPath)]);
      const pdf = await createEmployeeCardPdf({
        company: settings.companyName,
        employee: {
          employeeCode: employee.employeeCode,
          fullName: employee.fullName,
          designation: employee.designation?.name ?? null,
          department: employee.department?.name ?? null,
          location: employee.location?.name ?? null,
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
  let table: { columns: Column[]; data: Record<string, string>[] };
  let title = "";
  let baseFilename = "";

  if (report === "master" || report === "employees") {
    // 1. Comprehensive Employee Master Report (ALL fields in MySQL)
    const rows = await loadFullEmployees(user, p);
    const columns: Column[] = [
      { header: "Employee ID", key: "employeeCode", width: 85 },
      { header: "Full Name", key: "fullName", width: 130 },
      { header: "Father's Name", key: "fatherName", width: 110 },
      { header: "Mother's Name", key: "motherName", width: 100 },
      { header: "Date of Birth", key: "dateOfBirth", width: 85 },
      { header: "Gender", key: "gender", width: 60 },
      { header: "Blood Group", key: "bloodGroup", width: 60 },
      { header: "Marital Status", key: "maritalStatus", width: 75 },
      { header: "Photo Reference", key: "photoStatus", width: 80 },
      { header: "Mobile Number", key: "mobile", width: 90 },
      { header: "Alternate Mobile", key: "altMobile", width: 90 },
      { header: "Email Address", key: "email", width: 130 },
      { header: "Permanent Address", key: "permanentAddress", width: 160 },
      { header: "Permanent District", key: "district", width: 90 },
      { header: "Permanent State", key: "state", width: 85 },
      { header: "Permanent PIN", key: "pincode", width: 65 },
      { header: "Present Address", key: "presentAddress", width: 160 },
      { header: "Store Location", key: "location", width: 95 },
      { header: "Store Code", key: "locationCode", width: 65 },
      { header: "Floor", key: "floor", width: 70 },
      { header: "Department", key: "department", width: 100 },
      { header: "Section", key: "section", width: 90 },
      { header: "Subsection", key: "subsection", width: 85 },
      { header: "Designation", key: "designation", width: 105 },
      { header: "Employment Type", key: "employmentType", width: 85 },
      { header: "Joining Date", key: "joiningDate", width: 85 },
      { header: "Status", key: "status", width: 70 },
      { header: "Reporting Manager", key: "manager", width: 110 },
      { header: "Highest Qualification", key: "qualification", width: 100 },
      { header: "Total Experience", key: "experience", width: 80 },
      { header: "Previous Company", key: "prevCompany", width: 100 },
      { header: "Emergency Contact", key: "emergencyName", width: 100 },
      { header: "Emergency Mobile", key: "emergencyPhone", width: 90 },
      { header: "PF UAN", key: "uan", width: 90 },
      { header: "PF Member ID", key: "pfMemberId", width: 90 },
      { header: "PF Status", key: "pfStatus", width: 75 },
      { header: "ESIC Number", key: "esic", width: 90 },
      { header: "ESI Eligible", key: "esiEligible", width: 70 },
      { header: "ESI Status", key: "esiStatus", width: 75 },
      { header: "Bank Name", key: "bankName", width: 100 },
      { header: "Account Holder", key: "accountHolder", width: 110 },
      { header: "Account Number (Masked)", key: "accountNumber", width: 100 },
      { header: "IFSC Code", key: "ifscCode", width: 80 },
      { header: "Branch", key: "branch", width: 85 },
      { header: "Bank Verification", key: "bankStatus", width: 80 },
      { header: "Active QR Code", key: "qrStatus", width: 75 },
      { header: "Documents Count", key: "docCount", width: 65 },
      { header: "Created Date", key: "createdAt", width: 85 },
    ];

    const data = rows.map((r) => ({
      employeeCode: r.employeeCode,
      fullName: r.fullName,
      fatherName: r.fatherName,
      motherName: r.motherName ?? "",
      dateOfBirth: formatDate(r.dateOfBirth),
      gender: r.gender ?? "",
      bloodGroup: r.bloodGroup ?? "",
      maritalStatus: r.maritalStatus ?? "",
      photoStatus: r.photoPath ? "Available" : "Not uploaded",
      mobile: r.mobile,
      altMobile: r.altMobile ?? "",
      email: r.email ?? "",
      permanentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "permanent")) || r.permanentAddress || "",
      district: r.district ?? "",
      state: r.state ?? "",
      pincode: r.pincode ?? "",
      presentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "present")) || r.currentAddress || "",
      location: r.location?.name ?? "",
      locationCode: r.location?.code ?? "",
      floor: r.floor?.name ?? r.assignedFloor ?? "",
      department: r.department?.name ?? "",
      section: r.section?.name ?? "",
      subsection: r.subsection?.name ?? "",
      designation: r.designation?.name ?? "",
      employmentType: r.employmentType?.name ?? "",
      joiningDate: formatDate(r.joiningDate),
      status: r.status.name,
      manager: r.reportingManager?.name ?? "",
      qualification: r.highestQualification ?? "",
      experience: r.totalExperience ?? "",
      prevCompany: r.previousCompany ?? "",
      emergencyName: r.emergencyContactName ?? "",
      emergencyPhone: r.emergencyContactPhone ?? "",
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
      qrStatus: r.qrTokens.length ? "Active" : "Not Issued",
      docCount: String(r.documents.length),
      createdAt: formatDate(r.createdAt),
    }));

    table = { columns, data };
    title = "BSC Textiles — Employee Master Report";
    baseFilename = "BSC_Employee_Master_Report";
  } else if (report === "personal") {
    // 2. Employee Personal Details Report
    const rows = await loadFullEmployees(user, p);
    const columns: Column[] = [
      { header: "Employee ID", key: "employeeCode", width: 85 },
      { header: "Full Name", key: "fullName", width: 130 },
      { header: "Father's Name", key: "fatherName", width: 110 },
      { header: "Mother's Name", key: "motherName", width: 100 },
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
      fatherName: r.fatherName,
      motherName: r.motherName ?? "",
      dateOfBirth: formatDate(r.dateOfBirth),
      gender: r.gender ?? "",
      bloodGroup: r.bloodGroup ?? "",
      maritalStatus: r.maritalStatus ?? "",
      mobile: r.mobile,
      altMobile: r.altMobile ?? "",
      email: r.email ?? "",
      emergencyName: r.emergencyContactName ?? "",
      emergencyPhone: r.emergencyContactPhone ?? "",
      permanentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "permanent")) || r.permanentAddress || "",
      presentAddress: composeAddress(readAddress(r as unknown as Record<string, unknown>, "present")) || r.currentAddress || "",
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
      { header: "Father's Name", key: "fatherName", width: 110 },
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
    const departments = await prisma.department.findMany({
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
        active: String(d.employees.filter((e) => e.statusCode === "ACTIVE").length),
        leave: String(d.employees.filter((e) => e.statusCode === "ON_LEAVE").length),
        inactive: String(d.employees.filter((e) => e.statusCode === "RESIGNED" || e.statusCode === "TERMINATED").length),
      })),
    };
    title = "BSC Textiles — Department-Wise Employee Report";
    baseFilename = "BSC_Department_Wise_Report";
  } else if (report === "sections") {
    // 5. Section-Wise Report
    const sections = await prisma.employeeSection.findMany({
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
        active: String(s.employees.filter((e) => e.statusCode === "ACTIVE").length),
      })),
    };
    title = "BSC Textiles — Section-Wise Employee Report";
    baseFilename = "BSC_Section_Wise_Report";
  } else if (report === "locations") {
    // 6. Location-Wise Report
    const locations = await prisma.location.findMany({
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
        active: String(l.employees.filter((e) => e.statusCode === "ACTIVE").length),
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
    const where: Prisma.EmployeeRegistrationWhereInput = {};
    const status = p.get("status");
    if (status) where.statusCode = status;
    const from = p.get("from");
    const to = p.get("to");
    if (from || to) {
      where.createdAt = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}) };
    }
    const rows = await prisma.employeeRegistration.findMany({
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
  } else if (report === "documents") {
    // 9. Employee Document Status Report
    const rows = await loadFullEmployees(user, p);
    const categoriesCount = await prisma.documentCategory.count({ where: { isActive: true } });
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
        const uniqueCatCount = new Set(r.documents.map((d) => d.categoryId)).size;
        return {
          employeeCode: r.employeeCode,
          fullName: r.fullName,
          department: r.department?.name ?? "",
          location: r.location?.name ?? "",
          totalDocs: String(r.documents.length),
          verifiedDocs: String(r.documents.filter((d) => d.verificationStatus === "VERIFIED").length),
          pendingDocs: String(r.documents.filter((d) => d.verificationStatus === "PENDING").length),
          rejectedDocs: String(r.documents.filter((d) => d.verificationStatus === "REJECTED").length),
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
    // Load employee photos for master and idcard reports
    let photoData: Map<number, Uint8Array> | undefined;
    let photoColumnKey: string | undefined;
    
    if ((report === "master" || report === "employees" || report === "idcard" || report === "id-card-details") && table.data.length > 0) {
      const rows = await loadFullEmployees(user, p);
      const photosById = await loadEmployeePhotos(rows.map(r => r.id));
      photoData = new Map(rows.map((row, index) => [index + 1, photosById.get(row.id)]).filter((entry): entry is [number, Uint8Array] => entry[1] instanceof Uint8Array));
      photoColumnKey = "photoStatus"; // Embed in the photo status column
    }
    
    const buffer = await createWorkbook(
      [{
        name: title.slice(0, 28),
        columns: table.columns.map((c) => ({ header: c.header, key: c.key })),
        rows: table.data,
        photoColumnKey,
        photoData,
      }],
      { title, company: settings.companyName },
    );
    return xlsxResponse(buffer, `${baseFilename}_${dateStamp}.xlsx`);
  }
  
  if (format === "zip") {
    // ZIP export with CSV + photos for master report
    if (report !== "master" && report !== "employees") {
      throw new HttpError(422, "ZIP export with photos is only available for the Employee Master Report");
    }
    
    const archiverModule = await import("archiver") as unknown as { default: (format: string, options: { zlib: { level: number } }) => any };
    const archive = archiverModule.default("zip", { zlib: { level: 9 } });
    const { PassThrough } = await import("stream");
    const stream = new PassThrough();
    
    archive.pipe(stream);
    
    // Add CSV
    const csv = createCsv(
      table.columns.map((c) => c.header),
      table.data.map((row) => table.columns.map((c) => row[c.key] ?? "")),
    );
    archive.append(csv, { name: `${baseFilename}_${dateStamp}.csv` });
    
    // Add photos
    const rows = await loadFullEmployees(user, p);
    for (const r of rows) {
      if (r.photoPath) {
        try {
          const photo = await tryReadLocal(r.photoPath);
          if (photo) {
            const filename = r.photoPath.split("/").pop() ?? `photo_${r.employeeCode}.jpg`;
            const safeFilename = `${r.employeeCode}_${filename}`;
            archive.append(photo, { name: `photos/${safeFilename}` });
          }
        } catch {
          // Skip photos that can't be read
        }
      }
    }
    
    archive.finalize();
    
    return new Response(stream as unknown as ReadableStream, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${baseFilename}_${dateStamp}_with_photos.zip"`,
        "Cache-Control": "no-store",
      },
    });
  }
  
  return tablePdfResponse(title, `${table.data.length} record(s) · ${dateStamp}`, table, settings, `${baseFilename}_${dateStamp}.pdf`);
});
