import { NextRequest } from "next/server";
import { canSection, requireSection } from "../../../lib/section-guard";
import crypto from "crypto";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../../lib/http";
import { saveUploadedFile, ALLOWED_DOC_TYPES, deleteStoredFile } from "../../../lib/storage";
import {assertEmployeeIdInScope} from "../../../lib/scope";
import { logActivity, notifyRoles, writeAudit, HR_ROLES } from "../../../lib/audit";

export const GET = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("documents.view");
  requireSection(user, "documents");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, locationId: true } });
  if (!employee) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, employee.id);

  const includeHistory = req.nextUrl.searchParams.get("history") === "1";
  const documents = await prisma.employeeDocument.findMany({
    where: { employeeId, ...(includeHistory ? {} : { isCurrent: true }) },
    orderBy: [{ uploadedAt: "desc" }],
    include: {
      category: { select: { id: true, name: true } },
      uploadedBy: { select: { name: true } },
      verifiedBy: { select: { name: true } },
    },
  });

  return json({ documents });
});

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("documents.upload");
  requireSection(user, "documents");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, employee.id);

  const form = await req.formData();
  const file = form.get("file");
  const title = String(form.get("title") ?? "").trim();
  const description = String(form.get("description") ?? "").trim();
  const categoryId = Number(form.get("categoryId"));

  if (!(file instanceof File)) throw new HttpError(422, "Select a document to upload", { file: "Select a document to upload" });
  if (title.length < 2) throw new HttpError(422, "Document title is required", { title: "Document title is required" });
  if (title.length > 160) throw new HttpError(422, "Document title is too long");
  const category = await prisma.documentCategory.findUnique({ where: { id: categoryId } });
  if (!category) throw new HttpError(422, "Select a document category", { categoryId: "Select a document category" });

  const stored = await saveUploadedFile(file, {
    folder: `documents/employee-${employeeId}`,
    allowed: ALLOWED_DOC_TYPES,
  });

  try {
    const existing = await prisma.employeeDocument.findFirst({
      where: { employeeId, categoryId, title, isCurrent: true },
      orderBy: { version: "desc" },
    });

    const document = await prisma.$transaction(async (tx) => {
      if (existing) {
        await tx.employeeDocument.update({
          where: { id: existing.id },
          data: { isCurrent: false },
        });
      }
      const maxVersion = existing
        ? (
            await tx.employeeDocument.aggregate({
              where: { versionGroupId: existing.versionGroupId },
              _max: { version: true },
            })
          )._max.version ?? existing.version
        : 0;

      return tx.employeeDocument.create({
        data: {
          employeeId,
          categoryId,
          title,
          description: description || null,
          fileName: stored.originalName,
          filePath: stored.relativePath,
          mimeType: stored.mimeType,
          size: stored.size,
          versionGroupId: existing?.versionGroupId ?? crypto.randomUUID(),
          version: maxVersion + 1,
          isCurrent: true,
          uploadedById: user.id,
        },
      });
    });

    await Promise.all([
      logActivity({
        employeeId,
        actorId: user.id,
        action: existing ? "DOCUMENT_REPLACED" : "DOCUMENT_UPLOADED",
        details: `${category.name}: ${title} (v${document.version})`,
      }),
      writeAudit({
        actorId: user.id,
        actorName: user.name,
        action: "DOCUMENT_UPLOADED",
        entity: "employee_document",
        entityId: document.id,
        details: `${employee.employeeCode} — ${title} v${document.version}`,
        ip: clientIp(req),
      }),
      notifyRoles(
        HR_ROLES,
        {
          type: "DOCUMENT",
          title: "Document pending verification",
          message: `${title} uploaded for ${employee.fullName} (${employee.employeeCode}).`,
          link: `/dashboard/employees/${employeeId}?tab=documents`,
        },
        user.id,
      ),
    ]);

    return json({ document }, { status: 201 });
  } catch (error) {
    await deleteStoredFile(stored.relativePath).catch(() => undefined);
    throw error;
  }
});
