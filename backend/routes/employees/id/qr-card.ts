import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, HttpError } from "../../../lib/http";
import { assertEmployeeInScope } from "../../../lib/scope";
import { createEmployeeCardPdf } from "../../../lib/exports/pdf";
import { generateQrPng, qrVerifyUrl, createQrToken } from "../../../lib/qr";
import { getSettings } from "../../../lib/settings";
import { tryReadLocal } from "../../../lib/storage";
import { can } from "../../../lib/auth";

export const GET = handler(async (_req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.view");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    include: { department: true, designation: true, location: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  assertEmployeeInScope(user, employee.locationId);

  let token = await prisma.employeeQrToken.findFirst({ where: { employeeId, isActive: true } });
  if (!token) {
    if (!can(user, "qr.manage")) throw new HttpError(404, "No active QR code for this employee");
    token = await createQrToken(employeeId, user.id);
  }

  const [qrPng, settings, photo] = await Promise.all([
    generateQrPng(qrVerifyUrl(token.token), 400),
    getSettings(),
    tryReadLocal(employee.photoPath),
  ]);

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
});
