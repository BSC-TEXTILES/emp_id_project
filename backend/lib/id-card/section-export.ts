/**
 * Section-Wise Employee ID Card Details Export (Excel .xlsx & CSV .csv).
 *
 * Uses the central MySQL `employees`, `employee_sections` and single-QR
 * `employee_qr_tokens` tables directly:
 *  - Dynamically lists sections within the caller's RBAC/location scope.
 *  - Strictly filters employees by exact `sectionId` (no cross-section mixing).
 *  - Reuses each employee's single permanent QR code (never creates per-section QRs).
 *  - Embeds real Employee Photographs and individually scannable QR code PNGs in Excel.
 *  - Includes full scannable QR payload URLs & references in CSV.
 *  - Keeps every employee even if some fields are missing, flagging missing fields explicitly.
 */
import type { SessionUser } from "../auth";
import { can } from "../auth";
import { composeAddress, readAddress } from "../address";
import { writeAudit } from "../audit";
import { db } from "../db";
import { createCsv, csvResponse } from "../exports/csv";
import { createWorkbook, loadEmployeePhotos, xlsxResponse } from "../exports/xlsx";
import { toInputDate } from "../format";
import { HttpError } from "../http";
import { appUrl, createQrToken, generateQrPng, qrVerifyUrl } from "../qr";
import { employeeWhereFor } from "../scope";
import { redactEmployee, sectionAccess } from "../sections";
import { getSettings } from "../settings";
import { sortByNaturalAsc } from "../sort";
import { profileUrl } from "./tokens";

const MISSING = "Missing";

export type AvailableSectionOption = {
  id: number;
  name: string;
  departmentId: number | null;
  departmentName: string | null;
  isActive: boolean;
  employeeCount: number;
  activeEmployeeCount: number;
};

type SectionRow = {
  id: number;
  name: string;
  departmentId: number | null;
  isActive: boolean;
  department: { id: number; name: string } | null;
};

type ExportEmployeeRow = {
  id: number;
  employeeCode: string;
  fullName: string;
  fatherName: string;
  guardianRelation: string | null;
  mobile: string;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  bloodGroup: string | null;
  dateOfBirth: Date | null;
  joiningDate: Date | null;
  photoPath: string | null;
  statusCode: string;
  currentAddress: string;
  permanentAddress: string | null;
  presentHouse: string | null;
  presentStreet: string | null;
  presentArea: string | null;
  presentVillage: string | null;
  presentCity: string | null;
  presentDistrict: string | null;
  presentState: string | null;
  presentPincode: string | null;
  presentCountry: string | null;
  permanentHouse: string | null;
  permanentStreet: string | null;
  permanentArea: string | null;
  permanentVillage: string | null;
  permanentCity: string | null;
  permanentDistrict: string | null;
  permanentState: string | null;
  permanentPincode: string | null;
  permanentCountry: string | null;
  locationId: number | null;
  departmentId: number | null;
  sectionId: number | null;
  designation: { name: string } | null;
  department: { name: string } | null;
  section: { id: number; name: string } | null;
  subsection: { name: string } | null;
  employmentType: { name: string } | null;
  location: { code: string; name: string } | null;
  status: { name: string } | null;
  qrTokens: Array<{ id: number; token: string; isActive: boolean; cardDesignVersion?: string | null }>;
};

export function assertCanExportSectionIdCards(user: SessionUser): void {
  const allowed =
    can(user, "exports.view") ||
    can(user, "qr.print") ||
    can(user, "qr.view") ||
    can(user, "masters.manage") ||
    can(user, "master_import.view") ||
    can(user, "employees.view");
  if (!allowed) {
    throw new HttpError(403, "You do not have permission to download section ID card details.");
  }
}

