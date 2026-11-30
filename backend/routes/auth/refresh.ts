import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "../../lib/db";
import { handler, json, HttpError, clientIp } from "../../lib/http";
import { sha256 } from "../../lib/crypto";
import {
  REFRESH_TOKEN_COOKIE,
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_TTL_SEC,
  rotateRefreshToken,
} from "../../lib/jwt";
import { destroySession } from "../../lib/auth";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";
import { writeAudit } from "../../lib/audit";

export const dynamic = "force-dynamic";

/**
 * Automatic token refresh (client calls it every 14 minutes).
 * - Rotates the refresh token (stored hashed in the database) and detects reuse.
 * - Enforces the 30-minute idle timeout and the 1-hour absolute session limit.
 * - Sets new HttpOnly cookies: a 15-minute access token and the rotated refresh token.
 */
export const POST = handler(async (req: NextRequest) => {
  const ip = clientIp(req);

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

  // Identity comes from the session the refresh token belongs to, never from client input.
  const tokenRow = await prisma.refreshToken.findUnique({
    where: { tokenHash: sha256(rawRefreshToken) },
    select: {
      session: {
        select: {
          id: true,
          tokenHash: true,
          expiresAt: true,
          user: { select: { email: true, status: true, role: { select: { code: true } } } },
        },
      },
    },
  });
  const session = tokenRow?.session;
  const sessionCookie = cookieStore.get("bsc_session")?.value;

  if (
    !session ||
    session.expiresAt.getTime() <= Date.now() ||
    session.user.status !== "ACTIVE" ||
    !sessionCookie ||
    sha256(sessionCookie) !== session.tokenHash
  ) {
    await destroySession().catch(() => undefined);
    throw new HttpError(401, "Session expired or invalid. Please log in again.");
  }

  const result = await rotateRefreshToken(rawRefreshToken, session.user.role.code, session.user.email);

  if (!result.success) {
    if (result.reason === "REUSE_DETECTED" && result.sessionId) {
      // Replay: kill the whole session, not just this browser's cookies.
      await prisma.session.deleteMany({ where: { id: result.sessionId } });
      await writeAudit({
        action: "TOKEN_REUSE_DETECTED",
        entity: "auth",
        details: `Refresh token replay detected from IP ${ip}. Session terminated.`,
        ip,
        result: "FAILED",
      });
    }
    await destroySession().catch(() => undefined);

    if (result.reason === "REUSE_DETECTED") {
      throw new HttpError(401, "Security alert: Token reuse detected. Session terminated.");
    }
    if (result.reason === "INACTIVE_TIMEOUT") {
      throw new HttpError(401, "Session expired due to 30 minutes of inactivity. Please log in again.");
    }
    throw new HttpError(401, "Session expired. Please log in again.");
  }

  await prisma.session
    .update({ where: { id: result.sessionId }, data: { lastSeenAt: new Date() } })
    .catch(() => undefined);

  const isProd = process.env.NODE_ENV === "production";
  // The refresh cookie never outlives the session's 1-hour absolute limit.
  const remainingSec = Math.max(1, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000));

  cookieStore.set(ACCESS_TOKEN_COOKIE, result.newAccessToken, {
    httpOnly: true,
    sameSite: "strict",
    secure: isProd,
    path: "/",
    maxAge: Math.min(ACCESS_TOKEN_TTL_SEC, remainingSec),
  });
  cookieStore.set(REFRESH_TOKEN_COOKIE, result.newRefreshToken, {
    httpOnly: true,
    sameSite: "strict",
    secure: isProd,
    path: "/",
    maxAge: remainingSec,
  });

  return json({ ok: true, refreshed: true, expiresIn: Math.min(ACCESS_TOKEN_TTL_SEC, remainingSec) });
});
