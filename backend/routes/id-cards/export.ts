import { NextRequest } from "next/server";
import { composeAddress, readAddress } from "../../lib/address";
import { can } from "../../lib/auth";
import { db } from "../../lib/db";
import { createCsv } from "../../lib/exports/csv";
import { createIdCardDetailsPdf } from "../../lib/exports/pdf";
import { createWorkbook, loadEmployeePhotos } from "../../lib/exports/xlsx";
import { formatDate } from "../../lib/format";
import { idCardFilterWhere } from "../../lib/id-card/filters";
import { readEmployeePhoto } from "../../lib/id-card/photo";
import { CURRENT_CARD_DESIGN_VERSION, profileUrl } from "../../lib/id-card/tokens";
import { requireApiUser, handler, HttpError } from "../../lib/http";
import { appUrl, generateQrPng } from "../../lib/qr";
import { requireSection } from "../../lib/section-guard";
import { employeeWhereFor } from "../../lib/scope";
import { getSettings } from "../../lib/settings";
import { sortByNaturalAsc } from "../../lib/sort";
import { filtersFromQuery, trackDownload } from "../../lib/audit-trail/tracker";

/**
 * GET /api/id-cards/export?format=csv|xlsx|pdf&q&locationId&sectionId&statusCode&qr&ids=1,2
 * Exports approved ID card details with embedded photographs, scannable QR codes (Excel/PDF),
 * and full QR verification URLs & tokens (CSV/Excel/PDF).
 */

type Row = {
  id: number;
  employeeCode: string;
  fullName: string;
  fatherName: string;
  guardianRelation: string | null;
  mobile: string;
  bloodGroup: string | null;
  joiningDate: Date | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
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
  designation: { name: string } | null;
  department: { name: string } | null;
  section: { name: string } | null;
  location: { name: string; code: string } | null;
  qrTokens: Array<{
    token: string;
    isActive: boolean;
    cardDesignVersion?: string | null;
    createdAt: Date;
    lastScannedAt: Date | null;
    scanCount: number;
    revokedAt: Date | null;
  }>;
};

const fmt = (d: Date | null | undefined) => (d ? new Date(d).toISOString().replace("T", " ").slice(0, 16) : "");

function employeeAddressText(r: Row): string {
  const present = composeAddress(readAddress(r as unknown as Record<string, unknown>, "present"));
  const permanent = composeAddress(readAddress(r as unknown as Record<string, unknown>, "permanent"));
  return present || permanent || (typeof r.currentAddress === "string" ? r.currentAddress.trim() : "") || "";
}

