import { assertDocumentInScope } from "../../../lib/scope";
import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../../lib/http";
import { saveUploadedFile, ALLOWED_DOC_TYPES } from "../../../lib/storage";

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("documents.upload");
  const params = await ctx.params;
  const id = Number(params.id);
  await assertDocumentInScope(user, id);

  const current = await prisma.employeeDocument.findUnique({
    where: { id },
    include: { employee: true },
  });
  if (!current) throw new HttpError(404, "Document not found");

  const form = await req.formData();
  const file = form.get("file");
  if (!file || !(file instanceof File)) {
    throw new HttpError(400, "Please select a replacement file");
  }

  const title = (form.get("title") as string)?.trim() || current.title;
  const description = (form.get("description") as string)?.trim() ?? current.description;
  const expiresAtStr = form.get("expiresAt") as string;

  const saved = await saveUploadedFile(file, {
    folder: `documents/emp-${current.employee.employeeCode}`,
    allowed: ALLOWED_DOC_TYPES,
  });

  await prisma.employeeDocument.update({
    where: { id: current.id },
    data: { isCurrent: false },
  });

  const newDoc = await prisma.employeeDocument.create({
    data: {
      employeeId: current.employeeId,
      categoryId: current.categoryId,
      versionGroupId: current.versionGroupId,
      version: current.version + 1,
      isCurrent: true,
      title,
      description,
      fileName: saved.originalName,
      filePath: saved.relativePath,
      mimeType: saved.mimeType,
      size: saved.size,
      verificationStatus: "PENDING",
      expiresAt: expiresAtStr ? new Date(expiresAtStr) : current.expiresAt,
      uploadedById: user.id,
    },
    include: { category: true, employee: true },
  });

  await prisma.documentVerificationHistory.create({
    data: {
      documentId: newDoc.id,
      oldStatus: current.verificationStatus,
      newStatus: "PENDING",
      remarks: `Document replaced (version ${newDoc.version} uploaded)`,
      verifiedById: user.id,
    },
  });

  return json(newDoc, { status: 201 });
});
