import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { requireDeleteUser, withDeleteLock } from "../../lib/deletion";
import { masterItemSchema } from "../../lib/validation";
import { writeAudit } from "../../lib/audit";

const TYPES = [
  "departments",
  "sections",
  "designations",
  "locations",
  "employment-types",
  "reporting-managers",
  "document-categories",
  "employee-statuses",
  "registration-statuses",
] as const;

type MasterType = (typeof TYPES)[number];

function assertType(type: string): MasterType {
  if (!TYPES.includes(type as MasterType)) throw new HttpError(404, "Unknown master type");
  return type as MasterType;
}

export const GET = handler(async (req: NextRequest, ctx) => {
  await requireApiUser("masters.manage");
  const { type } = await ctx.params;
  const masterType = assertType(type);

  switch (masterType) {
    case "departments":
      return json(await prisma.department.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true, sections: true } } } }));
    case "sections":
      return json(await prisma.employeeSection.findMany({ orderBy: { name: "asc" }, include: { department: true, _count: { select: { employees: true } } } }));
    case "designations":
      return json(await prisma.designation.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }));
    case "locations":
      return json(await prisma.location.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }));
    case "employment-types":
      return json(await prisma.employmentType.findMany({ orderBy: { name: "asc" } }));
    case "reporting-managers":
      return json(await prisma.reportingManager.findMany({ orderBy: { name: "asc" } }));
    case "document-categories":
      return json(await prisma.documentCategory.findMany({ orderBy: { sortOrder: "asc" } }));
    case "employee-statuses":
      return json(await prisma.employeeStatus.findMany({ orderBy: { sortOrder: "asc" } }));
    case "registration-statuses":
      return json(await prisma.registrationStatus.findMany({ orderBy: { sortOrder: "asc" } }));
  }
});

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("masters.manage");
  const { type } = await ctx.params;
  const masterType = assertType(type);
  const body = await parseJson(req);
  const data = masterItemSchema.parse(body);

  let created: unknown;
  switch (masterType) {
    case "departments":
      created = await prisma.department.create({ data: { name: data.name, isActive: data.isActive } });
      break;
    case "sections":
      if (!data.departmentId) throw new HttpError(422, "Select the parent department", { departmentId: "Select the parent department" });
      created = await prisma.employeeSection.create({
        data: { name: data.name, departmentId: data.departmentId, isActive: data.isActive },
      });
      break;
    case "designations":
      created = await prisma.designation.create({ data: { name: data.name, isActive: data.isActive } });
      break;
    case "locations":
      if (!data.code || !/^[A-Z0-9/]{2,10}$/.test(data.code.toUpperCase())) {
        throw new HttpError(422, "Location code must be 2-10 letters/numbers", { code: "Enter a valid location code" });
      }
      created = await prisma.location.create({
        data: { name: data.name, code: data.code.toUpperCase(), address: data.address, isActive: data.isActive },
      });
      break;
    case "employment-types":
      created = await prisma.employmentType.create({ data: { name: data.name, isActive: data.isActive } });
      break;
    case "reporting-managers":
      created = await prisma.reportingManager.create({ data: { name: data.name, mobile: data.mobile, isActive: data.isActive } });
      break;
    case "document-categories":
      created = await prisma.documentCategory.create({ data: { name: data.name, sortOrder: data.sortOrder, isActive: data.isActive } });
      break;
    case "employee-statuses":
      if (!data.code) throw new HttpError(422, "Status code is required", { code: "Status code is required" });
      created = await prisma.employeeStatus.create({
        data: { code: data.code.toUpperCase().replace(/\s+/g, "_"), name: data.name, sortOrder: data.sortOrder, isActive: data.isActive },
      });
      break;
    case "registration-statuses":
      if (!data.code) throw new HttpError(422, "Status code is required", { code: "Status code is required" });
      created = await prisma.registrationStatus.create({
        data: { code: data.code.toUpperCase().replace(/\s+/g, "_"), name: data.name, sortOrder: data.sortOrder, isActive: data.isActive },
      });
      break;
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "MASTER_CREATED",
    entity: masterType,
    details: data.name,
  });

  return json(created, { status: 201 });
});

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("masters.manage");
  const { type } = await ctx.params;
  const masterType = assertType(type);
  const body = await parseJson(req);
  const id = body.id;
  if (id === undefined || id === null) throw new HttpError(422, "Missing record id");
  const data = masterItemSchema.parse(body);

  switch (masterType) {
    case "departments":
      await prisma.department.update({ where: { id: Number(id) }, data: { name: data.name, isActive: data.isActive } });
      break;
    case "sections":
      await prisma.employeeSection.update({
        where: { id: Number(id) },
        data: { name: data.name, departmentId: data.departmentId ?? null, isActive: data.isActive },
      });
      break;
    case "designations":
      await prisma.designation.update({ where: { id: Number(id) }, data: { name: data.name, isActive: data.isActive } });
      break;
    case "locations":
      await prisma.location.update({
        where: { id: Number(id) },
        data: {
          name: data.name,
          code: (data.code ?? "").toUpperCase() || undefined,
          address: data.address,
          isActive: data.isActive,
        },
      });
      break;
    case "employment-types":
      await prisma.employmentType.update({ where: { id: Number(id) }, data: { name: data.name, isActive: data.isActive } });
      break;
    case "reporting-managers":
      await prisma.reportingManager.update({ where: { id: Number(id) }, data: { name: data.name, mobile: data.mobile, isActive: data.isActive } });
      break;
    case "document-categories":
      await prisma.documentCategory.update({ where: { id: Number(id) }, data: { name: data.name, sortOrder: data.sortOrder, isActive: data.isActive } });
      break;
    case "employee-statuses":
      await prisma.employeeStatus.update({ where: { code: String(id) }, data: { name: data.name, sortOrder: data.sortOrder, isActive: data.isActive } });
      break;
    case "registration-statuses":
      await prisma.registrationStatus.update({ where: { code: String(id) }, data: { name: data.name, sortOrder: data.sortOrder, isActive: data.isActive } });
      break;
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "MASTER_UPDATED",
    entity: masterType,
    entityId: String(id),
    details: data.name,
  });
  return json({ ok: true });
});

