import { assertEmployeeIdInScope } from "../../../lib/scope";
import { requireSection } from "../../../lib/section-guard";
import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../../lib/http";
import { saveUploadedFile, ALLOWED_DOC_TYPES } from "../../../lib/storage";

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("bank.manage");
  requireSection(user, "salary", "edit");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  const form = await req.formData();
  const file = form.get("file");
  if (!file || !(file instanceof File)) {
    throw new HttpError(400, "Please upload a bank document file");
  }

  const type = ((form.get("type") as string) || "PASSBOOK").toUpperCase();
  const catCode = type === "PASSBOOK" ? "BANK_PASSBOOK" : "BANK_CANCELLED_CHEQUE";

  let category = await prisma.documentCategory.findFirst({
    where: {
      OR: [{ code: catCode }, { name: type === "PASSBOOK" ? "Bank Passbook" : "Cancelled Cheque" }],
    },
  });

  if (!category) {
    category = await prisma.documentCategory.create({
      data: {
        group: "BANK",
        code: catCode,
        name: type === "PASSBOOK" ? "Bank Passbook" : "Cancelled Cheque",
        isMandatory: type === "PASSBOOK",
      },
    });
  }

  const saved = await saveUploadedFile(file, {
    folder: `documents/emp-${employee.employeeCode}/bank`,
    allowed: ALLOWED_DOC_TYPES,
  });

  const doc = await prisma.employeeDocument.create({
    data: {
      employeeId,
      categoryId: category.id,
      versionGroupId: `VG-BANK-${Date.now()}`,
      version: 1,
      isCurrent: true,
      title: type === "PASSBOOK" ? "Bank Passbook" : "Cancelled Cheque",
      description: "Bank verification document",
      fileName: saved.originalName,
      filePath: saved.relativePath,
      mimeType: saved.mimeType,
      size: saved.size,
      verificationStatus: "PENDING",
      uploadedById: user.id,
    },
    include: { category: true },
  });

  if (type === "PASSBOOK") {
    await prisma.employeeBankDetail.updateMany({
      where: { employeeId },
      data: { passbookDocumentId: doc.id },
    });
  } else {
    await prisma.employeeBankDetail.updateMany({
      where: { employeeId },
      data: { chequeDocumentId: doc.id },
    });
  }

  return json(doc, { status: 201 });
});
