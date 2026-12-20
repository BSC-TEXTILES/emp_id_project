import { NextRequest } from "next/server";
import { db } from "../../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../../lib/http";
import { changeStatusSchema } from "../../../lib/validation";
import {assertEmployeeIdInScope} from "../../../lib/scope";
import { logActivity, writeAudit } from "../../../lib/audit";
import { afterEmployeeStatusChange } from "../../../lib/attendance/service";

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.status");
  const { id } = await ctx.params;
  const body = await parseJson(req);
  const data = changeStatusSchema.parse(body);

  const employee = await db.employee.findUnique({ where: { id: Number(id) } });
  if (!employee) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, employee.id);
  if (user.employeeId === employee.id) throw new HttpError(403, "You cannot change your own employment status");

  const status = await db.employeeStatus.findUnique({ where: { code: data.statusCode } });
  if (!status) throw new HttpError(422, "Invalid employee status");

  await db.employee.update({ where: { id: employee.id }, data: { statusCode: data.statusCode } });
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
  if (employee.statusCode !== data.statusCode) {
    // Status history, closing an open check-in and HR/Admin alerts (attendance module).
    await afterEmployeeStatusChange({
      user,
      employeeId: employee.id,
      fromStatus: employee.statusCode,
      toStatus: data.statusCode,
      reason: data.remarks ?? null,
    }).catch((error) => console.error("[attendance] status follow-up failed", error));
  }

  return json({ statusCode: data.statusCode });
});
