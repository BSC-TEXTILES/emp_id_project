import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { userUpdateSchema } from "../../lib/validation";
import { writeAudit } from "../../lib/audit";
import {
  SUPER_ADMIN,
  activeSuperAdminCount,
  assertCanAssignRole,
  assertCanAssignTeam,
  assertCanManageUser,
  assertNotLastSuperAdmin,
} from "../../lib/access";
import { optionalId, validateEmployeeLink } from "../users";

async function loadTarget(id: string) {
  const userId = Number(id);
  const target = await db.user.findUnique({ where: { id: userId }, include: { role: { select: { code: true, name: true } } } });
  if (!target) throw new HttpError(404, "User not found");
  return target;
}

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("users.manage");
  const { id } = await ctx.params;
  const target = await loadTarget(id);
  await assertCanManageUser(actor, target.role.code, target.locationId);

  const body = await parseJson(req);
  const data = userUpdateSchema.parse(body);
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);

  if (data.email && data.email !== target.email) {
    const clash = await db.user.findUnique({ where: { email: data.email }, select: { id: true } });
    if (clash) throw new HttpError(409, "Another user already uses this email address");
  }

  const roleChanging = data.roleId !== undefined && data.roleId !== target.roleId;
  const deactivating = data.status !== undefined && data.status !== "ACTIVE" && target.status === "ACTIVE";
  if (target.id === actor.id && (roleChanging || deactivating)) {
    throw new HttpError(400, "You cannot change your own role or deactivate your own account");
  }
  if (roleChanging) await assertCanAssignRole(actor, data.roleId!);
  if (actor.locationScoped && data.locationId !== undefined) {
    if (!data.locationId || !actor.scopeLocationIds.includes(data.locationId)) {
      throw new HttpError(403, "You can only assign users to your own locations");
    }
  }
  if ((roleChanging || deactivating) && target.role.code === SUPER_ADMIN) await assertNotLastSuperAdmin(target.id);

  const teamId = has("teamId") ? optionalId(body.teamId) : undefined;
  if (teamId && teamId !== target.teamId) await assertCanAssignTeam(actor, teamId);
  const reportingManagerId = has("reportingManagerId") ? optionalId(body.reportingManagerId) : undefined;
  if (reportingManagerId === target.id) throw new HttpError(422, "A user cannot report to themselves");
  const employeeId = has("employeeId") ? optionalId(body.employeeId) : undefined;
  if (employeeId && employeeId !== target.employeeId) await validateEmployeeLink(actor, employeeId, target.id);

  await db.user.update({
    where: { id: target.id },
    data: {
      name: data.name,
      email: data.email,
      phone: data.phone,
      roleId: data.roleId,
      locationId: has("locationId") ? (data.locationId ?? null) : undefined,
      status: data.status,
      teamId,
      departmentId: has("departmentId") ? optionalId(body.departmentId) : undefined,
      reportingManagerId,
      employeeId,
    },
  });

  if (deactivating) await db.session.deleteMany({ where: { userId: target.id } });

  const changes: string[] = [];
  if (roleChanging) changes.push(`role ${target.role.name} → #${data.roleId}`);
  if (teamId !== undefined && teamId !== target.teamId) changes.push(`team #${target.teamId ?? "none"} → #${teamId ?? "none"}`);
  if (has("locationId") && (data.locationId ?? null) !== target.locationId) changes.push(`location #${target.locationId ?? "all"} → #${data.locationId ?? "all"}`);
  if (data.status && data.status !== target.status) changes.push(`status ${target.status} → ${data.status}`);

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: roleChanging || (teamId !== undefined && teamId !== target.teamId) ? "USER_ACCESS_CHANGED" : "USER_UPDATED",
    entity: "user",
    entityId: target.id,
    details: `${data.email ?? target.email}${changes.length ? ` · ${changes.join("; ")}` : ""}`,
    ip: clientIp(req),
  });

  return json({ ok: true });
});

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("users.manage");
  const { id } = await ctx.params;
  const target = await loadTarget(id);
  if (target.id === actor.id) throw new HttpError(400, "You cannot deactivate your own account");
  await assertCanManageUser(actor, target.role.code, target.locationId);
  await assertNotLastSuperAdmin(target.id);

  // Deactivate rather than delete so audit history keeps its author.
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { status: "INACTIVE" } });
    await tx.session.deleteMany({ where: { userId: target.id } });
  });

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "USER_DEACTIVATED",
    entity: "user",
    entityId: target.id,
    details: target.email,
    ip: clientIp(req),
  });

  return json({ ok: true, remainingSuperAdmins: await activeSuperAdminCount() });
});

/** Reactivates a deactivated or suspended account. */
export const POST = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("users.manage");
  const { id } = await ctx.params;
  const target = await loadTarget(id);
  await assertCanManageUser(actor, target.role.code, target.locationId);
  await db.user.update({ where: { id: target.id }, data: { status: "ACTIVE", failedLoginCount: 0, lockedUntil: null } });
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "USER_ACTIVATED",
    entity: "user",
    entityId: target.id,
    details: target.email,
    ip: clientIp(req),
  });
  return json({ ok: true });
});