async function exportImpl(req: NextRequest): Promise<Response> {
  const user = await requireApiUser("qr.view");
  requireSection(user, "qr");
  if (!can(user, "exports.view") && !can(user, "qr.print")) {
    throw new HttpError(403, "You do not have permission to export ID card records");
  }
  const p = req.nextUrl.searchParams;
  const rawFormat = p.get("format");
  const format = rawFormat === "xlsx" ? "xlsx" : rawFormat === "pdf" ? "pdf" : "csv";
  const ids = (p.get("ids") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const where = { AND: [employeeWhereFor(user), ids.length ? { id: { in: ids } } : idCardFilterWhere(p)] };

  const rowsRaw = (await db.employee.findMany({
    where,
    orderBy: { employeeCode: "asc" },
    take: 5000,
    select: {
      id: true,
      employeeCode: true,
      fullName: true,
      fatherName: true,
      guardianRelation: true,
      mobile: true,
      bloodGroup: true,
      joiningDate: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
      photoPath: true,
      statusCode: true,
      currentAddress: true,
      permanentAddress: true,
      presentHouse: true,
      presentStreet: true,
      presentArea: true,
      presentVillage: true,
      presentCity: true,
      presentDistrict: true,
      presentState: true,
      presentPincode: true,
      presentCountry: true,
      permanentHouse: true,
      permanentStreet: true,
      permanentArea: true,
      permanentVillage: true,
      permanentCity: true,
      permanentDistrict: true,
      permanentState: true,
      permanentPincode: true,
      permanentCountry: true,
      designation: { select: { name: true } },
      department: { select: { name: true } },
      section: { select: { name: true } },
      location: { select: { name: true, code: true } },
      qrTokens: { orderBy: [{ isActive: "desc" }, { createdAt: "desc" }, { id: "desc" }], take: 1 },
    },
  })) as Row[];
  const rows = sortByNaturalAsc(rowsRaw, (r) => r.employeeCode);

  const stamp = new Date().toISOString().slice(0, 10);
  const canSeeQrLink = can(user, "qr.manage") || can(user, "qr.print") || can(user, "exports.view");

  if (format === "pdf") {
    const settings = await getSettings();
    const pdfRows = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const t = r.qrTokens[0];
      const photo = await readEmployeePhoto(r.id, r.photoPath).catch(() => null);
      pdfRows.push({
        serialNumber: i + 1,
        employeeCode: r.employeeCode,
        fullName: r.fullName,
        fatherName: r.fatherName,
        guardianRelation: r.guardianRelation,
        department: r.department?.name ?? "—",
        section: r.section?.name ?? "—",
        designation: r.designation?.name ?? "—",
        location: r.location ? `${r.location.name} (${r.location.code})` : "—",
        joiningDate: formatDate(r.joiningDate),
        mobile: r.mobile,
        bloodGroup: r.bloodGroup ?? "—",
        status: r.statusCode,
        qrStatus: !t ? "Not Issued" : t.isActive ? "Active" : "Revoked",
        qrToken: t ? t.token : "Not Generated",
        qrUrl: canSeeQrLink && t?.isActive ? profileUrl(t.token) : null,
        photo,
      });
    }
    const pdf = await createIdCardDetailsPdf({
      company: settings.companyName,
      title: "Employee ID Card Records (Approved v2 Design · Ascending Order)",
      subtitle: `${rows.length} employee(s) · ${stamp}`,
      rows: pdfRows,
    });
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="BSC_ID_Card_Records_${stamp}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const baseUrl = appUrl();
  if (format === "csv") {
    const headers = [
      "Employee ID",
      "Name",
      "Designation",
      "Team / Department",
      "Section",
      "Location",
      "Mobile Number",
      "Emergency Contact",
      "Blood Group",
      "Joining Date",
      "Address",
      "Employee Status",
      "ID Card Design",
      "QR Status",
      "QR Issued",
      "Last Scanned",
      "Scans",
      ...(canSeeQrLink ? ["QR Code Token", "QR Verification URL", "QR Image URL"] : []),
    ];
    const data = rows.map((r) => {
      const t = r.qrTokens[0];
      const status = !t ? "Not issued" : t.isActive ? "Active" : "Revoked";
      const design = t?.cardDesignVersion === CURRENT_CARD_DESIGN_VERSION ? "BSC Approved v2" : t?.cardDesignVersion ?? "Pending Migration";
      const verifyUrl = t?.isActive ? profileUrl(t.token) : "";
      const qrImgUrl = t?.isActive ? `${baseUrl}/api/employees/${r.id}/qr` : "";
      const emergency = [r.emergencyContactName, r.emergencyContactPhone].filter(Boolean).join(" · ");
      return [
        r.employeeCode,
        r.fullName,
        r.designation?.name ?? "",
        r.department?.name ?? "",
        r.section?.name ?? "",
        r.location ? `${r.location.name} (${r.location.code})` : "",
        r.mobile,
        emergency,
        r.bloodGroup ?? "",
        formatDate(r.joiningDate),
        employeeAddressText(r),
        r.statusCode,
        design,
        status,
        fmt(t?.createdAt),
        fmt(t?.lastScannedAt),
        t?.scanCount ?? 0,
        ...(canSeeQrLink ? [t?.isActive ? t.token : "", verifyUrl, qrImgUrl] : []),
      ];
    });
    return new Response(createCsv(headers, data), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="BSC_ID_Card_Records_${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const settings = await getSettings();
  const [photosById] = await Promise.all([loadEmployeePhotos(rows.map((r) => r.id))]);
  const photoData = new Map<number, Uint8Array>();
  const qrData = new Map<number, Uint8Array>();

  const excelRows = await Promise.all(
    rows.map(async (r, idx) => {
      const rowIndex = idx + 1;
      const photoBuf = photosById.get(r.id);
      if (photoBuf && photoBuf.length > 0) {
        photoData.set(rowIndex, photoBuf);
      }
      const t = r.qrTokens[0];
      const verifyUrl = t?.isActive ? profileUrl(t.token) : "";
      if (verifyUrl) {
        try {
          const qrPng = await generateQrPng(verifyUrl, 240);
          qrData.set(rowIndex, new Uint8Array(qrPng));
        } catch {
          // Leave QR cell text fallback when QR image fails
        }
      }
      const status = !t ? "Not issued" : t.isActive ? "Active" : "Revoked";
      const design = t?.cardDesignVersion === CURRENT_CARD_DESIGN_VERSION ? "BSC Approved v2" : t?.cardDesignVersion ?? "Pending Migration";
      return {
        photo: "",
        qrCode: "",
        employeeCode: r.employeeCode,
        fullName: r.fullName,
        designation: r.designation?.name ?? "",
        department: r.department?.name ?? "",
        section: r.section?.name ?? "",
        location: r.location ? `${r.location.name} (${r.location.code})` : "",
        mobile: r.mobile,
        emergencyContact: [r.emergencyContactName, r.emergencyContactPhone].filter(Boolean).join(" · "),
        bloodGroup: r.bloodGroup ?? "",
        joiningDate: formatDate(r.joiningDate),
        address: employeeAddressText(r),
        statusCode: r.statusCode,
        cardDesign: design,
        qrStatus: status,
        qrIssued: fmt(t?.createdAt),
        lastScanned: fmt(t?.lastScannedAt),
        scans: t?.scanCount ?? 0,
        ...(canSeeQrLink ? { qrToken: t?.isActive ? t.token : "", qrVerifyUrl: verifyUrl } : {}),
      };
    }),
  );

  const columns = [
    { header: "Employee Photo", key: "photo", width: 16 },
    { header: "Employee QR Code", key: "qrCode", width: 16 },
    { header: "Employee ID", key: "employeeCode", width: 16 },
    { header: "Name", key: "fullName", width: 26 },
    { header: "Designation", key: "designation", width: 22 },
    { header: "Team / Department", key: "department", width: 22 },
    { header: "Section", key: "section", width: 20 },
    { header: "Location", key: "location", width: 22 },
    { header: "Mobile Number", key: "mobile", width: 16, numFmt: "@" },
    { header: "Emergency Contact", key: "emergencyContact", width: 24 },
    { header: "Blood Group", key: "bloodGroup", width: 14 },
    { header: "Joining Date", key: "joiningDate", width: 16 },
    { header: "Address", key: "address", width: 38 },
    { header: "Employee Status", key: "statusCode", width: 16 },
    { header: "ID Card Design", key: "cardDesign", width: 18 },
    { header: "QR Status", key: "qrStatus", width: 14 },
    { header: "QR Issued", key: "qrIssued", width: 18 },
    { header: "Last Scanned", key: "lastScanned", width: 18 },
    { header: "Scans", key: "scans", width: 10 },
    ...(canSeeQrLink
      ? [
          { header: "QR Code Token", key: "qrToken", width: 30, numFmt: "@" },
          { header: "QR Verification URL", key: "qrVerifyUrl", width: 52 },
        ]
      : []),
  ];

  const buffer = await createWorkbook(
    [
      {
        name: "ID Card Records",
        columns,
        rows: excelRows,
        photoColumnKey: "photo",
        photoData,
        qrColumnKey: "qrCode",
        qrData,
        rowHeight: 64,
        freezeCols: 4,
      },
    ],
    { title: "ID Card Records (Approved v2 Design & Unified QR)", company: settings.companyName },
  );
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="BSC_ID_Card_Records_${stamp}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}

export const GET = handler(
  trackDownload(
    (req) => exportImpl(req),
    (req) => ({
      kind: "EXPORT",
      reportName: "id-card-records",
      format:
        req.nextUrl.searchParams.get("format") === "xlsx"
          ? "xlsx"
          : req.nextUrl.searchParams.get("format") === "pdf"
            ? "pdf"
            : "csv",
      filters: filtersFromQuery(req, ["format"]),
      permission: "qr.view",
    }),
  ),
);
