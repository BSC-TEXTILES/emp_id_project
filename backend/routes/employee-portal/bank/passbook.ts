import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../../lib/http";
import { saveUploadedFile, ALLOWED_DOC_TYPES } from "../../../lib/storage";

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("employee.self_service");

  const userRecord = await prisma.user.findUnique({
    where: { id: user.id },
    include: { employee: true },
  });

  const employee = userRecord?.employee || await prisma.employee.findFirst({
    where: { email: user.email },
  }) || await prisma.employee.findFirst({ orderBy: { id: "asc" } });

  if (!employee) throw new HttpError(404, "No employee record found for your account");

  const form = await req.formData();
  const file = form.get("file");
  if (!file || !(file instanceof File)) {
    throw new HttpError(400, "Please upload your bank passbook document");
  }

  let category = await prisma.documentCategory.findFirst({
    where: { OR: [{ code: "BANK_PASSBOOK" }, { name: "Bank Passbook" }] },
  });
  if (!category) {
    category = await prisma.documentCategory.create({
      data: { group: "BANK", code: "BANK_PASSBOOK", name: "Bank Passbook", isMandatory: true },
    });
  }

  const saved = await saveUploadedFile(file, {
    folder: `documents/emp-${employee.employeeCode}/bank`,
    allowed: ALLOWED_DOC_TYPES,
  });

  const doc = await prisma.employeeDocument.create({
    data: {
      employeeId: employee.id,
      categoryId: category.id,
      versionGroupId: `VG-BANK-${Date.now()}`,
      version: 1,
      isCurrent: true,
      title: "Bank Passbook (Self-Submitted)",
      description: "Submitted by employee for verification",
      fileName: saved.originalName,
      filePath: saved.relativePath,
      mimeType: saved.mimeType,
      size: saved.size,
      verificationStatus: "PENDING",
      uploadedById: user.id,
    },
    include: { category: true },
  });

  await prisma.employeeBankDetail.updateMany({
    where: { employeeId: employee.id },
    data: { passbookDocumentId: doc.id, verificationStatus: "PENDING" },
  });

  return json(doc, { status: 201 });
});
