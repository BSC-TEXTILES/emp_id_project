import { getEffectiveAccess } from "../../lib/access";
import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { verifyPassword as verify } from "../../lib/security/password";
import { db } from "../../lib/db";
import { loginSchema } from "../../lib/validation";
import { HttpError, clientIp, handler, json } from "../../lib/http";
import { can, createSession, destroySession } from "../../lib/auth";
import { employeeInScope, resolveDataScope } from "../../lib/data-scope";
import { isWellFormedToken } from "../../lib/id-card/tokens";
import { rateLimit, rateLimitKey, rateLimitRefund } from "../../lib/rate-limit";
import { writeAudit } from "../../lib/audit";
import { LOCALE_COOKIE, isLocale } from "../../lib/i18n/config";

export const POST = handler(async (req: NextRequest) => {
  const ip = clientIp(req);
  let body: Record<string, unknown> = {};
  try {
    const text = await req.text();
    if (text) {
      body = JSON.parse(text);
    }
  } catch (e) {
    // Invalid JSON body - validation will catch this
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(422, "Enter a valid mobile number, Employee ID, or email and password");
  }
  const { email, password } = parsed.data;
  const qrToken = typeof body.qrToken === "string" ? body.qrToken.trim() : "";

  const identifier = email.trim().toLowerCase();
  const limitKey = rateLimitKey("login", ip, identifier);
  const idLimitKey = rateLimitKey("login-id", identifier);
  const limit = rateLimit(limitKey, 12, 15 * 60_000);
  const idLimit = rateLimit(idLimitKey, 20, 15 * 60_000);
  if (!limit.ok || !idLimit.ok) {
    const retryAfter = Math.max(limit.retryAfter ?? 0, idLimit.retryAfter ?? 0);
    throw new HttpError(429, `Too many attempts. Try again in ${retryAfter} seconds.`);
  }

  try {
    return await authenticate(req, { email, password, identifier, ip, qrToken });
  } catch (error) {
    // Only wrong credentials (401) and inactive accounts (403) count against the
    // limit; a database outage (503/500) must not lock users out once it is fixed.
    const status = error instanceof HttpError ? error.status : 500;
    if (status !== 401 && status !== 403) {
      rateLimitRefund(limitKey);
      rateLimitRefund(idLimitKey);
    }
    throw error;
  }
});

async function authenticate(
  req: NextRequest,
  { email, password, identifier, ip, qrToken }: { email: string; password: string; identifier: string; ip: string; qrToken?: string },
) {
  const digits = identifier.replace(/\D/g, "");
  const phoneCandidates =
    digits.length >= 10
      ? Array.from(
          new Set([
            identifier,
            digits,
            digits.slice(-10),
            `+91${digits.slice(-10)}`,
            `+91 ${digits.slice(-10)}`,
            `91${digits.slice(-10)}`,
            `0${digits.slice(-10)}`,
          ]),
        )
      : [];

  const user = await db.user.findFirst({
    where: {
      OR: [
        { email: identifier },
        { email: `${identifier}@bsctextiles.com` },
        { employee: { employeeCode: identifier.toUpperCase() } },
        ...(phoneCandidates.length > 0
          ? [
              ...phoneCandidates.map((p) => ({ phone: p })),
              ...phoneCandidates.map((p) => ({ employee: { mobile: p } })),
            ]
          : []),
      ],
    },
    include: { role: { select: { code: true } } },
  });

  const userAgent = req.headers.get("user-agent")?.slice(0, 250) ?? null;

  if (!user) {
    await db.loginActivity.create({
      data: { email: email.toLowerCase(), success: false, ip, userAgent },
    });
    await writeAudit({
      action: "LOGIN_FAILED",
      entity: "user",
      details: `Failed login attempt for identifier: ${identifier}`,
      ip,
      userAgent,
      result: "FAILED",
    });
    throw new HttpError(401, "Invalid mobile number, email, or password");
  }

  // A thrown verifier error means the stored hash is unusable (truncated or a
  // foreign format). Log it so the server log explains the 401 instead of it
  // looking like a wrong password.
  let valid = false;
  let hashUsable = true;
  try {
    valid = await verify(user.passwordHash, password);
  } catch (error) {
    hashUsable = false;
    console.error(
      `[auth/login] password verification failed for user ${user.id}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  // An unreadable hash is a server/database problem, not a wrong password: say so
  // instead of hiding it behind a 401 that makes every attempt look identical.
  if (!hashUsable) {
    throw new HttpError(
      503,
      "Sign-in is unavailable: the stored password for this account cannot be verified. Ask the administrator to reset it; the server log has the details.",
    );
  }
  if (!valid) {
    await db.loginActivity.create({
      data: { userId: user.id, email: user.email, success: false, ip, userAgent },
    });
    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: "LOGIN_FAILED",
      entity: "user",
      entityId: user.id,
      details: "Invalid password supplied",
      ip,
      userAgent,
      result: "FAILED",
    });
    throw new HttpError(401, "Invalid mobile number, email, or password");
  }

  if (user.status !== "ACTIVE") {
    await db.loginActivity.create({
      data: { userId: user.id, email: user.email, success: false, ip, userAgent },
    });
    throw new HttpError(403, "This account is inactive. Contact the system administrator.");
  }

  // Clear any stale cookie from a previous session before issuing a new one.
  await destroySession().catch(() => undefined);
  await createSession(user.id);

  // Follow the language stored on the user's profile across devices/sessions.
  if (isLocale(user.language)) {
    const store = await cookies();
    store.set(LOCALE_COOKIE, user.language, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
    });
  }

  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await tx.loginActivity.create({
      data: { userId: user.id, email: user.email, success: true, ip, userAgent },
    });
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "LOGIN",
    entity: "user",
    entityId: user.id,
    ip,
  });

  const access = await getEffectiveAccess(user.id);
  const permissions = access?.permissions ?? [];

  let qrEmployeePath: string | null = null;
  if (qrToken && isWellFormedToken(qrToken) && permissions.includes("employees.view") && access) {
    const [qrRow, scopeRows] = await Promise.all([
      db.employeeQrToken
        .findUnique({
          where: { token: qrToken },
          select: { isActive: true, employee: { select: { id: true, locationId: true, departmentId: true } } },
        })
        .catch(() => null),
      db.userDataScope
        .findMany({ where: { userId: user.id }, select: { kind: true, refId: true } })
        .catch(() => []),
    ]);
    if (qrRow?.isActive && qrRow.employee) {
      const scope = resolveDataScope({
        isSuperAdmin: user.role.code === "SUPER_ADMIN",
        locationId: user.locationId ?? null,
        dataScope: user.dataScope,
        rows: scopeRows,
      });
      const holder = {
        ...scope,
        id: user.id,
        name: user.name,
        email: user.email,
        roleId: user.roleId,
        roleCode: user.role.code,
        roleName: user.role.code,
        employeeId: user.employeeId ?? null,
        locationId: user.locationId ?? null,
        teamId: user.teamId ?? null,
        permissions,
        grants: access.grants,
        sessionId: "",
      };
      if (can(holder, "employees.view") && employeeInScope(holder, qrRow.employee)) {
        qrEmployeePath = `/dashboard/employees/${qrRow.employee.id}?scanned=1`;
      }
    }
  }

  return json({
    user: {
      id: user.id,
      name: user.name,
      role: user.role.code,
      language: user.language,
      permissions,
    },
    qrEmployeePath,
  });
}
