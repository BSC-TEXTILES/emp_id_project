import { assertDocumentInScope } from "../../../lib/scope";
import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../../lib/http";

export const PATCH = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("documents.verify");
  const params = await ctx.params;
  const id = Number(params.id);
  await assertDocumentInScope(user, id);

  const body = (await req.json()) as any;
  const { status, remarks } = body;

  if (!["PENDING", "VERIFIED", "REJECTED"].includes(status)) {
    throw new HttpError(400, "Status must be PENDING, VERIFIED or REJECTED");
  }

  const doc = await prisma.employeeDocument.findUnique({ where: { id } });
  if (!doc) throw new HttpError(404, "Document not found");

  const oldStatus = doc.verificationStatus;
  const updated = await prisma.employeeDocument.update({
    where: { id },
    data: {
      verificationStatus: status,
      hrRemarks: remarks || null,
      verifiedById: user.id,
      verifiedAt: new Date(),
    },
    include: {
      category: true,
      employee: true,
      verifiedBy: { select: { id: true, name: true } },
    },
  });

  await prisma.documentVerificationHistory.create({
    data: {
      documentId: id,
      oldStatus,
      newStatus: status,
      remarks: remarks || `Verification status updated to ${status}`,
      verifiedById: user.id,
    },
  });

  return json(updated);
});
