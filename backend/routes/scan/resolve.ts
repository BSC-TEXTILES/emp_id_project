import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../lib/http";
import {assertEmployeeIdInScope} from "../../lib/scope";
import { logActivity, writeAudit } from "../../lib/audit";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("scan.use");
  const token = req.nextUrl.searchParams.get("token")?.trim();
  const code = req.nextUrl.searchParams.get("code")?.trim().toUpperCase();

  if (!token && !code) throw new HttpError(422, "Provide a QR token or employee ID");

  let employee;
  if (token) {
    const qr = await prisma.employeeQrToken.findUnique({ where: { token }, include: { employee: true } });
    if (!qr || !qr.isActive) throw new HttpError(404, "Invalid or revoked QR code");
    employee = qr.employee;
    await prisma.employeeQrToken.update({ where: { id: qr.id }, data: { lastScannedAt: new Date() } });
  } else {
    const found = await prisma.employee.findUnique({ where: { employeeCode: code! } });
    if (!found) throw new HttpError(404, `No employee found with ID ${code}`);
    employee = found;
  }

  await assertEmployeeIdInScope(user, employee.id);

  await Promise.all([
    logActivity({
      employeeId: employee.id,
      actorId: user.id,
      action: token ? "QR_SCANNED" : "EMPLOYEE_SEARCHED",
      details: token ? "QR code scanned" : "Employee ID searched",
    }),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: token ? "QR_SCANNED" : "EMPLOYEE_LOOKUP",
      entity: "employee",
      entityId: employee.id,
      details: employee.employeeCode,
      ip: clientIp(req),
    }),
  ]);

  return json({
    employee: {
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      designation: null,
    },
    redirectTo: `/dashboard/employees/${employee.id}?scanned=1`,
  });
});
