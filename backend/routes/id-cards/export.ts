import { NextRequest } from "next/server";
import { can } from "../../lib/auth";
import { db } from "../../lib/db";
import { requireApiUser, handler, HttpError } from "../../lib/http";
import { requireSection } from "../../lib/section-guard";
import { employeeWhereFor } from "../../lib/scope";
import { createCsv } from "../../lib/exports/csv";
import { createWorkbook } from "../../lib/exports/xlsx";
import { createIdCardDetailsPdf } from "../../lib/exports/pdf";
import { readEmployeePhoto } from "../../lib/id-card/photo";
import { formatDate } from "../../lib/format";
import { sortByNaturalAsc } from "../../lib/sort";
import { getSettings } from "../../lib/settings";
import { filtersFromQuery, trackDownload } from "../../lib/audit-trail/tracker";
import { profileUrl } from "../../lib/id-card/tokens";
import { idCardFilterWhere } from "../../lib/id-card/filters";

/**
 * GET /api/id-cards/export?format=csv|xlsx&q&locationId&statusCode&qr&ids=1,2
 * Permitted ID card records only (no personal, salary or document data).
 * The profile URL (it contains the QR access token) is included for QR managers only.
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
  photoPath: string | null;
  statusCode: string;
  designation: { name: string } | null;
  department: { name: string } | null;
  section: { name: string } | null;
  location: { name: string; code: string } | null;
  qrTokens: Array<{ token: string; isActive: boolean; createdAt: Date; lastScannedAt: Date | null; scanCount: number; revokedAt: Date | null }>;
};

const fmt = (d: Date | null | undefined) => (d ? new Date(d).toISOString().replace("T", " ").slice(0, 16) : "");

async function exportImpl(req: NextRequest): Promise<Response> {
  const user = await requireApiUser("qr.view");
  requireSection(user, "qr");
  if (!can(user, "exports.view") && !can(user, "qr.print")) throw new HttpError(403, "You do not have permission to export ID card records");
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
      photoPath: true,
      statusCode: true,
      designation: { select: { name: true } },
      department: { select: { name: true } },
      section: { select: { name: true } },
      location: { select: { name: true, code: true } },
      qrTokens: { orderBy: [{ isActive: "desc" }, { createdAt: "desc" }], take: 1 },
    },
  })) as Row[];
  const rows = sortByNaturalAsc(rowsRaw, (r) => r.employeeCode);

  const stamp = new Date().toISOString().slice(0, 10);
  if (format === "pdf") {
    const settings = await getSettings();
    const showUrl = can(user, "qr.manage");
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
        qrUrl: showUrl && t?.isActive ? profileUrl(t.token) : null,
        photo,
      });
    }
    const pdf = await createIdCardDetailsPdf({
      company: settings.companyName,
      title: "Employee ID Card Records (Ascending Order)",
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

  const showUrl = can(user, "qr.manage");
  const headers = ["Employee ID", "Name", "Designation", "Team / Department", "Location", "Employee Status", "QR Status", "QR Issued", "Last Scanned", "Scans", ...(showUrl ? ["Profile URL"] : [])];
  const data = rows.map((r) => {
    const t = r.qrTokens[0];
    const status = !t ? "Not issued" : t.isActive ? "Active" : "Revoked";
    return [
      r.employeeCode,
      r.fullName,
      r.designation?.name ?? "",
      r.department?.name ?? "",
      r.location ? `${r.location.name} (${r.location.code})` : "",
      r.statusCode,
      status,
      fmt(t?.createdAt),
      fmt(t?.lastScannedAt),
      t?.scanCount ?? 0,
      ...(showUrl ? [t?.isActive ? profileUrl(t.token) : ""] : []),
    ];
  });

  if (format === "csv") {
    return new Response(createCsv(headers, data), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="BSC_ID_Card_Records_${stamp}.csv"`, "Cache-Control": "no-store" },
    });
  }
  const settings = await getSettings();
  const keys = headers.map((_, i) => `c${i}`);
  const buffer = await createWorkbook(
    [
      {
        name: "ID Card Records",
        columns: headers.map((header, i) => ({ header, key: keys[i], width: i === 10 ? 60 : i === 1 ? 26 : 18 })),
        rows: data.map((row) => Object.fromEntries(row.map((v, i) => [keys[i], v]))),
      },
    ],
    { title: "ID Card Records", company: settings.companyName },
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
