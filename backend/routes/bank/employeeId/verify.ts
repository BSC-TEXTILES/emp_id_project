import { NextRequest } from "next/server";
import { db } from "../../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../../lib/http";
import { assertEmployeeIdInScope } from "../../../lib/scope";
import { requireSection } from "../../../lib/section-guard";

export const PATCH = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("bank.manage");
  requireSection(user, "salary", "edit");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  if (!employeeId || isNaN(employeeId)) throw new HttpError(400, "Invalid employee ID");
  await assertEmployeeIdInScope(user, employeeId);

  const body = (await req.json()) as any;
  const { status, remarks } = body;

  if (!["VERIFIED", "REJECTED"].includes(status)) {
    throw new HttpError(400, "Status must be VERIFIED or REJECTED");
  }

  const updated = await db.employeeBankDetail.update({
    where: { employeeId },
    data: {
      verificationStatus: status,
      remarks: remarks || null,
      verifiedById: user.id,
      verifiedAt: new Date(),
    },
    include: {
      verifiedBy: { select: { id: true, name: true } },
    },
  });

  const { accountNumberEncrypted: _enc, ...safeUpdated } = updated;
  return json(safeUpdated);
});
