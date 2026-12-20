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
import { findLoginCandidates, type LoginCandidateUser } from "../../lib/auth-login";

export const POST = handler(async (req: NextRequest) => {
  const ip = clientIp(req);
  let body: Record<string, unknown> = {};
  try {
    const text = await req.text();
    if (text) {
      body = JSON.parse(text);
    }
  } catch {
    // Invalid JSON body - validation will catch this
  }
  const rawIdentifier = body.email ?? body.identifier ?? body.username;
  const parsed = loginSchema.safeParse({ ...body, email: rawIdentifier });
  if (!parsed.success) {
    throw new HttpError(422, "Enter a valid Email, Mobile Number, or Employee ID and password");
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
  const { candidates, matchedEmployees } = await findLoginCandidates(email);
  const userAgent = req.headers.get("user-agent")?.slice(0, 250) ?? null;

  if (candidates.length === 0) {
    await db.loginActivity.create({
      data: { email: email.trim().toLowerCase().slice(0, 190), success: false, ip, userAgent },
    });
    await writeAudit({
      action: "LOGIN_FAILED",
      entity: "user",
      details: `Failed login attempt for identifier: ${identifier}`,
      ip,
      userAgent,
      result: "FAILED",
    });
    throw new HttpError(401, "Invalid Email, Mobile Number, Employee ID, or password");
  }

  let matchedUser: LoginCandidateUser | null = null;
  let sawUnusableHash = false;

  for (const candidate of candidates) {
    if (!candidate.passwordHash || typeof candidate.passwordHash !== "string" || !candidate.passwordHash.trim()) {
      sawUnusableHash = true;
      continue;
    }
    try {
      const ok = await verify(candidate.passwordHash, password);
      if (ok) {
        matchedUser = candidate;
        break;
      }
    } catch (error) {
      sawUnusableHash = true;
      console.error(
        `[auth/login] password verification failed for user ${candidate.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (!matchedUser && sawUnusableHash) {
    throw new HttpError(
      503,
      "Sign-in is unavailable: the stored password for this account cannot be verified. Ask the administrator to reset it; the server log has the details.",
    );
  }

  const primaryCandidate = candidates[0];
  if (!matchedUser) {
    await db.loginActivity.create({
      data: { userId: primaryCandidate.id, email: primaryCandidate.email, success: false, ip, userAgent },
    });
    await writeAudit({
      actorId: primaryCandidate.id,
      actorName: primaryCandidate.name,
      action: "LOGIN_FAILED",
      entity: "user",
      entityId: primaryCandidate.id,
      details: "Invalid password supplied",
      ip,
      userAgent,
      result: "FAILED",
    });
    throw new HttpError(401, "Invalid Email, Mobile Number, Employee ID, or password");
  }

  const user = matchedUser;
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

  // If an employee account logged in via Employee ID / mobile / email and hasn't been linked yet, link it safely.
  let linkedEmployeeId = user.employeeId ?? null;
  if (linkedEmployeeId == null && user.roleCode === "EMPLOYEE" && matchedEmployees.length === 1) {
    const candidateEmpId = matchedEmployees[0].id;
    const existingOwner = await db.user
      .findFirst({ where: { employeeId: candidateEmpId }, select: { id: true } })
      .catch(() => null);
    if (!existingOwner) {
      linkedEmployeeId = candidateEmpId;
    }
  }

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        ...(linkedEmployeeId !== null && user.employeeId == null ? { employeeId: linkedEmployeeId } : {}),
      },
    });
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
  if (qrToken && isWellFormedToken(qrToken) && access) {
    const canVerifyScan = permissions.includes("security.scan") || permissions.includes("attendance.scan") || permissions.includes("scan.use");
    const canViewDir = permissions.includes("employees.view");
    if (canViewDir || canVerifyScan) {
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
          isSuperAdmin: user.roleCode === "SUPER_ADMIN",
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
          roleCode: user.roleCode,
          roleName: user.roleCode,
          employeeId: linkedEmployeeId,
          locationId: user.locationId ?? null,
          teamId: user.teamId ?? null,
          permissions,
          grants: access.grants,
          sessionId: "",
        };
        if (canVerifyScan && !canViewDir) {
          qrEmployeePath = `/dashboard/security/verify?token=${encodeURIComponent(qrToken)}`;
        } else if (canViewDir && employeeInScope(holder, qrRow.employee)) {
          qrEmployeePath = `/dashboard/employees/${qrRow.employee.id}?scanned=1`;
        }
      }
    }
  }

  return json({
    user: {
      id: user.id,
      name: user.name,
      role: user.roleCode,
      language: user.language,
      permissions,
    },
    qrEmployeePath,
  });
}
