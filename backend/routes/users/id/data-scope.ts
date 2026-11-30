import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../../lib/http";
import { writeAudit } from "../../../lib/audit";
import { assertCanManageUser } from "../../../lib/access";
import { employeeWhereFor } from "../../../lib/scope";
import { broadcast } from "../../../lib/realtime";
import { parseId } from "../../../lib/deletion";
import {
  DATA_SCOPES,
  DATA_SCOPE_LABELS,
  DATA_SCOPE_RANK,
  resolveDataScope,
  type DataScope,
} from "../../../lib/data-scope";
import type { SessionUser } from "../../../lib/auth";

const ids = z.array(z.number().int().positive()).max(5000).default([]);
const bodySchema = z.object({
  dataScope: z.enum(DATA_SCOPES),
  locationIds: ids,
  departmentIds: ids,
  employeeIds: ids,
  /** Employee record linked to this login; required for "Own records only". */
  employeeId: z.number().int().positive().nullable().optional(),
});

async function loadScope(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      dataScope: true,
      locationId: true,
      employeeId: true,
      role: { select: { code: true, name: true } },
      employee: { select: { id: true, employeeCode: true, fullName: true } },
      dataScopes: { select: { kind: true, refId: true } },
    },
  });
  if (!user) throw new HttpError(404, "User not found");
  const resolved = resolveDataScope({
    isSuperAdmin: user.role.code === "SUPER_ADMIN",
    locationId: user.locationId,
    dataScope: user.dataScope,
    rows: user.dataScopes,
  });
  const selected = resolved.scopeEmployeeIds.length
    ? await prisma.employee.findMany({
        where: { id: { in: resolved.scopeEmployeeIds } },
        select: { id: true, employeeCode: true, fullName: true },
        orderBy: { employeeCode: "asc" },
      })
    : [];
  return { user, resolved, selected };
}

export const GET = handler(async (_req: NextRequest, ctx) => {
  await requireApiUser("users.manage");
  const { id } = await ctx.params;
  const { user, resolved, selected } = await loadScope(parseId(id, "user"));
  const [locations, departments] = await Promise.all([
    prisma.location.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true, isActive: true } }),
    prisma.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, storeId: true, isActive: true } }),
  ]);
  return json({
    userId: user.id,
    isSuperAdmin: user.role.code === "SUPER_ADMIN",
    role: user.role,
    dataScope: user.dataScope,
    /** Single location set on the user record (still applies). */
    primaryLocationId: user.locationId,
    locationIds: resolved.scopeLocationIds,
    departmentIds: resolved.scopeDepartmentIds,
    employees: selected,
    linkedEmployee: user.employee,
    options: { scopes: DATA_SCOPES.map((value) => ({ value, label: DATA_SCOPE_LABELS[value] })), locations, departments },
  });
});

const subset = (a: number[], b: number[]) => a.every((x) => b.includes(x));

/** An administrator may only hand out data access they hold themselves. */
async function assertCanDelegateScope(
  actor: SessionUser,
  target: { dataScope: DataScope; locations: number[]; departmentIds: number[]; employeeIds: number[]; employeeId: number | null },
) {
  if (actor.roleCode === "SUPER_ADMIN") return;
  if (actor.scopeLocationIds.length) {
    if (!target.locations.length || !subset(target.locations, actor.scopeLocationIds)) {
      throw new HttpError(403, "You can only limit users to locations you have access to");
    }
  }
  if (DATA_SCOPE_RANK[target.dataScope] > DATA_SCOPE_RANK[actor.dataScope]) {
    throw new HttpError(403, "You cannot give wider record access than your own");
  }
  if (target.dataScope === "DEPARTMENTS" && actor.dataScope === "DEPARTMENTS" && !subset(target.departmentIds, actor.scopeDepartmentIds)) {
    throw new HttpError(403, "You can only assign departments you have access to");
  }
  const employees = [...new Set([...target.employeeIds, ...(target.employeeId ? [target.employeeId] : [])])];
  if (employees.length && actor.restricted) {
    const visible = await prisma.employee.count({ where: { AND: [{ id: { in: employees } }, employeeWhereFor(actor)] } });
    if (visible !== employees.length) throw new HttpError(403, "You can only assign employees you have access to");
  }
}