export async function listAvailableSections(user: SessionUser): Promise<AvailableSectionOption[]> {
  assertCanExportSectionIdCards(user);
  const [sections, empRows] = await Promise.all([
    db.employeeSection.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        departmentId: true,
        isActive: true,
        department: { select: { id: true, name: true } },
      },
    }) as Promise<SectionRow[]>,
    db.employee.findMany({
      where: { AND: [employeeWhereFor(user), { sectionId: { not: null } }] },
      select: { id: true, sectionId: true, statusCode: true },
    }) as Promise<Array<{ id: number; sectionId: number | null; statusCode: string }>>,
  ]);

  const counts = new Map<number, { total: number; active: number }>();
  for (const e of empRows) {
    if (!e.sectionId) continue;
    const cur = counts.get(e.sectionId) ?? { total: 0, active: 0 };
    cur.total += 1;
    if (e.statusCode === "ACTIVE") cur.active += 1;
    counts.set(e.sectionId, cur);
  }

  const visible = sections
    .map((s) => {
      const c = counts.get(s.id) ?? { total: 0, active: 0 };
      return {
        id: s.id,
        name: s.name,
        departmentId: s.departmentId,
        departmentName: s.department?.name ?? null,
        isActive: Boolean(s.isActive),
        employeeCount: c.total,
        activeEmployeeCount: c.active,
      };
    })
    .filter((s) => s.isActive || s.employeeCount > 0);

  return sortByNaturalAsc(visible, (s) => s.name);
}

function buildEmployeeAddress(employee: Record<string, unknown>): string {
  const present = composeAddress(readAddress(employee, "present"));
  const permanent = composeAddress(readAddress(employee, "permanent"));
  const legacy = typeof employee.currentAddress === "string" ? employee.currentAddress.trim() : "";
  return present || permanent || legacy || "";
}

function safeSlug(value: string): string {
  return value.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "Section";
}

