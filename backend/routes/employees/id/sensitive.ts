import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../../lib/http";
import { assertEmployeeInScope } from "../../../lib/scope";
import { decryptSecret } from "../../../lib/crypto";
import { writeAudit } from "../../../lib/audit";

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.edit");
  const { id } = await ctx.params;
  const employee = await prisma.employee.findUnique({
    where: { id: Number(id) },
    select: { id: true, employeeCode: true, locationId: true, aadhaarEnc: true, panEnc: true, accountNumberEnc: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  assertEmployeeInScope(user, employee.locationId);

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "SENSITIVE_DATA_VIEWED",
    entity: "employee",
    entityId: employee.id,
    details: `Revealed Aadhaar/PAN/bank details for ${employee.employeeCode}`,
    ip: clientIp(req),
  });

  return json({
    aadhaarNumber: decryptSecret(employee.aadhaarEnc),
    panNumber: decryptSecret(employee.panEnc),
    accountNumber: decryptSecret(employee.accountNumberEnc),
  });
});
