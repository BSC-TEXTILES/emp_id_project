import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { prisma } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { saveUploadedFile, ALLOWED_DOC_TYPES } from "../../lib/storage";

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
    throw new HttpError(400, "Please select a document file to upload");
  }

  const categoryId = Number(form.get("categoryId"));
  const title = (form.get("title") as string)?.trim() || file.name;

  if (!categoryId || isNaN(categoryId)) throw new HttpError(400, "categoryId is required");

  const saved = await saveUploadedFile(file, {
    folder: `documents/emp-${employee.employeeCode}`,
    allowed: ALLOWED_DOC_TYPES,
  });

  const doc = await prisma.employeeDocument.create({
    data: {
      employeeId: employee.id,
      categoryId,
      versionGroupId: `VG-${crypto.randomBytes(12).toString("hex")}`,
      version: 1,
      isCurrent: true,
      title,
      description: "Uploaded via Employee Self-Service Portal",
      fileName: saved.originalName,
      filePath: saved.relativePath,
      mimeType: saved.mimeType,
      size: saved.size,
      verificationStatus: "PENDING",
      uploadedById: user.id,
    },
    include: { category: true },
  });

  await prisma.documentVerificationHistory.create({
    data: {
      documentId: doc.id,
      oldStatus: "PENDING",
      newStatus: "PENDING",
      remarks: "Uploaded via Employee Self-Service, pending verification",
      verifiedById: user.id,
    },
  });

  return json(doc, { status: 201 });
});
