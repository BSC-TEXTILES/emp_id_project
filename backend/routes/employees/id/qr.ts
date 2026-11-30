import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../../lib/http";
import { assertEmployeeInScope } from "../../../lib/scope";
import { createQrToken, generateQrPng, qrVerifyUrl } from "../../../lib/qr";
import { logActivity, writeAudit } from "../../../lib/audit";

async function loadEmployee(id: number) {
  const employee = await prisma.employee.findUnique({
    where: { id },
    select: { id: true, employeeCode: true, fullName: true, locationId: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  return employee;
}

export const GET = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.view");
  const { id } = await ctx.params;
  const employee = await loadEmployee(Number(id));
  assertEmployeeInScope(user, employee.locationId);

  let token = await prisma.employeeQrToken.findFirst({
    where: { employeeId: employee.id, isActive: true },
  });

  if (!token) {
    if (!user.permissions.includes("qr.manage")) {
      throw new HttpError(404, "No active QR code for this employee");
    }
    token = await createQrToken(employee.id, user.id);
  }

  const png = await generateQrPng(qrVerifyUrl(token.token), 512);
  const headers = new Headers({
    "Content-Type": "image/png",
    "Cache-Control": "private, no-store",
  });
  if (req.nextUrl.searchParams.get("download") === "1") {
    headers.set("Content-Disposition", `attachment; filename="${employee.employeeCode}-qr.png"`);
  }
  return new Response(new Uint8Array(png), { headers });
});

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.manage");
  const { id } = await ctx.params;
  const employee = await loadEmployee(Number(id));
  assertEmployeeInScope(user, employee.locationId);

  const token = await createQrToken(employee.id, user.id);
  await Promise.all([
    logActivity({ employeeId: employee.id, actorId: user.id, action: "QR_REGENERATED", details: "QR code regenerated" }),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: "QR_REGENERATED",
      entity: "employee",
      entityId: employee.id,
      ip: clientIp(req),
    }),
  ]);

  return json({ token: token.token, url: qrVerifyUrl(token.token) });
});

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.manage");
  const { id } = await ctx.params;
  const employee = await loadEmployee(Number(id));
  assertEmployeeInScope(user, employee.locationId);

  await prisma.employeeQrToken.updateMany({
    where: { employeeId: employee.id, isActive: true },
    data: { isActive: false, revokedAt: new Date() },
  });
  await Promise.all([
    logActivity({ employeeId: employee.id, actorId: user.id, action: "QR_REVOKED", details: "QR code revoked" }),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: "QR_REVOKED",
      entity: "employee",
      entityId: employee.id,
      ip: clientIp(req),
    }),
  ]);

  return json({ ok: true });
});
