import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { saveUploadedFile, ALLOWED_DOC_TYPES } from "../../lib/storage";

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("employee.self_service");

  const userRecord = await db.user.findUnique({
    where: { id: user.id },
    include: { employee: true },
  });

  const employee =
    userRecord?.employee ||
    (user.email
      ? await db.employee.findFirst({ where: { email: user.email } })
      : null);

  if (!employee) throw new HttpError(404, "No employee record found for your account");

  const form = await req.formData();
  const file = form.get("file");
  if (!file || !(file instanceof File)) {
    throw new HttpError(400, "Please select a document file to upload");
  }

  let categoryId = Number(form.get("categoryId"));
  const categoryKey = String(form.get("category") ?? "").trim();
  if ((!categoryId || Number.isNaN(categoryId)) && categoryKey) {
    const matched = await db.documentCategory.findFirst({
      where: {
        isActive: true,
        OR: [{ code: categoryKey }, { group: categoryKey }, { name: categoryKey }],
      },
      orderBy: { sortOrder: "asc" },
    });
    if (matched) {
      categoryId = matched.id;
    } else {
      const created = await db.documentCategory.create({
        data: {
          group: categoryKey.slice(0, 40),
          code: `SELF_${categoryKey.toUpperCase().replace(/[^A-Z0-9_]+/g, "_").slice(0, 40)}`,
          name: categoryKey.replace(/_/g, " "),
          isMandatory: false,
        },
      });
      categoryId = created.id;
    }
  }

  const title =
    (form.get("documentName") as string)?.trim() ||
    (form.get("title") as string)?.trim() ||
    file.name;

  if (!categoryId || Number.isNaN(categoryId)) throw new HttpError(400, "Document category is required");

  const saved = await saveUploadedFile(file, {
    folder: `documents/emp-${employee.employeeCode}`,
    allowed: ALLOWED_DOC_TYPES,
  });

  const doc = await db.employeeDocument.create({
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

  await db.documentVerificationHistory.create({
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
