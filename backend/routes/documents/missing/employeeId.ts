import { assertEmployeeIdInScope } from "../../../lib/scope";
import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { handler, json, requireApiUser } from "../../../lib/http";

export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("documents.view");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const mandatoryCategories = await prisma.documentCategory.findMany({
    where: { isMandatory: true, isActive: true },
    orderBy: { sortOrder: "asc" },
  });

  const uploaded = await prisma.employeeDocument.findMany({
    where: {
      employeeId,
      isCurrent: true,
      verificationStatus: { in: ["PENDING", "VERIFIED"] },
    },
    select: { categoryId: true, verificationStatus: true },
  });

  const uploadedCategoryIds = new Set(uploaded.map((d) => d.categoryId));

  const result = mandatoryCategories.map((cat) => ({
    ...cat,
    isMissing: !uploadedCategoryIds.has(cat.id),
    status: uploaded.find((d) => d.categoryId === cat.id)?.verificationStatus || "NOT_UPLOADED",
  }));

  return json(result);
});
