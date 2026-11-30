import { getEffectiveAccess } from "../../lib/access";
import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { verify } from "@node-rs/argon2";
import { prisma } from "../../lib/db";
import { loginSchema } from "../../lib/validation";
import { HttpError, clientIp, handler, json } from "../../lib/http";
import { createSession, destroySession } from "../../lib/auth";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";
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
    throw new HttpError(422, "Enter a valid email address and password");
  }
  const { email, password } = parsed.data;

  const identifier = email.trim().toLowerCase();
  const limit = rateLimit(rateLimitKey("login", ip, identifier), 12, 15 * 60_000);
  if (!limit.ok) {
    throw new HttpError(429, `Too many attempts. Try again in ${limit.retryAfter} seconds.`);
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { email: identifier },
        { email: `${identifier}@bsctextiles.com` },
        { employee: { employeeCode: identifier.toUpperCase() } },
      ],
    },
    include: { role: { select: { code: true } } },
  });

  const userAgent = req.headers.get("user-agent")?.slice(0, 250) ?? null;

  if (!user) {
    await prisma.loginActivity.create({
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
    throw new HttpError(401, "Invalid email or password");
  }

  const valid = await verify(user.passwordHash, password).catch(() => false);
  if (!valid) {
    await prisma.loginActivity.create({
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
    throw new HttpError(401, "Invalid email or password");
  }

  if (user.status !== "ACTIVE") {
    await prisma.loginActivity.create({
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

  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
    prisma.loginActivity.create({
      data: { userId: user.id, email: user.email, success: true, ip, userAgent },
    }),
  ]);

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "LOGIN",
    entity: "user",
    entityId: user.id,
    ip,
  });

  return json({
    user: {
      id: user.id,
      name: user.name,
      role: user.role.code,
      language: user.language,
      permissions: (await getEffectiveAccess(user.id))?.permissions ?? [],
    },
  });
});
