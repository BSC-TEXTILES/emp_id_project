import { NextRequest } from "next/server";
import { canSection, requireSection } from "../../../lib/section-guard";
import { db } from "../../../lib/db";
import { requireApiUser, handler, HttpError } from "../../../lib/http";
import { recordAuditEvent } from "../../../lib/audit-trail/ledger";
import { trackDownload } from "../../../lib/audit-trail/tracker";
import {assertEmployeeIdInScope} from "../../../lib/scope";
import { createEmployeeCardPdf } from "../../../lib/exports/pdf";
import { generateQrPng, qrVerifyUrl, createQrToken } from "../../../lib/qr";
import { getSettings } from "../../../lib/settings";
import { tryReadLocal } from "../../../lib/storage";
import { can } from "../../../lib/auth";
import { composeAddress, readAddress } from "../../../lib/address";

async function cardImpl(_req: NextRequest, ctx: { params: Promise<Record<string, string>> }): Promise<Response> {
  const user = await requireApiUser("qr.view");
  requireSection(user, "qr");
  if (!can(user, "qr.print")) throw new HttpError(403, "You do not have permission to print ID cards");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    include: { department: true, section: true, designation: true, location: true, employmentType: true, user: { include: { team: true } } },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, employee.id);

  let token = await db.employeeQrToken.findFirst({ where: { employeeId, isActive: true } });
  if (!token) {
    if (!can(user, "qr.manage")) throw new HttpError(404, "No active QR code for this employee");
    token = await createQrToken(employeeId, user.id);
    await recordAuditEvent({
      eventType: "QR_GENERATED",
      description: `QR code generated for ${employee.employeeCode} while producing the ID card`,
      employeeId,
      permission: "qr.manage",
      entity: "employee",
      entityId: employeeId,
    });
  }

  const [qrPng, settings, photo] = await Promise.all([
    generateQrPng(qrVerifyUrl(token.token), 400),
    getSettings(),
    tryReadLocal(employee.photoPath),
  ]);

  const sideParam = _req.nextUrl.searchParams.get("side");
  const side = sideParam === "front" ? "front" : sideParam === "back" ? "back" : "both";

  const pdf = await createEmployeeCardPdf({
    company: settings.companyName,
    side,
    employee: {
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      designation: employee.designation?.name ?? null,
      department: employee.department?.name ?? null,
      team: employee.user?.team?.name ?? employee.department?.name ?? null,
      section: employee.section?.name ?? null,
      role: employee.employmentType?.name ?? null,
      location: employee.location?.name ?? null,
      locationCode: employee.location?.code ?? null,
      storePhone: employee.location?.phone ?? settings.companyPhone ?? null,
      storeAddress: employee.location?.address ?? null,
      bloodGroup: employee.bloodGroup,
      mobile: employee.mobile,
      emergencyContactPhone: employee.emergencyContactPhone ?? null,
      permanentAddress: composeAddress(readAddress(employee as unknown as Record<string, unknown>, "permanent")) || employee.currentAddress || null,
    },
    qrPng,
    photo,
  });

  const safeName = employee.fullName.replace(/[^a-zA-Z0-9]/g, "_");
  const isDownload = _req.nextUrl.searchParams.has("download") || _req.nextUrl.searchParams.get("download") === "1";
  const disposition = isDownload ? "attachment" : "inline";
  const suffix = side === "front" ? "_Front" : side === "back" ? "_Back" : "";

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="BSC_${employee.employeeCode}_${safeName}_ID_Card${suffix}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}

export const GET = handler(
  trackDownload(cardImpl, (req) => {
    const sp = req.nextUrl.searchParams;
    const isDownload = sp.has("download");
    return {
      kind: "ID_CARD",
      reportName: "employee-id-card",
      format: `pdf-${sp.get("side") ?? "both"}`,
      employeeId: Number(req.nextUrl.pathname.split("/").at(-2)) || null,
      permission: "qr.print",
      deliveredEventType: isDownload ? "ID_CARD_DOWNLOADED" : "ID_CARD_PREVIEWED",
    };
  }),
);
