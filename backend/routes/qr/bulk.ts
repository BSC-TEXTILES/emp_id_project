import { employeeWhereFor } from "../../lib/scope";
import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, clientIp } from "../../lib/http";
import { writeAudit, logActivity } from "../../lib/audit";

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("qr.manage");

  const employeesWithoutQr = await db.employee.findMany({
    where: {
      qrTokens: { none: { isActive: true } },
      ...employeeWhereFor(user),
    },
    select: { id: true, employeeCode: true },
  });

  let count = 0;
  for (const emp of employeesWithoutQr) {
    const token = `QR_${emp.employeeCode}_${crypto.randomBytes(16).toString("hex")}`;
    await db.employeeQrToken.create({
      data: {
        employeeId: emp.id,
        token,
        isActive: true,
        createdById: user.id,
      },
    });
    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleCode,
      action: "QR_GENERATED",
      entity: "employee",
      entityId: emp.id,
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      permission: "qr.manage",
      details: `Bulk QR generated for ${emp.employeeCode}`,
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });
    await logActivity({
      employeeId: emp.id,
      actorId: user.id,
      action: "QR_GENERATED",
      details: `Bulk QR generated for ${emp.employeeCode}`,
    });
    count++;
  }

  return json({
    message: `Generated QR codes for ${count} employees`,
    generatedCount: count,
    totalRemaining: 0,
  });
});