export async function buildSectionIdCardExport(
  user: SessionUser,
  params: { sectionId: number; format: "xlsx" | "csv"; ip?: string | null },
): Promise<{ response: Response; sectionName: string; recordCount: number }> {
  assertCanExportSectionIdCards(user);
  if (!Number.isInteger(params.sectionId) || params.sectionId <= 0) {
    throw new HttpError(422, "Select a valid section before downloading.");
  }

  const section = (await db.employeeSection.findUnique({
    where: { id: params.sectionId },
    select: {
      id: true,
      name: true,
      isActive: true,
      department: { select: { name: true } },
    },
  })) as { id: number; name: string; isActive: boolean; department: { name: string } | null } | null;
  if (!section) {
    throw new HttpError(404, "Selected section was not found.");
  }

  const rowsRaw = (await db.employee.findMany({
    where: { AND: [employeeWhereFor(user), { sectionId: section.id }] },
    orderBy: { employeeCode: "asc" },
    include: {
      designation: { select: { name: true } },
      department: { select: { name: true } },
      section: { select: { id: true, name: true } },
      subsection: { select: { name: true } },
      employmentType: { select: { name: true } },
      location: { select: { code: true, name: true } },
      status: { select: { name: true } },
      qrTokens: { where: { isActive: true }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, token: true, isActive: true } },
    },
  })) as ExportEmployeeRow[];

  // Strict deduplication & exact section mapping guard (never mix other sections)
  const seenIds = new Set<number>();
  const strictlySectionRows: ExportEmployeeRow[] = [];
  for (const r of rowsRaw) {
    if (r.sectionId !== section.id) continue;
    if (seenIds.has(r.id)) continue;
    seenIds.add(r.id);
    strictlySectionRows.push(r);
  }

  const rows = sortByNaturalAsc(strictlySectionRows, (r) => r.employeeCode);
  if (rows.length === 0) {
    throw new HttpError(404, `No employees found in section "${section.name}" within your access.`);
  }

  const [settings, access] = await Promise.all([getSettings(), Promise.resolve(sectionAccess(user))]);
  const baseUrl = appUrl();
  const stamp = new Date().toISOString().slice(0, 10);
  const fileBase = `BSC_ID_Card_Details_${safeSlug(section.name)}_${stamp}`;

  // Reuse each employee's single permanent v2 QR token; create or upgrade only if absent or v1-legacy.
  const tokenByEmpId = new Map<number, string>();
  const designByEmpId = new Map<number, string>();
  const missingCounts = new Map<string, number>();
  let missingPhotoCount = 0;
  let activeQrCount = 0;

  const trackMissing = (label: string) => {
    missingCounts.set(label, (missingCounts.get(label) ?? 0) + 1);
  };

  for (const emp of rows) {
    const first = emp.qrTokens[0];
    const existingToken = first?.token ?? null;
    const isLegacy = Boolean(first && first.cardDesignVersion === "v1-legacy");
    if (existingToken && !isLegacy) {
      tokenByEmpId.set(emp.id, existingToken);
      designByEmpId.set(emp.id, "BSC Approved v2");
      activeQrCount++;
    } else if (!existingToken || can(user, "qr.manage")) {
      try {
        const created = await createQrToken(emp.id, user.id, db, {
          revokeReason: isLegacy ? "MIGRATED_NEW_ID_CARD" : "REPLACED",
          cardDesignVersion: "v2-bsc-2026",
        });
        tokenByEmpId.set(emp.id, created.token);
        designByEmpId.set(emp.id, "BSC Approved v2");
        activeQrCount++;
      } catch {
        if (existingToken) {
          tokenByEmpId.set(emp.id, existingToken);
          designByEmpId.set(emp.id, "Legacy QR");
        } else {
          designByEmpId.set(emp.id, "Not Issued");
        }
      }
    } else {
      tokenByEmpId.set(emp.id, existingToken);
      designByEmpId.set(emp.id, "Legacy QR");
    }
  }

  const photosById =
    params.format === "xlsx" && access.view.has("photo")
      ? await loadEmployeePhotos(rows.map((r) => r.id))
      : new Map<number, Uint8Array>();

  const photoData = new Map<number, Uint8Array>();
  const qrData = new Map<number, Uint8Array>();

  if (params.format === "xlsx") {
    const batchSize = 20;
    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (emp, offset) => {
          const rowIndex = i + offset + 1;
          const buf = photosById.get(emp.id);
          if (buf && buf.length > 0) {
            photoData.set(rowIndex, buf);
          }
          const tok = tokenByEmpId.get(emp.id);
          if (tok) {
            try {
              const png = await generateQrPng(qrVerifyUrl(tok), 260);
              qrData.set(rowIndex, new Uint8Array(png));
            } catch {
              // Handled cleanly as QR Unavailable if image rendering fails
            }
          }
        }),
      );
    }
  }

  const exportRecords = rows.map((rawEmp) => {
    const emp = redactEmployee(rawEmp as unknown as Record<string, unknown>, access) as unknown as ExportEmployeeRow;
    const tok = tokenByEmpId.get(rawEmp.id) ?? null;
    const payloadUrl = tok ? profileUrl(tok) : "";
    const qrImageEndpoint = tok ? `${baseUrl}/api/employees/${rawEmp.id}/qr` : "";
    const hasPhoto = Boolean(rawEmp.photoPath);
    const photoRef = !access.view.has("photo") ? "Restricted" : hasPhoto ? `${baseUrl}/api/employees/${rawEmp.id}/photo` : MISSING;
    if (!hasPhoto) missingPhotoCount++;

    const address = access.view.has("address") ? buildEmployeeAddress(emp as unknown as Record<string, unknown>) : "Restricted";
    const mobile = access.view.has("contact") ? rawEmp.mobile?.trim() || "" : "Restricted";
    const emergency = access.view.has("contact")
      ? [rawEmp.emergencyContactName, rawEmp.emergencyContactPhone].filter(Boolean).join(" · ")
      : "Restricted";
    const bloodGroup = access.view.has("personal") ? rawEmp.bloodGroup?.trim() || "" : "Restricted";
    const dob = access.view.has("personal") ? toInputDate(rawEmp.dateOfBirth) : "Restricted";
    const joiningDate = access.view.has("employment") ? toInputDate(rawEmp.joiningDate) : "Restricted";
    const guardian = access.view.has("family")
      ? `${rawEmp.guardianRelation === "HUSBAND" ? "Husband" : "Father"}: ${rawEmp.fatherName}`
      : "Restricted";

    const missing: string[] = [];
    if (!hasPhoto) {
      missing.push("Photograph");
      trackMissing("Photograph");
    }
    if (!rawEmp.location) {
      missing.push("Store / Location");
      trackMissing("Store / Location");
    }
    if (!rawEmp.department) {
      missing.push("Department");
      trackMissing("Department");
    }
    if (!rawEmp.designation) {
      missing.push("Designation");
      trackMissing("Designation");
    }
    if (access.view.has("contact") && !mobile) {
      missing.push("Mobile");
      trackMissing("Mobile");
    }
    if (access.view.has("contact") && !emergency) {
      missing.push("Emergency Contact");
      trackMissing("Emergency Contact");
    }
    if (access.view.has("personal") && !bloodGroup) {
      missing.push("Blood Group");
      trackMissing("Blood Group");
    }
    if (access.view.has("address") && !address) {
      missing.push("Address");
      trackMissing("Address");
    }
    if (access.view.has("personal") && !dob) {
      missing.push("Date of Birth");
      trackMissing("Date of Birth");
    }
    if (access.view.has("employment") && !joiningDate) {
      missing.push("Joining Date");
      trackMissing("Joining Date");
    }
    if (!tok) {
      missing.push("QR Code");
      trackMissing("QR Code");
    }

    return {
      employeeCode: rawEmp.employeeCode,
      fullName: rawEmp.fullName,
      guardian,
      companyName: settings.companyName,
      location: rawEmp.location ? `${rawEmp.location.name} (${rawEmp.location.code})` : MISSING,
      department: rawEmp.department?.name ?? MISSING,
      section: rawEmp.section?.name ?? section.name,
      subsection: rawEmp.subsection?.name ?? "—",
      designation: rawEmp.designation?.name ?? MISSING,
      employmentType: rawEmp.employmentType?.name ?? "—",
      mobile: mobile || MISSING,
      emergencyContact: emergency || MISSING,
      bloodGroup: bloodGroup || MISSING,
      address: address || MISSING,
      dateOfBirth: dob || MISSING,
      joiningDate: joiningDate || MISSING,
      status: rawEmp.status?.name ?? rawEmp.statusCode,
      photoRef,
      qrStatus: tok ? "Active" : "Not Issued",
      qrToken: tok ?? "Unavailable",
      qrPayloadUrl: payloadUrl || "Unavailable",
      qrImageEndpoint: qrImageEndpoint || "Unavailable",
      missingFields: missing.length > 0 ? missing.join(", ") : "Complete",
      cardDesign: designByEmpId.get(rawEmp.id) ?? (tok ? "BSC Approved v2" : "Not Issued"),
    };
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "EXPORT_GENERATED",
    entity: "section_id_card_export",
    entityId: section.id,
    details: `Section-wise ID Card Details export (${params.format}) for section "${section.name}" — ${rows.length} employee(s)`,
    ip: params.ip ?? null,
    skipLedger: true,
  });

  if (params.format === "csv") {
    const headers = [
      "Serial No",
      "Employee ID",
      "Employee Full Name",
      "Father / Husband Name",
      "Company Name",
      "Store / Location",
      "Department",
      "Section",
      "Subsection",
      "Designation / Role",
      "Employment Type",
      "Mobile Number",
      "Emergency Contact",
      "Blood Group",
      "Address",
      "Date of Birth",
      "Joining Date",
      "Employment Status",
      "Photo Reference URL",
      "QR Status",
      "QR Code Token",
      "QR Verification Payload URL",
      "QR Code Image URL",
      "Missing Information",
      "ID Card Design",
    ];
    const csvRows = exportRecords.map((r, idx) => [
      idx + 1,
      r.employeeCode,
      r.fullName,
      r.guardian,
      r.companyName,
      r.location,
      r.department,
      r.section,
      r.subsection,
      r.designation,
      r.employmentType,
      r.mobile,
      r.emergencyContact,
      r.bloodGroup,
      r.address,
      r.dateOfBirth,
      r.joiningDate,
      r.status,
      r.photoRef,
      r.qrStatus,
      r.qrToken,
      r.qrPayloadUrl,
      r.qrImageEndpoint,
      r.missingFields,
      r.cardDesign,
    ]);
    return {
      response: csvResponse(createCsv(headers, csvRows), `${fileBase}.csv`),
      sectionName: section.name,
      recordCount: rows.length,
    };
  }

  // Excel (.xlsx) with embedded Employee Photograph AND embedded scannable QR PNG
  const excelColumns = [
    { header: "Serial No", key: "serialNumber", width: 12 },
    { header: "Employee Photograph", key: "photo", width: 16 },
    { header: "Employee ID Number", key: "employeeCode", width: 18 },
    { header: "Employee Full Name", key: "fullName", width: 26 },
    { header: "Father / Husband Name", key: "guardian", width: 24 },
    { header: "Company Name", key: "companyName", width: 18 },
    { header: "Store / Location", key: "location", width: 24 },
    { header: "Department", key: "department", width: 20 },
    { header: "Section", key: "section", width: 20 },
    { header: "Subsection", key: "subsection", width: 18 },
    { header: "Designation / Role", key: "designation", width: 22 },
    { header: "Employment Type", key: "employmentType", width: 18 },
    { header: "Mobile Number", key: "mobile", width: 18, numFmt: "@" },
    { header: "Emergency Contact", key: "emergencyContact", width: 24 },
    { header: "Blood Group", key: "bloodGroup", width: 14 },
    { header: "Address", key: "address", width: 38 },
    { header: "Date of Birth", key: "dateOfBirth", width: 16, numFmt: "@" },
    { header: "Joining Date", key: "joiningDate", width: 16, numFmt: "@" },
    { header: "Employment Status", key: "status", width: 18 },
    { header: "Employee QR Code", key: "qrCode", width: 18 },
    { header: "QR Verification Payload", key: "qrPayloadUrl", width: 42 },
    { header: "Photo Reference URL", key: "photoRef", width: 36 },
    { header: "Missing Information", key: "missingFields", width: 28 },
    { header: "ID Card Design", key: "cardDesign", width: 18 },
  ];

  const excelRows = exportRecords.map((r, idx) => ({
    serialNumber: idx + 1,
    photo: "",
    ...r,
    qrCode: "",
  }));

  const summaryRows = [
    { metric: "Selected Section", value: section.name },
    { metric: "Parent Department", value: section.department?.name ?? "—" },
    { metric: "Total Employees Exported", value: rows.length },
    { metric: "Employees with Active QR", value: activeQrCount },
    { metric: "Employees Missing Photograph", value: missingPhotoCount },
    { metric: "Exported By", value: `${user.name} (${user.roleName})` },
    { metric: "Generated On (IST)", value: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) },
    ...[...missingCounts.entries()].map(([field, count]) => ({
      metric: `Missing Field: ${field}`,
      value: `${count} employee(s)`,
    })),
  ];

  const buffer = await createWorkbook(
    [
      {
        name: `${section.name.slice(0, 22)} ID Cards`,
        columns: excelColumns,
        rows: excelRows,
        photoColumnKey: "photo",
        photoData,
        qrColumnKey: "qrCode",
        qrData,
        rowHeight: 68,
        freezeCols: 4,
      },
      {
        name: "Validation Summary",
        columns: [
          { header: "Validation Check", key: "metric", width: 36 },
          { header: "Result / Value", key: "value", width: 44 },
        ],
        rows: summaryRows,
        rowHeight: 24,
        freezeCols: 0,
      },
    ],
    {
      title: `Section-Wise Employee ID Card Details — ${section.name}`,
      company: settings.companyName,
    },
  );

  return {
    response: xlsxResponse(buffer, `${fileBase}.xlsx`),
    sectionName: section.name,
    recordCount: rows.length,
  };
}
