import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { documentReviewSchema } from "../../lib/validation";
import {assertEmployeeIdInScope} from "../../lib/scope";
import { logActivity, writeAudit } from "../../lib/audit";
import { newReferenceId, parseId, removeFiles, requireDeleteUser, unreferencedPaths, withDeleteLock } from "../../lib/deletion";

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("documents.verify");
  const { id } = await ctx.params;
  const body = await parseJson(req);
  const data = documentReviewSchema.parse(body);

  const document = await prisma.employeeDocument.findUnique({
    where: { id: Number(id) },
    include: { employee: { select: { id: true, employeeCode: true, locationId: true } } },
  });
  if (!document) throw new HttpError(404, "Document not found");
  await assertEmployeeIdInScope(user, document.employee.id);

  await prisma.employeeDocument.update({
    where: { id: document.id },
    data: {
      verificationStatus: data.verificationStatus,
      hrRemarks: data.hrRemarks ?? null,
      verifiedById: user.id,
      verifiedAt: new Date(),
    },
  });

  await Promise.all([
    logActivity({
      employeeId: document.employeeId,
      actorId: user.id,
      action: "DOCUMENT_VERIFICATION",
      details: `${document.title}: ${data.verificationStatus}${data.hrRemarks ? ` — ${data.hrRemarks}` : ""}`,
    }),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: "DOCUMENT_VERIFICATION",
      entity: "employee_document",
      entityId: document.id,
      details: `${document.title} → ${data.verificationStatus}`,
      ip: clientIp(req),
    }),
  ]);

  return json({ ok: true });
});

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const { id } = await ctx.params;
  const documentId = parseId(id, "document");
  const user = await requireDeleteUser(req, "documents.delete", { entity: "employee_document", entityId: documentId });
  const referenceId = newReferenceId();

  const document = await withDeleteLock(`document:${documentId}`, async () => {
    const doc = await prisma.employeeDocument.findUnique({
      where: { id: documentId },
      include: { employee: { select: { id: true, employeeCode: true, locationId: true } } },
    });
    if (!doc) throw new HttpError(404, "Document not found or already deleted");
    await assertEmployeeIdInScope(user, doc.employee.id);

    await prisma.$transaction(async (tx) => {
      // Bank records that point at this file lose the link instead of keeping a dangling id.
      await tx.employeeBankDetail.updateMany({ where: { passbookDocumentId: doc.id }, data: { passbookDocumentId: null } });
      await tx.employeeBankDetail.updateMany({ where: { chequeDocumentId: doc.id }, data: { chequeDocumentId: null } });
      await tx.employeeDocument.delete({ where: { id: doc.id } });
      // Promote the most recent remaining version of this document group.
      if (doc.isCurrent) {
        const previous = await tx.employeeDocument.findFirst({
          where: { versionGroupId: doc.versionGroupId },
          orderBy: { version: "desc" },
        });
        if (previous) await tx.employeeDocument.update({ where: { id: previous.id }, data: { isCurrent: true } });
      }
    });
    return doc;
  });

  const { failed } = await removeFiles(await unreferencedPaths([document.filePath]));

  await Promise.all([
    logActivity({
      employeeId: document.employeeId,
      actorId: user.id,
      action: "DOCUMENT_DELETED",
      details: `${document.title} (v${document.version}) deleted`,
    }),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleCode,
      action: "DOCUMENT_DELETED",
      entity: "employee_document",
      entityId: document.id,
      employeeCode: document.employee.employeeCode,
      referenceId,
      result: failed ? "PARTIAL" : "SUCCESS",
      details: `${document.employee.employeeCode} — ${document.title}${failed ? " (file could not be removed)" : ""}`,
      ip: clientIp(req),
    }),
  ]);

  return json({ ok: true, referenceId, message: `${document.title} deleted` });
});
