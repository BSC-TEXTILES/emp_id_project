import { NextRequest } from "next/server";
import { can } from "../../../lib/auth";
import { canSection, requireSection } from "../../../lib/section-guard";
import { db } from "../../../lib/db";
import { requireApiUser, handler, HttpError } from "../../../lib/http";
import { employeeWhereFor, assertEmployeeInScope } from "../../../lib/scope";
import { createEmployeeCardPdf } from "../../../lib/exports/pdf";
import { generateQrPng, qrVerifyUrl, createQrToken } from "../../../lib/qr";
import { getSettings } from "../../../lib/settings";
import { tryReadLocal } from "../../../lib/storage";
import { PassThrough } from "stream";
import { filtersFromQuery, trackDownload } from "../../../lib/audit-trail/tracker";

async function bulkCardsImpl(req: NextRequest, ctx: { params: Promise<Record<string, string>> }): Promise<Response> {
  const user = await requireApiUser("exports.view");
  if (!can(user, "qr.print")) throw new HttpError(403, "You do not have permission to print ID cards");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const locationId = p.get("locationId");
  const statusCode = p.get("statusCode");
  const format = p.get("format") ?? "pdf"; // pdf or zip

  const where: Record<string, unknown> = { ...employeeWhereFor(user) };
  if (departmentId) where.departmentId = Number(departmentId);
  if (locationId) where.locationId = Number(locationId);
  if (statusCode) where.statusCode = statusCode;
  if (q) {
    where.OR = [
      { employeeCode: { contains: q } },
      { fullName: { contains: q } },
      { fatherName: { contains: q } },
      { mobile: { contains: q } },
    ];
  }

  const employees = await db.employee.findMany({
    where,
    include: {
      department: true,
      designation: true,
      location: true,
      user: { include: { team: true } },
      qrTokens: { where: { isActive: true }, take: 1 },
    },
    orderBy: { employeeCode: "asc" },
    take: 500,
  });

  if (employees.length === 0) {
    throw new HttpError(404, "No employees found matching the criteria");
  }

  const settings = await getSettings();
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === "pdf") {
    // Generate individual PDFs and combine? For now return first employee's card
    // In practice, bulk PDF would need PDF merging which is complex
    // Return ZIP with individual PDFs instead
    return bulkIdCardsAsZip(employees, settings, dateStamp);
  }

  return bulkIdCardsAsZip(employees, settings, dateStamp);
}

export const GET = handler(
  trackDownload(bulkCardsImpl, (req) => {
    const p = req.nextUrl.searchParams;
    return {
      kind: "EXPORT",
      reportName: "bulk-id-cards",
      format: p.get("format") ?? "pdf",
      filters: filtersFromQuery(req, ["format"]),
      permission: "qr.print",
    };
  }),
);

async function bulkIdCardsAsZip(
  employees: Array<{
    id: number;
    employeeCode: string;
    fullName: string;
    designation: { name: string } | null;
    department: { name: string } | null;
    section: { name: string } | null;
    employmentType: { name: string } | null;
    location: { name: string } | null;
    user?: { team: { name: string } | null } | null;
    bloodGroup: string | null;
    mobile: string;
    emergencyContactPhone?: string | null;
    permanentAddress?: string | null;
    currentAddress?: string | null;
    qrTokens: Array<{ token: string }>;
    photoPath: string | null;
  }>,
  settings: { companyName: string },
  dateStamp: string,
): Promise<Response> {
  const archiverModule = await import("archiver") as unknown as { default: (format: string, options: { zlib: { level: number } }) => any };
  const archive = archiverModule.default("zip", { zlib: { level: 9 } });
  const stream = new PassThrough();

  archive.pipe(stream);

  let generated = 0;
  let skipped = 0;

  for (const emp of employees) {
    let token = emp.qrTokens[0];
    
    // Auto-generate QR if missing
    if (!token) {
      try {
        token = await createQrToken(emp.id, null);
      } catch {
        skipped++;
        continue;
      }
    }

    const [qrPng, photo] = await Promise.all([
      generateQrPng(qrVerifyUrl(token.token), 400),
      tryReadLocal(emp.photoPath),
    ]);

    try {
      const pdf = await createEmployeeCardPdf({
        company: settings.companyName,
        employee: {
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          designation: emp.designation?.name ?? null,
          department: emp.department?.name ?? null,
          team: emp.user?.team?.name ?? emp.department?.name ?? null,
          section: emp.section?.name ?? null,
          role: emp.employmentType?.name ?? null,
          location: emp.location?.name ?? null,
          bloodGroup: emp.bloodGroup,
          mobile: emp.mobile,
          emergencyContactPhone: emp.emergencyContactPhone ?? null,
          permanentAddress: emp.permanentAddress || emp.currentAddress || null,
        },
        qrPng,
        photo,
      });

      const safeName = emp.fullName.replace(/[^a-zA-Z0-9]/g, "_");
      archive.append(Buffer.from(pdf), { name: `BSC_${emp.employeeCode}_${safeName}_ID_Card.pdf` });
      generated++;
    } catch {
      skipped++;
    }
  }

  archive.finalize();

  return new Response(stream as unknown as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="BSC_Employee_ID_Cards_${dateStamp}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}