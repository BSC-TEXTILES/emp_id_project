import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../../lib/http";

export const PATCH = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("bank.manage");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);

  const body = (await req.json()) as any;
  const { status, remarks } = body;

  if (!["VERIFIED", "REJECTED"].includes(status)) {
    throw new HttpError(400, "Status must be VERIFIED or REJECTED");
  }

  const updated = await prisma.employeeBankDetail.update({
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

  return json(updated);
});
