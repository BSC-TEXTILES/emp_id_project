import { NextRequest } from "next/server";
import { DbTypes as Prisma } from "../../database/types";
import { z } from "zod";
import { prisma } from "../../lib/db";
import { handler, json, parseJson, requireApiUser, HttpError, clientIp } from "../../lib/http";
import { requireDeleteUser } from "../../lib/deletion";
import { writeAudit } from "../../lib/audit";

const ENTITIES = ["departments", "sections", "subsections", "floors"] as const;
type Entity = (typeof ENTITIES)[number];

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.string().trim().max(max).optional(),
  );

const optionalInt = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : Number(value)),
  z.number().int().positive().optional(),
);

const baseSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(100, "Name is too long"),
  nameKn: optionalText(140),
  isActive: z.preprocess((v) => v === true || v === "true" || v === "on" || v === undefined, z.boolean()).default(true),
  sortOrder: z.preprocess(
    (v) => (v === "" || v === undefined || v === null ? 0 : Number(v)),
    z.number().int().min(0).max(999),
  ),
});

const departmentSchema = baseSchema.extend({
  code: optionalText(40),
  storeId: optionalInt,
  floorId: optionalInt,
  nameKnRequired: z.unknown().optional(),
});
const sectionSchema = baseSchema.extend({ departmentId: optionalInt });
const subsectionSchema = baseSchema.extend({ sectionId: optionalInt });
const floorSchema = baseSchema.extend({ locationId: optionalInt });

function assertEntity(value: string): Entity {
  if (!ENTITIES.includes(value as Entity)) throw new HttpError(404, "Unknown organisation entity");
  return value as Entity;
}

function prismaMessage(error: unknown): never {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: string }).code;
    if (code === "ER_DUP_ENTRY" || code === "P2002") throw new HttpError(409, "A record with this name already exists at this level.");
    if (code === "ER_ROW_IS_REFERENCED_2" || code === "ER_ROW_IS_REFERENCED" || code === "P2003") throw new HttpError(409, "This record is referenced by other data and cannot be removed.");
    if (code === "P2025") throw new HttpError(404, "Record not found");
  }
  throw error;
}

