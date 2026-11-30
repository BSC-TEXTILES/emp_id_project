import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { prisma } from "./db";
import { randomToken, sha256 } from "./crypto";
import { grantsToPermissionKeys, resolveGrants, type Grant } from "./modules";

export const SESSION_COOKIE = "bsc_session";

const IDLE_MINUTES = Number(process.env.SESSION_IDLE_MINUTES ?? 30);
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // absolute maximum lifetime
const IDLE_MS = 1000 * 60 * IDLE_MINUTES;

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  roleId: number;
  roleCode: string;
  roleName: string;
  locationId: number | null;
  /** True when the user may only see their own location's data. */
  locationScoped: boolean;
  teamId: number | null;
  /** Effective module grants ("module:action"). */
  grants: Grant[];
  /** Server permission keys derived from the grants; checked by every API. */
  permissions: string[];
  sessionId: string;
};

async function clientMeta() {
  const h = await headers();
  return {
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null,
    userAgent: h.get("user-agent")?.slice(0, 250) ?? null,
  };
}

export async function createSession(userId: number): Promise<string> {
  const token = randomToken(32);
  const meta = await clientMeta();
  const now = new Date();
  await prisma.session.create({
    data: {
      tokenHash: sha256(token),
      userId,
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
      lastSeenAt: now,
      ip: meta.ip,
      userAgent: meta.userAgent,
    },
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return token;
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
  }
  store.delete(SESSION_COOKIE);
}

/**
 * Resolves the logged-in user from the session cookie, enforcing absolute and
 * inactivity expiry. Cached per request so pages/layouts don't duplicate work.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: {
      user: {
        include: {
          role: { select: { code: true, name: true, moduleAccess: { select: { grant: true } } } },
          team: { select: { isActive: true, moduleAccess: { select: { grant: true } } } },
          moduleAccess: { select: { grant: true, effect: true } },
        },
      },
    },
  });

  if (!session) return null;
  const now = Date.now();
  const expired =
    session.expiresAt.getTime() <= now || now - session.lastSeenAt.getTime() > IDLE_MS;
  if (expired || session.user.status !== "ACTIVE") {
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }

  // Sliding refresh, throttled to one write per minute.
  if (now - session.lastSeenAt.getTime() > 60_000) {
    await prisma.session.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date(now) },
    });
  }

  // Resolved on every request, so permission changes apply immediately to
  // existing sessions.
  const u = session.user;
  const isSuperAdmin = u.role.code === "SUPER_ADMIN";
  const grants = resolveGrants({
    isSuperAdmin,
    role: u.role.moduleAccess.map((r) => r.grant),
    teams: u.team?.isActive ? u.team.moduleAccess.map((t) => t.grant) : [],
    userGrants: u.moduleAccess.filter((m) => m.effect === "GRANT").map((m) => m.grant),
    userDenies: u.moduleAccess.filter((m) => m.effect === "DENY").map((m) => m.grant),
  });

  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    roleId: session.user.roleId,
    roleCode: session.user.role.code,
    roleName: session.user.role.name,
    locationId: session.user.locationId,
    locationScoped: !isSuperAdmin && session.user.locationId != null,
    teamId: session.user.teamId,
    grants,
    permissions: grantsToPermissionKeys(grants),
    sessionId: session.id,
  };
});

export function can(user: SessionUser | null, permission: string): boolean {
  return !!user && (user.roleCode === "SUPER_ADMIN" || user.permissions.includes(permission));
}

/** True when the user holds a module action, e.g. hasGrant(user, "reports:export"). */
export function hasGrant(user: SessionUser | null, grant: Grant): boolean {
  return !!user && (user.roleCode === "SUPER_ADMIN" || user.grants.includes(grant));
}

export async function requirePageUser(permission?: string): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (permission && !can(user, permission)) redirect("/dashboard?denied=1");
  return user;
}