export const PUT = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("users.manage");
  const { id } = await ctx.params;
  const userId = parseId(id, "user");
  if (userId === actor.id) throw new HttpError(403, "You cannot change your own data access");

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, locationId: true, employeeId: true, role: { select: { code: true } } },
  });
  if (!target) throw new HttpError(404, "User not found");
  assertCanManageUser(actor, target.role.code);
  if (target.role.code === "SUPER_ADMIN") throw new HttpError(400, "Super Admin always has access to all records");

  const body = bodySchema.parse(await parseJson(req));
  const employeeId = body.employeeId === undefined ? target.employeeId : body.employeeId;
  const departmentIds = body.dataScope === "DEPARTMENTS" ? [...new Set(body.departmentIds)] : [];
  const employeeIds = body.dataScope === "SELECTED" ? [...new Set(body.employeeIds)] : [];
  const locationIds = [...new Set(body.locationIds)];

  if (body.dataScope === "DEPARTMENTS" && !departmentIds.length) throw new HttpError(422, "Select at least one department");
  if (body.dataScope === "SELECTED" && !employeeIds.length) throw new HttpError(422, "Select at least one employee");
  if (body.dataScope === "OWN" && !employeeId) throw new HttpError(422, "Link this login to an employee record for \"Own records only\"");

  // Every referenced id must exist.
  const [locCount, deptCount, empCount] = await Promise.all([
    prisma.location.count({ where: { id: { in: locationIds } } }),
    prisma.department.count({ where: { id: { in: departmentIds } } }),
    prisma.employee.count({ where: { id: { in: [...employeeIds, ...(employeeId ? [employeeId] : [])] } } }),
  ]);
  if (locCount !== locationIds.length) throw new HttpError(422, "Unknown location selected");
  if (deptCount !== departmentIds.length) throw new HttpError(422, "Unknown department selected");
  if (empCount !== new Set([...employeeIds, ...(employeeId ? [employeeId] : [])]).size) throw new HttpError(422, "Unknown employee selected");

  if (employeeId && employeeId !== target.employeeId) {
    const taken = await prisma.user.findFirst({ where: { employeeId, NOT: { id: userId } }, select: { name: true } });
    if (taken) throw new HttpError(409, `That employee is already linked to the login of ${taken.name}`);
  }

  const effectiveLocations = [...new Set([...(target.locationId != null ? [target.locationId] : []), ...locationIds])];
  await assertCanDelegateScope(actor, { dataScope: body.dataScope, locations: effectiveLocations, departmentIds, employeeIds, employeeId });

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { dataScope: body.dataScope, employeeId } });
    await tx.userDataScope.deleteMany({ where: { userId } });
    const rows = [
      ...locationIds.map((refId) => ({ userId, kind: "LOCATION", refId })),
      ...departmentIds.map((refId) => ({ userId, kind: "DEPARTMENT", refId })),
      ...employeeIds.map((refId) => ({ userId, kind: "EMPLOYEE", refId })),
    ];
    if (rows.length) await tx.userDataScope.createMany({ data: rows });
  });

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.roleCode,
    action: "DATA_SCOPE_CHANGED",
    entity: "user",
    entityId: userId,
    result: "SUCCESS",
    details:
      `${target.name}: ${DATA_SCOPE_LABELS[body.dataScope]}` +
      (effectiveLocations.length ? `; locations ${effectiveLocations.join(",")}` : "; all locations") +
      (departmentIds.length ? `; departments ${departmentIds.join(",")}` : "") +
      (employeeIds.length ? `; ${employeeIds.length} employee(s)` : "") +
      (employeeId ? `; linked employee #${employeeId}` : ""),
    ip: clientIp(req),
  });
  // Open browsers refresh; the server already re-reads the scope on every request.
  broadcast("PERMISSIONS_UPDATED", { userId });

  return json({ ok: true });
});
