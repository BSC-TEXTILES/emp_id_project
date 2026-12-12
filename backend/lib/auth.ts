import { cookies, headers } from "next/headers";
import { setAuditActor } from "./audit-trail/context";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db, ensureDbSynced } from "./db";
import { randomToken, sha256 } from "./crypto";
import { resolveClientIp } from "./security/client-ip";
import { grantsToPermissionKeys, resolveGrants, type Grant } from "./modules";
import { resolveDataScope, type DataScope } from "./data-scope";
import { landingPathFor } from "./landing";

import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  ACCESS_TOKEN_TTL_SEC,
  REFRESH_TOKEN_TTL_SEC,
  createAccessToken,
  registerRefreshToken,
  revokeSessionTokens,
} from "./jwt";

export const SESSION_COOKIE = "bsc_session";

const IDLE_MINUTES = Number(process.env.SESSION_IDLE_MINUTES ?? 30);
const SESSION_TTL_MS = REFRESH_TOKEN_TTL_SEC * 1000; // 1 hour absolute lifetime, same as the refresh token
const IDLE_MS = 1000 * 60 * IDLE_MINUTES;

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  roleId: number;
  roleCode: string;
  roleName: string;
  locationId: number | null;
  /** True when the user is limited to one or more locations. */
  locationScoped: boolean;
  /** Locations the user is limited to (empty = all). Includes users.locationId. */
  scopeLocationIds: number[];
  /** Record-level scope: ALL | DEPARTMENTS | SELECTED | OWN. */
  dataScope: DataScope;
  scopeDepartmentIds: number[];
  scopeEmployeeIds: number[];
  /** Employee record linked to this login (for "own records only"). */
  employeeId: number | null;
  /** True when any location or record restriction applies. */
  restricted: boolean;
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
    ip: ((ipValue) => (ipValue === "unknown" ? null : ipValue))(resolveClientIp({ headers: h })),
    userAgent: h.get("user-agent")?.slice(0, 250) ?? null,
  };
}

export async function createSession(userId: number): Promise<string> {
  const token = randomToken(32);
  const meta = await clientMeta();
  const now = new Date();
  const createdSession = await db.session.create({
    data: {
      tokenHash: sha256(token),
      userId,
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
      lastSeenAt: now,
      ip: meta.ip,
      userAgent: meta.userAgent,
    },
    include: {
      user: { select: { email: true, role: { select: { code: true } } } },
    },
  });

  const familyId = randomToken(16);
  const rawRefreshToken = randomToken(48);

  await registerRefreshToken({
    rawToken: rawRefreshToken,
    familyId,
    userId,
    sessionId: createdSession.id,
  });

  const accessToken = createAccessToken({
    userId,
    email: createdSession.user.email,
    role: createdSession.user.role.code,
    sessionId: createdSession.id,
    familyId,
  });

  const store = await cookies();
  const isProd = process.env.NODE_ENV === "production";

  // Session cookie
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });

  // 15-Minute Short-Lived Access Token Cookie
  store.set(ACCESS_TOKEN_COOKIE, accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: ACCESS_TOKEN_TTL_SEC,
  });

  // Rotated Refresh Token Cookie (Strictly HttpOnly, Secure)
  store.set(REFRESH_TOKEN_COOKIE, rawRefreshToken, {
    httpOnly: true,
    sameSite: "strict",
    secure: isProd,
    path: "/",
    maxAge: REFRESH_TOKEN_TTL_SEC,
  });

  return token;
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    const existing = await db.session.findUnique({
      where: { tokenHash: sha256(token) },
      select: { id: true },
    });
    if (existing) {
      await revokeSessionTokens(existing.id);
      await db.session.deleteMany({ where: { id: existing.id } });
    }
  }
  store.delete(SESSION_COOKIE);
  store.delete(ACCESS_TOKEN_COOKIE);
  store.delete(REFRESH_TOKEN_COOKIE);
}

/**
 * Resolves the logged-in user from the session cookie, enforcing absolute and
 * inactivity expiry. Cached per request so pages/layouts don't duplicate work.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  try {
    await ensureDbSynced().catch(() => undefined);
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    if (!token) return null;

    const session = await db.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: {
        user: {
          include: {
            role: { select: { code: true, name: true, moduleAccess: { select: { grant: true } } } },
            team: { select: { isActive: true, moduleAccess: { select: { grant: true } } } },
            moduleAccess: { select: { grant: true, effect: true } },
            dataScopes: { select: { kind: true, refId: true } },
          },
        },
      },
    });

    if (!session) return null;
    const now = Date.now();
    const expired =
      session.expiresAt.getTime() <= now || now - session.lastSeenAt.getTime() > IDLE_MS;
    if (expired || session.user.status !== "ACTIVE") {
      await db.session.deleteMany({ where: { id: session.id } }).catch(() => undefined);
      if (expired) {
        void import("./audit-trail/ledger").then(({ recordAuditEvent }) =>
          recordAuditEvent({
            eventType: "SESSION_EXPIRED",
            actor: { id: session.user.id, name: session.user.name, roleCode: session.user.role.code, sessionId: session.id },
            description: `Session expired (${session.expiresAt.getTime() <= now ? "absolute lifetime reached" : `idle for more than ${IDLE_MINUTES} minutes`})`,
            entity: "session",
            entityId: session.id,
          }),
        );
      }
      return null;
    }

    // Sliding refresh, throttled to one write per minute.
    if (now - session.lastSeenAt.getTime() > 60_000) {
      await db.session
        .update({
          where: { id: session.id },
          data: { lastSeenAt: new Date(now) },
        })
        .catch(() => undefined);
    }

    // Resolved on every request, so permission changes apply immediately to
    // existing sessions.
    const u = session.user;
    const isSuperAdmin = u.role.code === "SUPER_ADMIN";
    const grants = resolveGrants({
      isSuperAdmin,
      role: u.role.moduleAccess.map((r: any) => r.grant),
      teams: u.team?.isActive ? u.team.moduleAccess.map((t: any) => t.grant) : [],
      userGrants: u.moduleAccess.filter((m: any) => m.effect === "GRANT").map((m: any) => m.grant),
      userDenies: u.moduleAccess.filter((m: any) => m.effect === "DENY").map((m: any) => m.grant),
    });

    const scope = resolveDataScope({
      isSuperAdmin,
      locationId: u.locationId,
      dataScope: u.dataScope,
      rows: u.dataScopes,
    });

    setAuditActor({
      id: session.user.id,
      name: session.user.name,
      roleCode: session.user.role.code,
      sessionId: session.id,
    });

    return {
      ...scope,
      employeeId: u.employeeId,
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      roleId: session.user.roleId,
      roleCode: session.user.role.code,
      roleName: session.user.role.name,
      locationId: session.user.locationId,
      teamId: session.user.teamId,
      grants,
      permissions: grantsToPermissionKeys(grants),
      sessionId: session.id,
    };
  } catch {
    return null;
  }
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
  // Send a denied user to a page they can open (never back to a page that denies them).
  if (permission && !can(user, permission)) redirect(`${landingPathFor(user)}?denied=1`);
  return user;
}
