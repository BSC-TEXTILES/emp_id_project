import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { requireDeleteUser, withDeleteLock } from "../../lib/deletion";
import { masterItemSchema } from "../../lib/validation";
import { writeAudit } from "../../lib/audit";
import { afterStoreStatusChange } from "../../lib/attendance/service";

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
      return json(await db.department.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true, sections: true } } } }));
    case "sections":
      return json(await db.employeeSection.findMany({ orderBy: { name: "asc" }, include: { department: true, _count: { select: { employees: true } } } }));
    case "designations":
      return json(await db.designation.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }));
    case "locations":
      return json(await db.location.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }));
    case "employment-types":
      return json(await db.employmentType.findMany({ orderBy: { name: "asc" } }));
    case "reporting-managers":
      return json(await db.reportingManager.findMany({ orderBy: { name: "asc" } }));
    case "document-categories":
      return json(await db.documentCategory.findMany({ orderBy: { sortOrder: "asc" } }));
    case "employee-statuses":
      return json(await db.employeeStatus.findMany({ orderBy: { sortOrder: "asc" } }));
    case "registration-statuses":
      return json(await db.registrationStatus.findMany({ orderBy: { sortOrder: "asc" } }));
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
      created = await db.department.create({ data: { name: data.name, isActive: data.isActive } });
      break;
    case "sections":
      if (!data.departmentId) throw new HttpError(422, "Select the parent department", { departmentId: "Select the parent department" });
      created = await db.employeeSection.create({
        data: { name: data.name, departmentId: data.departmentId, isActive: data.isActive },
      });
      break;
    case "designations":
      created = await db.designation.create({ data: { name: data.name, isActive: data.isActive } });
      break;
    case "locations":
      if (!data.code || !/^[A-Z0-9/]{2,10}$/.test(data.code.toUpperCase())) {
        throw new HttpError(422, "Location code must be 2-10 letters/numbers", { code: "Enter a valid location code" });
      }
      created = await db.location.create({
        data: { name: data.name, code: data.code.toUpperCase(), address: data.address, isActive: data.isActive },
      });
      break;
    case "employment-types":
      created = await db.employmentType.create({ data: { name: data.name, isActive: data.isActive } });
      break;
    case "reporting-managers":
      created = await db.reportingManager.create({ data: { name: data.name, mobile: data.mobile, isActive: data.isActive } });
      break;
    case "document-categories":
      created = await db.documentCategory.create({ data: { name: data.name, sortOrder: data.sortOrder, isActive: data.isActive } });
      break;
    case "employee-statuses":
      if (!data.code) throw new HttpError(422, "Status code is required", { code: "Status code is required" });
      created = await db.employeeStatus.create({
        data: { code: data.code.toUpperCase().replace(/\s+/g, "_"), name: data.name, sortOrder: data.sortOrder, isActive: data.isActive },
      });
      break;
    case "registration-statuses":
      if (!data.code) throw new HttpError(422, "Status code is required", { code: "Status code is required" });
      created = await db.registrationStatus.create({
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
      await db.department.update({ where: { id: Number(id) }, data: { name: data.name, isActive: data.isActive } });
      break;
    case "sections":
      await db.employeeSection.update({
        where: { id: Number(id) },
        data: { name: data.name, departmentId: data.departmentId ?? null, isActive: data.isActive },
      });
      break;
    case "designations":
      await db.designation.update({ where: { id: Number(id) }, data: { name: data.name, isActive: data.isActive } });
      break;
    case "locations": {
      const existingLoc = await db.location.findUnique({ where: { id: Number(id) }, select: { isActive: true } });
      await db.location.update({
        where: { id: Number(id) },
        data: {
          name: data.name,
          code: (data.code ?? "").toUpperCase() || undefined,
          address: data.address,
          isActive: data.isActive,
        },
      });
      if (existingLoc && existingLoc.isActive !== data.isActive) {
        await afterStoreStatusChange({ user, locationId: Number(id), isActive: data.isActive });
      }
      break;
    }
    case "employment-types":
      await db.employmentType.update({ where: { id: Number(id) }, data: { name: data.name, isActive: data.isActive } });
      break;
    case "reporting-managers":
      await db.reportingManager.update({ where: { id: Number(id) }, data: { name: data.name, mobile: data.mobile, isActive: data.isActive } });
      break;
    case "document-categories":
      await db.documentCategory.update({ where: { id: Number(id) }, data: { name: data.name, sortOrder: data.sortOrder, isActive: data.isActive } });
      break;
    case "employee-statuses":
      await db.employeeStatus.update({ where: { code: String(id) }, data: { name: data.name, sortOrder: data.sortOrder, isActive: data.isActive } });
      break;
    case "registration-statuses":
      await db.registrationStatus.update({ where: { code: String(id) }, data: { name: data.name, sortOrder: data.sortOrder, isActive: data.isActive } });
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
async function masterUsageSummary(type: string, id: string): Promise<string | null> {
  const n = Number(id);
  const byId = Number.isInteger(n) && n > 0;
  if (!byId) return null;

  const parts: string[] = [];
  const add = (count: number, label: string) => {
    if (count > 0) parts.push(`${count} ${label}${count === 1 ? "" : "s"}`);
  };

  switch (type) {
    case "departments":
      add(await db.employee.count({ where: { departmentId: n } }), "employee");
      add(await db.employeeRegistration.count({ where: { departmentId: n } }), "registration");
      break;
    case "sections":
      add(await db.employee.count({ where: { sectionId: n } }), "employee");
      add(await db.employeeRegistration.count({ where: { sectionId: n } }), "registration");
      break;
    case "designations":
      add(await db.employee.count({ where: { designationId: n } }), "employee");
      add(await db.employeeRegistration.count({ where: { designationId: n } }), "registration");
      break;
    case "locations":
      add(await db.employee.count({ where: { locationId: n } }), "employee");
      add(await db.employeeRegistration.count({ where: { locationId: n } }), "registration");
      add(await db.user.count({ where: { locationId: n } }), "user account");
      break;
    case "employment-types":
      add(await db.employee.count({ where: { employmentTypeId: n } }), "employee");
      add(await db.employeeRegistration.count({ where: { employmentTypeId: n } }), "registration");
      break;
    case "reporting-managers":
      add(await db.employee.count({ where: { reportingManagerId: n } }), "employee");
      add(await db.employeeRegistration.count({ where: { reportingManagerId: n } }), "registration");
      break;
  }
  return parts.length ? parts.join(", ") : null;
}

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const { type } = await ctx.params;
  const masterType = assertType(type);
  const id = req.nextUrl.searchParams.get("id");
  if (!id || id.length > 60) throw new HttpError(422, "Missing record id");
  const user = await requireDeleteUser(req, "masters.delete", { entity: masterType, entityId: id });

  const usage = await masterUsageSummary(masterType, id);
  if (usage) {
    throw new HttpError(409, `This item is used by ${usage} and cannot be deleted. Reassign them or deactivate it instead.`);
  }

  await withDeleteLock(`master:${masterType}:${id}`, async () => {
  try {
    switch (masterType) {
      case "departments":
        await db.department.delete({ where: { id: Number(id) } });
        break;
      case "sections":
        await db.employeeSection.delete({ where: { id: Number(id) } });
        break;
      case "designations":
        await db.designation.delete({ where: { id: Number(id) } });
        break;
      case "locations":
        await db.location.delete({ where: { id: Number(id) } });
        break;
      case "employment-types":
        await db.employmentType.delete({ where: { id: Number(id) } });
        break;
      case "reporting-managers":
        await db.reportingManager.delete({ where: { id: Number(id) } });
        break;
      case "document-categories":
        await db.documentCategory.delete({ where: { id: Number(id) } });
        break;
      case "employee-statuses":
        await db.employeeStatus.delete({ where: { code: id } });
        break;
      case "registration-statuses":
        await db.registrationStatus.delete({ where: { code: id } });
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
