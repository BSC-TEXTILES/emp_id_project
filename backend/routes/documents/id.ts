import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { documentReviewSchema } from "../../lib/validation";
import { assertEmployeeInScope } from "../../lib/scope";
import { logActivity, writeAudit } from "../../lib/audit";
import { deleteStoredFile } from "../../lib/storage";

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
  assertEmployeeInScope(user, document.employee.locationId);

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
  const user = await requireApiUser("documents.delete");
  const { id } = await ctx.params;
  const document = await prisma.employeeDocument.findUnique({
    where: { id: Number(id) },
    include: { employee: { select: { id: true, employeeCode: true, locationId: true } } },
  });
  if (!document) throw new HttpError(404, "Document not found");
  assertEmployeeInScope(user, document.employee.locationId);

  await prisma.employeeDocument.delete({ where: { id: document.id } });
  await deleteStoredFile(document.filePath).catch(() => undefined);

  // Promote the most recent remaining version of this document group.
  const previous = await prisma.employeeDocument.findFirst({
    where: { versionGroupId: document.versionGroupId },
    orderBy: { version: "desc" },
  });
  if (previous) await prisma.employeeDocument.update({ where: { id: previous.id }, data: { isCurrent: true } });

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
      action: "DOCUMENT_DELETED",
      entity: "employee_document",
      entityId: document.id,
      details: `${document.employee.employeeCode} — ${document.title}`,
      ip: clientIp(req),
    }),
  ]);

  return json({ ok: true });
});
