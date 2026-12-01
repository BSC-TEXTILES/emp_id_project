import { employeeWhereFor } from "../../lib/scope";
import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { db } from "../../lib/db";
import { handler, json, requireApiUser } from "../../lib/http";

export const POST = handler(async (_req: NextRequest) => {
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
    count++;
  }

  return json({
    message: `Generated QR codes for ${count} employees`,
    generatedCount: count,
    totalRemaining: 0,
  });
});
