import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../../lib/http";
import { changeStatusSchema } from "../../../lib/validation";
import { assertEmployeeInScope } from "../../../lib/scope";
import { logActivity, writeAudit } from "../../../lib/audit";

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.status");
  const { id } = await ctx.params;
  const body = await parseJson(req);
  const data = changeStatusSchema.parse(body);

  const employee = await prisma.employee.findUnique({ where: { id: Number(id) } });
  if (!employee) throw new HttpError(404, "Employee not found");
  assertEmployeeInScope(user, employee.locationId);

  const status = await prisma.employeeStatus.findUnique({ where: { code: data.statusCode } });
  if (!status) throw new HttpError(422, "Invalid employee status");

  await prisma.employee.update({ where: { id: employee.id }, data: { statusCode: data.statusCode } });
  await Promise.all([
    logActivity({
      employeeId: employee.id,
      actorId: user.id,
      action: "STATUS_CHANGED",
      details: `${employee.statusCode} → ${data.statusCode}${data.remarks ? ` — ${data.remarks}` : ""}`,
    }),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: "EMPLOYEE_STATUS_CHANGED",
      entity: "employee",
      entityId: employee.id,
      details: `${employee.employeeCode}: ${employee.statusCode} → ${data.statusCode}`,
      ip: clientIp(req),
    }),
  ]);

  return json({ statusCode: data.statusCode });
});