/** Records that still point at a master item; deleting it would silently clear them (SetNull). */
async function masterUsage(type: string, id: string): Promise<number> {
  const n = Number(id);
  const byId = Number.isInteger(n) && n > 0;
  switch (type) {
    case "departments":
      return byId ? (await prisma.employee.count({ where: { departmentId: n } })) + (await prisma.employeeRegistration.count({ where: { departmentId: n } })) : 0;
    case "sections":
      return byId ? (await prisma.employee.count({ where: { sectionId: n } })) + (await prisma.employeeRegistration.count({ where: { sectionId: n } })) : 0;
    case "designations":
      return byId ? (await prisma.employee.count({ where: { designationId: n } })) + (await prisma.employeeRegistration.count({ where: { designationId: n } })) : 0;
    case "locations":
      return byId ? (await prisma.employee.count({ where: { locationId: n } })) + (await prisma.employeeRegistration.count({ where: { locationId: n } })) + (await prisma.user.count({ where: { locationId: n } })) : 0;
    case "employment-types":
      return byId ? (await prisma.employee.count({ where: { employmentTypeId: n } })) + (await prisma.employeeRegistration.count({ where: { employmentTypeId: n } })) : 0;
    case "reporting-managers":
      return byId ? (await prisma.employee.count({ where: { reportingManagerId: n } })) + (await prisma.employeeRegistration.count({ where: { reportingManagerId: n } })) : 0;
    default:
      return 0;
  }
}

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const { type } = await ctx.params;
  const masterType = assertType(type);
  const id = req.nextUrl.searchParams.get("id");
  if (!id || id.length > 60) throw new HttpError(422, "Missing record id");
  const user = await requireDeleteUser(req, "masters.delete", { entity: masterType, entityId: id });

  const used = await masterUsage(masterType, id);
  if (used) throw new HttpError(409, `This item is used by ${used} record(s) and cannot be deleted. Reassign them or deactivate it instead.`);

  await withDeleteLock(`master:${masterType}:${id}`, async () => {
  try {
    switch (masterType) {
      case "departments":
        await prisma.department.delete({ where: { id: Number(id) } });
        break;
      case "sections":
        await prisma.employeeSection.delete({ where: { id: Number(id) } });
        break;
      case "designations":
        await prisma.designation.delete({ where: { id: Number(id) } });
        break;
      case "locations":
        await prisma.location.delete({ where: { id: Number(id) } });
        break;
      case "employment-types":
        await prisma.employmentType.delete({ where: { id: Number(id) } });
        break;
      case "reporting-managers":
        await prisma.reportingManager.delete({ where: { id: Number(id) } });
        break;
      case "document-categories":
        await prisma.documentCategory.delete({ where: { id: Number(id) } });
        break;
      case "employee-statuses":
        await prisma.employeeStatus.delete({ where: { code: id } });
        break;
      case "registration-statuses":
        await prisma.registrationStatus.delete({ where: { code: id } });
        break;
    }
  } catch {
    throw new HttpError(409, "This item is in use and cannot be deleted. Deactivate it instead.");
  }
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "MASTER_DELETED",
    entity: masterType,
    entityId: id,
    result: "SUCCESS",
    ip: clientIp(req),
  });
  return json({ ok: true });
});
