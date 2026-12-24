import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "../../lib/db";
import { handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { requireDeleteUser, newReferenceId } from "../../lib/deletion";
import { writeAudit } from "../../lib/audit";

const bulkOrgDeleteSchema = z.object({
  entity: z.enum(["sections", "departments", "subsections", "floors"]).default("sections"),
  ids: z
    .array(z.coerce.number().int().positive())
    .min(1, "Select at least one record to delete")
    .max(200, "Select at most 200 records at a time"),
});

async function sectionUsageCount(sectionId: number): Promise<number> {
  const subsections = await db.subsection.findMany({ where: { sectionId }, select: { id: true } });
  const subIds = subsections.map((s) => s.id);
  const where = {
    OR: [{ sectionId }, ...(subIds.length ? [{ subsectionId: { in: subIds } }] : [])],
  };
  const [employees, registrations, assignments] = await Promise.all([
    db.employee.count({ where }),
    db.employeeRegistration.count({ where }),
    db.employeeDepartmentAssignment.count({ where }),
  ]);
  return employees + registrations + assignments;
}

export const POST = handler(async (req: NextRequest) => {
  const body = await parseJson(req);
  const { entity, ids } = bulkOrgDeleteSchema.parse(body);
  const uniqueIds = [...new Set(ids)];

  const user = await requireDeleteUser(req, "masters.delete", { entity, entityId: "bulk" });
  const referenceId = newReferenceId();
  const ip = clientIp(req);

  const deleted: Array<{ id: number; name: string }> = [];
  const skipped: Array<{ id: number; name?: string; reason: string }> = [];

  for (const id of uniqueIds) {
    try {
      if (entity === "sections") {
        const section = await db.employeeSection.findUnique({ where: { id }, select: { id: true, name: true } });
        if (!section) {
          skipped.push({ id, reason: "Section not found or already deleted" });
          continue;
        }
        const inUse = await sectionUsageCount(id);
        if (inUse > 0) {
          skipped.push({ id, name: section.name, reason: `In use by ${inUse} employee/registration/assignment record(s)` });
          continue;
        }
        await db.$transaction(async (tx) => {
          await tx.subsection.deleteMany({ where: { sectionId: id } });
          await tx.employeeSection.delete({ where: { id } });
        });
        deleted.push({ id, name: section.name });
      } else if (entity === "subsections") {
        const sub = await db.subsection.findUnique({
          where: { id },
          include: { _count: { select: { employees: true, registrations: true } } },
        });
        if (!sub) {
          skipped.push({ id, reason: "Subsection not found" });
          continue;
        }
        if (sub._count.employees || sub._count.registrations) {
          skipped.push({ id, name: sub.name, reason: "In use by employees or registrations" });
          continue;
        }
        await db.subsection.delete({ where: { id } });
        deleted.push({ id, name: sub.name });
      } else if (entity === "floors") {
        const floor = await db.floor.findUnique({
          where: { id },
          include: { _count: { select: { employees: true, registrations: true, departments: true } } },
        });
        if (!floor) {
          skipped.push({ id, reason: "Floor not found" });
          continue;
        }
        if (floor._count.employees || floor._count.registrations || floor._count.departments) {
          skipped.push({ id, name: floor.name, reason: "In use by employees, registrations or departments" });
          continue;
        }
        await db.floor.delete({ where: { id } });
        deleted.push({ id, name: floor.name });
      } else {
        const dept = await db.department.findUnique({
          where: { id },
          select: {
            name: true,
            sections: { select: { id: true } },
            _count: { select: { employees: true, registrations: true, assignments: true, historyFrom: true, historyTo: true } },
          },
        });
        if (!dept) {
          skipped.push({ id, reason: "Department not found" });
          continue;
        }
        const sectionIds = dept.sections.map((s: { id: number }) => s.id);
        let childInUse = 0;
        for (const sid of sectionIds) childInUse += await sectionUsageCount(sid);
        const totalUse = dept._count.employees + dept._count.registrations + dept._count.assignments + dept._count.historyFrom + dept._count.historyTo + childInUse;
        if (totalUse > 0) {
          skipped.push({ id, name: dept.name, reason: "Department or its sections are in use" });
          continue;
        }
        await db.$transaction(async (tx) => {
          if (sectionIds.length) {
            await tx.subsection.deleteMany({ where: { sectionId: { in: sectionIds } } });
            await tx.employeeSection.deleteMany({ where: { id: { in: sectionIds } } });
          }
          await tx.department.delete({ where: { id } });
        });
        deleted.push({ id, name: dept.name });
      }
    } catch (error) {
      skipped.push({
        id,
        reason: error instanceof HttpError ? error.message : "Referenced by other records and cannot be deleted",
      });
    }
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: `ORG_${entity.toUpperCase()}_BULK_DELETED`,
    entity,
    entityId: "bulk",
    referenceId,
    result: skipped.length === 0 ? "SUCCESS" : deleted.length > 0 ? "PARTIAL" : "FAILED",
    details: `Bulk deleted ${deleted.length} ${entity}; ${skipped.length} skipped`,
    ip,
  });

  const parts: string[] = [];
  if (deleted.length) parts.push(`${deleted.length} ${entity} deleted`);
  if (skipped.length) parts.push(`${skipped.length} skipped (in use)`);

  return json(
    {
      ok: deleted.length > 0,
      referenceId,
      deletedCount: deleted.length,
      skippedCount: skipped.length,
      deleted,
      skipped,
      message: parts.join(", ") || `No ${entity} were deleted`,
    },
    { status: deleted.length > 0 ? 200 : 409 },
  );
});