export const GET = handler(async (req: NextRequest, ctx) => {
  await requireApiUser("masters.manage");
  const { entity } = await ctx.params;
  const type = assertEntity(entity);
  const includeInactive = req.nextUrl.searchParams.get("includeInactive") === "1";
  const where = includeInactive ? {} : { isActive: true };

  switch (type) {
    case "departments":
      return json(
        await prisma.department.findMany({
          where,
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          include: {
            store: { select: { id: true, name: true, code: true } },
            floor: { select: { id: true, name: true } },
            _count: { select: { employees: true, sections: true } },
          },
        }),
      );
    case "sections":
      return json(
        await prisma.employeeSection.findMany({
          where,
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          include: {
            department: { select: { id: true, name: true } },
            _count: { select: { employees: true, subsections: true } },
          },
        }),
      );
    case "subsections":
      return json(
        await prisma.subsection.findMany({
          where,
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          include: {
            section: { select: { id: true, name: true, department: { select: { id: true, name: true } } } },
            _count: { select: { employees: true } },
          },
        }),
      );
    case "floors":
      return json(
        await prisma.floor.findMany({
          where,
          orderBy: [{ locationId: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
          include: {
            location: { select: { id: true, name: true, code: true } },
            _count: { select: { employees: true, departments: true } },
          },
        }),
      );
  }
});

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("masters.manage");
  const { entity } = await ctx.params;
  const type = assertEntity(entity);
  const body = await parseJson(req);

  let created: { id: number; name: string };

  try {
    if (type === "departments") {
      const data = departmentSchema.parse(body);
      if (data.floorId) {
        const floor = await prisma.floor.findUnique({ where: { id: data.floorId } });
        if (!floor) throw new HttpError(422, "Selected floor does not exist", { floorId: "Selected floor does not exist" });
        if (data.storeId && floor.locationId !== data.storeId) {
          throw new HttpError(422, "Selected floor belongs to another store", { floorId: "Selected floor belongs to another store" });
        }
      }
      created = await prisma.department.create({
        data: {
          name: data.name,
          nameKn: data.nameKn,
          code: data.code?.toUpperCase() || null,
          storeId: data.storeId ?? null,
          floorId: data.floorId ?? null,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
    } else if (type === "sections") {
      const data = sectionSchema.parse(body);
      if (!data.departmentId) throw new HttpError(422, "Select the parent department", { departmentId: "Select the parent department" });
      created = await prisma.employeeSection.create({
        data: {
          name: data.name,
          nameKn: data.nameKn,
          departmentId: data.departmentId,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
    } else if (type === "subsections") {
      const data = subsectionSchema.parse(body);
      if (!data.sectionId) throw new HttpError(422, "Select the parent section", { sectionId: "Select the parent section" });
      created = await prisma.subsection.create({
        data: {
          name: data.name,
          nameKn: data.nameKn,
          sectionId: data.sectionId,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
    } else {
      const data = floorSchema.parse(body);
      if (!data.locationId) throw new HttpError(422, "Select the store", { locationId: "Select the store" });
      created = await prisma.floor.create({
        data: {
          name: data.name,
          locationId: data.locationId,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
    }
  } catch (error) {
    prismaMessage(error);
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: `ORG_${type.toUpperCase()}_CREATED`,
    entity: type,
    entityId: created.id,
    details: created.name,
  });

  return json(created, { status: 201 });
});

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("masters.manage");
  const { entity } = await ctx.params;
  const type = assertEntity(entity);
  const body = await parseJson(req);
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(422, "Missing record id");

  let updated: { id: number; name: string };

  try {
    if (type === "departments") {
      const data = departmentSchema.parse(body);
      if (data.floorId) {
        const floor = await prisma.floor.findUnique({ where: { id: data.floorId } });
        if (!floor) throw new HttpError(422, "Selected floor does not exist", { floorId: "Selected floor does not exist" });
        if (data.storeId && floor.locationId !== data.storeId) {
          throw new HttpError(422, "Selected floor belongs to another store", { floorId: "Selected floor belongs to another store" });
        }
      }
      updated = await prisma.department.update({
        where: { id },
        data: {
          name: data.name,
          nameKn: data.nameKn ?? null,
          code: data.code?.toUpperCase() || null,
          storeId: data.storeId ?? null,
          floorId: data.floorId ?? null,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
    } else if (type === "sections") {
      const data = sectionSchema.parse(body);
      updated = await prisma.employeeSection.update({
        where: { id },
        data: {
          name: data.name,
          nameKn: data.nameKn ?? null,
          departmentId: data.departmentId ?? null,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
    } else if (type === "subsections") {
      const data = subsectionSchema.parse(body);
      updated = await prisma.subsection.update({
        where: { id },
        data: {
          name: data.name,
          nameKn: data.nameKn ?? null,
          sectionId: data.sectionId ?? undefined,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
    } else {
      const data = floorSchema.parse(body);
      updated = await prisma.floor.update({
        where: { id },
        data: {
          name: data.name,
          locationId: data.locationId ?? undefined,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
    }
  } catch (error) {
    prismaMessage(error);
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: `ORG_${type.toUpperCase()}_UPDATED`,
    entity: type,
    entityId: id,
    details: updated.name,
  });

  return json(updated);
});

/** Usage of the given sections and all of their subsections. */
async function childUsage(sectionIds: number[]) {
  if (sectionIds.length === 0) return { employees: 0, registrations: 0, assignments: 0 };
  const subsections = await prisma.subsection.findMany({ where: { sectionId: { in: sectionIds } }, select: { id: true } });
  const subIds = subsections.map((s) => s.id);
  const where = {
    OR: [{ sectionId: { in: sectionIds } }, ...(subIds.length ? [{ subsectionId: { in: subIds } }] : [])],
  };
  const [employees, registrations, assignments] = await Promise.all([
    prisma.employee.count({ where }),
    prisma.employeeRegistration.count({ where }),
    prisma.employeeDepartmentAssignment.count({ where }),
  ]);
  return { employees, registrations, assignments };
}

/** Throws a 409 that names exactly what still uses the record. */
function assertUnused(name: string, counts: Record<string, number>) {
  const used = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${n} ${n === 1 ? label.replace(/ies$/, "y").replace(/s$/, "") : label}`);
  if (used.length === 0) return;
  throw new HttpError(
    409,
    `"${name}" cannot be deleted because it is used by ${used.join(", ")}. Move them to another department/section first, or deactivate it instead.`,
    { reason: "in_use" },
  );
}

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const { entity } = await ctx.params;
  const type = assertEntity(entity);
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(422, "Missing record id");
  const user = await requireDeleteUser(req, "masters.delete", { entity: type, entityId: id });

  let name = "";

  try {
    if (type === "departments") {
      const department = await prisma.department.findUnique({
        where: { id },
        select: {
          name: true,
          sections: { select: { id: true } },
          _count: { select: { employees: true, registrations: true, assignments: true, historyFrom: true, historyTo: true } },
        },
      });
      if (!department) throw new HttpError(404, "Department not found");
      name = department.name;
      const sectionIds = department.sections.map((s: any) => s.id);
      const nested = await childUsage(sectionIds);
      const c = department._count;
      assertUnused(name, {
        employees: c.employees + nested.employees,
        registrations: c.registrations + nested.registrations,
        "current assignments": c.assignments + nested.assignments,
        "transfer history entries": c.historyFrom + c.historyTo,
      });
      // Unused sections/subsections are removed together with the department.
      await prisma.$transaction([
        prisma.subsection.deleteMany({ where: { sectionId: { in: sectionIds } } }),
        prisma.employeeSection.deleteMany({ where: { id: { in: sectionIds } } }),
        prisma.department.delete({ where: { id } }),
      ]);
    } else if (type === "sections") {
      const section = await prisma.employeeSection.findUnique({ where: { id }, select: { name: true } });
      if (!section) throw new HttpError(404, "Section not found");
      name = section.name;
      const usage = await childUsage([id]);
      assertUnused(name, {
        employees: usage.employees,
        registrations: usage.registrations,
        "current assignments": usage.assignments,
      });
      // Unused subsections are removed together with the section.
      await prisma.$transaction([
        prisma.subsection.deleteMany({ where: { sectionId: id } }),
        prisma.employeeSection.delete({ where: { id } }),
      ]);
    } else if (type === "subsections") {
      const subsection = await prisma.subsection.findUnique({
        where: { id },
        include: { _count: { select: { employees: true, registrations: true } } },
      });
      if (!subsection) throw new HttpError(404, "Subsection not found");
      name = subsection.name;
      if (subsection._count.employees || subsection._count.registrations) {
        throw new HttpError(409, "This subsection is in use. Deactivate it instead of deleting.", { reason: "in_use" });
      }
      await prisma.subsection.delete({ where: { id } });
    } else {
      const floor = await prisma.floor.findUnique({
        where: { id },
        include: { _count: { select: { employees: true, registrations: true, departments: true } } },
      });
      if (!floor) throw new HttpError(404, "Floor not found");
      name = floor.name;
      if (floor._count.employees || floor._count.registrations || floor._count.departments) {
        throw new HttpError(409, "This floor is in use. Deactivate it instead of deleting.", { reason: "in_use" });
      }
      await prisma.floor.delete({ where: { id } });
    }
  } catch (error) {
    prismaMessage(error);
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: `ORG_${type.toUpperCase()}_DELETED`,
    entity: type,
    entityId: id,
    details: name,
    result: "SUCCESS",
    ip: clientIp(req),
  });

  return json({ ok: true });
});
