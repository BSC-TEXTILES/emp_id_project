import { db } from "./db";
import { HttpError } from "./http";
import {
  ALL_GRANTS,
  grantSources,
  grantsToPermissionKeys,
  isValidGrant,
  resolveGrants,
  type EffectiveInput,
  type Grant,
} from "./modules";

export const SUPER_ADMIN = "SUPER_ADMIN";

/** Loads the inputs that decide a user's access. */
export async function loadAccessInput(userId: number): Promise<EffectiveInput | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      role: { select: { code: true, moduleAccess: { select: { grant: true } } } },
      team: { select: { isActive: true, moduleAccess: { select: { grant: true } } } },
      moduleAccess: { select: { grant: true, effect: true } },
    },
  });
  if (!user) return null;
  return {
    isSuperAdmin: user.role.code === SUPER_ADMIN,
    role: user.role.moduleAccess.map((r: any) => r.grant),
    teams: user.team?.isActive ? user.team.moduleAccess.map((t: any) => t.grant) : [],
    userGrants: user.moduleAccess.filter((u: any) => u.effect === "GRANT").map((u: any) => u.grant),
    userDenies: user.moduleAccess.filter((u: any) => u.effect === "DENY").map((u: any) => u.grant),
  };
}

export type EffectiveAccess = {
  grants: Grant[];
  permissions: string[];
  sources: ReturnType<typeof grantSources>;
  input: EffectiveInput;
};

export async function getEffectiveAccess(userId: number): Promise<EffectiveAccess | null> {
  const input = await loadAccessInput(userId);
  if (!input) return null;
  const grants = resolveGrants(input);
  return { grants, permissions: grantsToPermissionKeys(grants), sources: grantSources(input), input };
}

/** Rejects unknown "module:action" values sent by a client. */
export function cleanGrants(values: unknown): Grant[] {
  if (!Array.isArray(values)) throw new HttpError(422, "Permissions must be a list");
  const out = new Set<Grant>();
  for (const v of values) {
    if (typeof v !== "string" || !isValidGrant(v)) throw new HttpError(422, `Unknown permission: ${String(v)}`);
    out.add(v);
  }
  return [...out];
}

/**
 * Privilege-escalation guard: an administrator may only hand out module
 * actions they hold themselves. Super Admin holds everything.
 */
export function assertCanDelegate(actorGrants: Grant[], requested: Grant[]) {
  const held = new Set(actorGrants);
  const missing = requested.filter((g) => !held.has(g));
  if (missing.length) {
    throw new HttpError(403, `You cannot grant access you do not have yourself (${missing.slice(0, 3).join(", ")})`);
  }
}

export async function actorGrants(actorId: number): Promise<Grant[]> {
  return (await getEffectiveAccess(actorId))?.grants ?? [];
}

export async function activeSuperAdminCount(excludeUserId?: number): Promise<number> {
  return db.user.count({
    where: { status: "ACTIVE", role: { code: SUPER_ADMIN }, ...(excludeUserId ? { id: { not: excludeUserId } } : {}) },
  });
}

/** Ensures an action never leaves the system without an active Super Admin. */
export async function assertNotLastSuperAdmin(userId: number) {
  const target = await db.user.findUnique({ where: { id: userId }, select: { status: true, role: { select: { code: true } } } });
  if (target?.role.code === SUPER_ADMIN && target.status === "ACTIVE" && (await activeSuperAdminCount(userId)) === 0) {
    throw new HttpError(400, "This is the last active Super Admin and cannot be removed, deactivated or changed");
  }
}

export { ALL_GRANTS };

type Actor = { id: number; roleCode: string; grants: Grant[]; locationScoped?: boolean; scopeLocationIds?: number[] };

/**
 * Guards every change to another user account:
 * - only a Super Admin may change, reset or deactivate a Super Admin account;
 * - a location-scoped administrator may only manage users in their own locations;
 * - nobody may manage a user whose role carries access they do not hold
 *   themselves (no role-tier escalation, e.g. resetting a higher admin's password).
 */
export async function assertCanManageUser(actor: Actor, targetRoleCode: string, targetLocationId?: number | null) {
  if (targetRoleCode === SUPER_ADMIN && actor.roleCode !== SUPER_ADMIN) {
    throw new HttpError(403, "Only a Super Admin can change a Super Admin account");
  }
  if (actor.locationScoped && targetLocationId !== undefined) {
    if (!targetLocationId || !(actor.scopeLocationIds ?? []).includes(targetLocationId)) {
      throw new HttpError(403, "Forbidden: user is outside your assigned location scope");
    }
  }
  if (actor.roleCode === SUPER_ADMIN) return;
  const role = await db.role.findUnique({
    where: { code: targetRoleCode },
    select: { moduleAccess: { select: { grant: true } } },
  });
  const held = new Set(actor.grants);
  const roleGrants: Grant[] = (role?.moduleAccess ?? []).map((m: any) => m.grant as Grant);
  const missing = roleGrants.filter((g) => !held.has(g));
  if (missing.length) {
    throw new HttpError(403, "You cannot manage a user whose role has more access than your own");
  }
}

/** A role may only be assigned by someone who already holds all of its access. */
export async function assertCanAssignRole(actor: Actor, roleId: number) {
  const role = await db.role.findUnique({ where: { id: roleId }, select: { code: true, moduleAccess: { select: { grant: true } } } });
  if (!role) throw new HttpError(422, "Select a valid role");
  if (actor.roleCode === SUPER_ADMIN) return role;
  if (role.code === SUPER_ADMIN) throw new HttpError(403, "Only a Super Admin can assign the Super Admin role");
  assertCanDelegate(actor.grants, role.moduleAccess.map((m: any) => m.grant));
  return role;
}

/** Same rule for teams: you cannot place someone in a team that has access you lack. */
export async function assertCanAssignTeam(actor: Actor, teamId: number) {
  const team = await db.team.findUnique({ where: { id: teamId }, select: { moduleAccess: { select: { grant: true } } } });
  if (!team) throw new HttpError(422, "Select a valid team");
  if (actor.roleCode !== SUPER_ADMIN) assertCanDelegate(actor.grants, team.moduleAccess.map((m: any) => m.grant));
}
