import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "../../lib/db";
import { handler, json, HttpError, clientIp } from "../../lib/http";
import {
  REFRESH_TOKEN_COOKIE,
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_TTL_SEC,
  REFRESH_TOKEN_TTL_SEC,
  rotateRefreshToken,
} from "../../lib/jwt";
import { destroySession } from "../../lib/auth";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";
import { writeAudit } from "../../lib/audit";

export const dynamic = "force-dynamic";

/**
 * Endpoint for Automatic JWT Token Refresh (Every 15 Minutes).
 * - Rotates refresh tokens and checks for token reuse.
 * - Enforces independent 30-minute inactivity timeout.
 * - Sets new HttpOnly cookies for Access Token (15m) and Rotated Refresh Token.
 */
export const POST = handler(async (req: NextRequest) => {
  const ip = clientIp(req);

  // Rate limiting on refresh endpoint: max 25 refreshes per minute per IP
  const limit = rateLimit(rateLimitKey("token_refresh", ip), 25, 60_000);
  if (!limit.ok) {
    throw new HttpError(429, `Too many token refresh requests. Retry in ${limit.retryAfter}s`);
  }

  const cookieStore = await cookies();
  const rawRefreshToken = cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;

  if (!rawRefreshToken) {
    await destroySession().catch(() => undefined);
    throw new HttpError(401, "No refresh token provided");
  }

  // Pre-fetch session to retrieve user identity for new JWT
  const sessionToken = cookieStore.get("bsc_session")?.value;
  let userRole = "STAFF";
  let userEmail = "";

  if (sessionToken) {
    const { sha256 } = await import("../../lib/crypto");
    const session = await prisma.session.findUnique({
      where: { tokenHash: sha256(sessionToken) },
      include: {
        user: { select: { email: true, role: { select: { code: true } } } },
      },
    });
    if (session) {
      userRole = session.user.role.code;
      userEmail = session.user.email;
    }
  }

  const result = rotateRefreshToken(rawRefreshToken, userRole, userEmail);

  if (!result.success) {
    await destroySession().catch(() => undefined);

    if (result.reason === "REUSE_DETECTED") {
      await writeAudit({
        action: "TOKEN_REUSE_DETECTED",
        entity: "auth",
        details: `Potential replay attack detected from IP ${ip}. Token family revoked.`,
        ip,
        result: "FAILED",
      });
      throw new HttpError(401, "Security alert: Token reuse detected. Session terminated.");
    }

    if (result.reason === "INACTIVE_TIMEOUT") {
      throw new HttpError(401, "Session expired due to 30 minutes of inactivity. Please log in again.");
    }

    throw new HttpError(401, "Session expired or invalid. Please log in again.");
  }

  // Update session lastSeenAt in database
  await prisma.session.update({
    where: { id: result.sessionId },
    data: { lastSeenAt: new Date() },
  }).catch(() => undefined);

  // Set updated HttpOnly cookies
  const isProd = process.env.NODE_ENV === "production";

  cookieStore.set(ACCESS_TOKEN_COOKIE, result.newAccessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: ACCESS_TOKEN_TTL_SEC,
  });

  cookieStore.set(REFRESH_TOKEN_COOKIE, result.newRefreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: REFRESH_TOKEN_TTL_SEC,
  });

  return json({
    ok: true,
    refreshed: true,
    expiresIn: ACCESS_TOKEN_TTL_SEC,
  });
});

export const GET = POST;
