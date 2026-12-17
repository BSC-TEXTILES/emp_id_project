import { NextRequest } from "next/server";
import { db } from "../../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../../lib/http";
import { writeAudit } from "../../../lib/audit";
import { broadcast } from "../../../lib/realtime";
import { SUPER_ADMIN, assertCanDelegate, assertCanManageUser, cleanGrants, getEffectiveAccess } from "../../../lib/access";
import { ALL_GRANTS, resolveGrants, type Grant } from "../../../lib/modules";

/** Effective access with where each grant came from, plus change history. */
export async function loadUserAccess(userId: number) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
      role: { select: { id: true, code: true, name: true } },
      team: { select: { id: true, name: true, isActive: true } },
      department: { select: { id: true, name: true } },
      location: { select: { id: true, name: true, code: true } },
      reportingManager: { select: { id: true, name: true } },
      sessions: { orderBy: { lastSeenAt: "desc" }, take: 1, select: { lastSeenAt: true } },
    },
  });
  if (!user) throw new HttpError(404, "User not found");
  const access = (await getEffectiveAccess(userId))!;
  const baseline = resolveGrants({ ...access.input, userGrants: [], userDenies: [] });
  const history = await db.auditLog.findMany({
    where: { entity: "user", entityId: String(userId) },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, action: true, actorName: true, details: true, createdAt: true },
  });
  const lastActivity = await db.auditLog.findFirst({
    where: { actorId: userId },
    orderBy: { createdAt: "desc" },
    select: { action: true, createdAt: true },
  });
  return {
    user: { ...user, lastSeenAt: user.sessions[0]?.lastSeenAt ?? null, sessions: undefined },
    effective: access.grants,
    permissionKeys: access.permissions,
    sources: access.sources,
    baseline,
    overrides: { grants: access.input.userGrants, denies: access.input.userDenies },
    history,
    lastActivity,
  };
}

export const GET = handler(async (_req: NextRequest, ctx) => {
  await requireApiUser("users.manage");
  const { id } = await ctx.params;
  return json(await loadUserAccess(Number(id)));
});

/**
 * Saves a user's individual access. The client sends the full list of module
 * actions the user should end up with ({ grants }) or { reset: true }; the
 * server stores only the differences from the role + team baseline.
 */
export const PUT = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("users.manage");
  const { id } = await ctx.params;
  const userId = Number(id);
  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, locationId: true, role: { select: { code: true } } },
  });
  if (!target) throw new HttpError(404, "User not found");
  if (target.id === actor.id && actor.roleCode !== SUPER_ADMIN) {
    throw new HttpError(403, "You cannot change your own permissions");
  }
  await assertCanManageUser(actor, target.role.code, target.locationId);
  if (target.role.code === SUPER_ADMIN) throw new HttpError(400, "Super Admin always has full access; individual overrides do not apply");

  const body = await parseJson(req);
  const access = (await getEffectiveAccess(userId))!;
  const baseline = resolveGrants({ ...access.input, userGrants: [], userDenies: [] });
  const before = new Set(access.grants);

  let grants: Grant[] = [];
  let denies: Grant[] = [];
  if (body.fullAccess === true) {
    const desired = new Set(ALL_GRANTS);
    grants = [...desired].filter((g) => !baseline.includes(g));
    denies = [];
  } else if (body.reset !== true) {
    const desired = new Set(cleanGrants(body.grants));
    grants = [...desired].filter((g) => !baseline.includes(g));
    denies = baseline.filter((g) => !desired.has(g));
  }
  // You may only hand out access you hold yourself.
  if (actor.roleCode !== SUPER_ADMIN) assertCanDelegate(actor.grants, grants);

  await db.$transaction(async (tx) => {
    await tx.userModuleAccess.deleteMany({ where: { userId } });
    await tx.userModuleAccess.createMany({
      data: [
        ...grants.map((grant) => ({ userId, grant, effect: "GRANT" as const })),
        ...denies.map((grant) => ({ userId, grant, effect: "DENY" as const })),
      ],
    });
  });

  const after = new Set((await getEffectiveAccess(userId))!.grants);
  const added = [...after].filter((g) => !before.has(g));
  const removed = [...before].filter((g) => !after.has(g));
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: body.reset === true ? "PERMISSIONS_RESET" : body.fullAccess === true ? "FULL_ACCESS_GRANTED" : "PERMISSIONS_CHANGED",
    entity: "user",
    entityId: userId,
    details: `${target.email} · added: ${added.join(", ") || "none"} · removed: ${removed.join(", ") || "none"}`,
    ip: clientIp(req),
  });

  broadcast("METRICS_UPDATED", { entity: "user_access", id: userId });

  return json(await loadUserAccess(userId));
});
