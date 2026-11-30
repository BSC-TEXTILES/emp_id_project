import crypto from "crypto";
import { sha256, randomToken } from "./crypto";

export const ACCESS_TOKEN_COOKIE = "bsc_access_token";
export const REFRESH_TOKEN_COOKIE = "bsc_refresh_token";

export const ACCESS_TOKEN_TTL_SEC = 15 * 60; // 15 minutes; client refreshes at 14
export const REFRESH_TOKEN_TTL_SEC = 60 * 60; // 1 hour absolute session lifetime
export const IDLE_TIMEOUT_SEC = 30 * 60; // 30 minutes inactivity timeout

export type AccessTokenPayload = {
  sub: string;
  userId: number;
  email: string;
  role: string;
  sessionId: string;
  familyId: string;
  iat: number;
  exp: number;
  jti: string;
};

export type VerifyResult =
  | { valid: true; payload: AccessTokenPayload }
  | { valid: false; error: "EXPIRED" | "INVALID_SIGNATURE" | "MALFORMED" };

/**
 * Signing key for access tokens. Uses its own JWT_SECRET so the token key is
 * never the same as APP_SECRET (the Aadhaar/PAN/bank encryption key).
 * Outside production a key is derived from APP_SECRET with domain separation
 * so local setups keep working; production refuses to run without JWT_SECRET.
 */
function secretKey(): Buffer {
  const jwtSecret = process.env.JWT_SECRET || "";
  if (jwtSecret) {
    if (jwtSecret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
    return crypto.createHash("sha256").update(jwtSecret).digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be set in production (generate with: openssl rand -hex 32)");
  }
  const appSecret = process.env.APP_SECRET || "";
  if (appSecret.length < 32) {
    throw new Error("JWT_SECRET (or APP_SECRET in development) must be at least 32 characters");
  }
  return crypto.createHmac("sha256", appSecret).update("bsc-hrms/jwt-signing/v1").digest();
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  return buf.toString("base64url");
}

function base64UrlDecode(str: string): Buffer {
  return Buffer.from(str, "base64url");
}

/** Creates a signed HS256 access token valid for 15 minutes. */
export function createAccessToken(data: {
  userId: number;
  email: string;
  role: string;
  sessionId: string;
  familyId: string;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload: AccessTokenPayload = {
    sub: String(data.userId),
    userId: data.userId,
    email: data.email,
    role: data.role,
    sessionId: data.sessionId,
    familyId: data.familyId,
    iat: now,
    exp: now + ACCESS_TOKEN_TTL_SEC,
    jti: randomToken(16),
  };

  const headerEnc = base64UrlEncode(JSON.stringify(header));
  const payloadEnc = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto.createHmac("sha256", secretKey()).update(`${headerEnc}.${payloadEnc}`).digest();
  return `${headerEnc}.${payloadEnc}.${base64UrlEncode(signature)}`;
}

/** Verifies header, signature (constant-time) and expiry of an access token. */
export function verifyAccessToken(token: string): VerifyResult {
  if (!token || typeof token !== "string") return { valid: false, error: "MALFORMED" };

  const parts = token.split(".");
  if (parts.length !== 3) return { valid: false, error: "MALFORMED" };
  const [headerEnc, payloadEnc, sigEnc] = parts;

  // Only accept exactly our header (blocks "alg: none" and algorithm confusion).
  try {
    const header = JSON.parse(base64UrlDecode(headerEnc).toString("utf8")) as { alg?: string; typ?: string };
    if (header.alg !== "HS256" || header.typ !== "JWT") return { valid: false, error: "MALFORMED" };
  } catch {
    return { valid: false, error: "MALFORMED" };
  }

  const expectedSig = crypto.createHmac("sha256", secretKey()).update(`${headerEnc}.${payloadEnc}`).digest();
  const givenSig = base64UrlDecode(sigEnc);
  if (expectedSig.length !== givenSig.length || !crypto.timingSafeEqual(expectedSig, givenSig)) {
    return { valid: false, error: "INVALID_SIGNATURE" };
  }

  try {
    const payload = JSON.parse(base64UrlDecode(payloadEnc).toString("utf8")) as AccessTokenPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return { valid: false, error: "EXPIRED" };
    return { valid: true, payload };
  } catch {
    return { valid: false, error: "MALFORMED" };
  }
}

/** Stored refresh-token state. Only the SHA-256 hash of a token is ever stored. */
export type StoredToken = {
  tokenHash: string;
  familyId: string;
  userId: number;
  sessionId: string;
  createdAt: Date;
  lastSeenAt: Date;
  used: boolean;
  revoked: boolean;
};

/** Persistence for refresh tokens. The default is the database; tests pass an in-memory one. */
export interface RefreshTokenStore {
  insert(token: StoredToken): Promise<void>;
  find(tokenHash: string): Promise<StoredToken | null>;
  /** Atomically flips used=false -> true. Returns false if another request already used it. */
  markUsed(tokenHash: string): Promise<boolean>;
  revokeFamily(familyId: string): Promise<void>;
  revokeSession(sessionId: string): Promise<void>;
}

export const prismaRefreshTokenStore: RefreshTokenStore = {
  async insert(t) {
    const { prisma } = await import("./db");
    await prisma.refreshToken.create({ data: t });
  },
  async find(tokenHash) {
    const { prisma } = await import("./db");
    return prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: {
        tokenHash: true,
        familyId: true,
        userId: true,
        sessionId: true,
        createdAt: true,
        lastSeenAt: true,
        used: true,
        revoked: true,
      },
    });
  },
  async markUsed(tokenHash) {
    const { prisma } = await import("./db");
    const res = await prisma.refreshToken.updateMany({ where: { tokenHash, used: false }, data: { used: true } });
    return res.count === 1;
  },
  async revokeFamily(familyId) {
    const { prisma } = await import("./db");
    await prisma.refreshToken.updateMany({ where: { familyId }, data: { revoked: true } });
  },
  async revokeSession(sessionId) {
    const { prisma } = await import("./db");
    await prisma.refreshToken.updateMany({ where: { sessionId }, data: { revoked: true } });
  },
};

/** In-memory store for unit tests and scripts only — never for production. */
export function memoryRefreshTokenStore(): RefreshTokenStore {
  const rows = new Map<string, StoredToken>();
  return {
    async insert(t) {
      rows.set(t.tokenHash, { ...t });
    },
    async find(h) {
      const r = rows.get(h);
      return r ? { ...r } : null;
    },
    async markUsed(h) {
      const r = rows.get(h);
      if (!r || r.used) return false;
      r.used = true;
      return true;
    },
    async revokeFamily(f) {
      for (const r of rows.values()) if (r.familyId === f) r.revoked = true;
    },
    async revokeSession(s) {
      for (const r of rows.values()) if (r.sessionId === s) r.revoked = true;
    },
  };
}

/** Registers the first refresh token of a new session. */
export async function registerRefreshToken(
  data: { rawToken: string; familyId: string; userId: number; sessionId: string },
  store: RefreshTokenStore = prismaRefreshTokenStore,
): Promise<void> {
  const now = new Date();
  await store.insert({
    tokenHash: sha256(data.rawToken),
    familyId: data.familyId,
    userId: data.userId,
    sessionId: data.sessionId,
    createdAt: now,
    lastSeenAt: now,
    used: false,
    revoked: false,
  });
}

export type RotateResult =
  | {
      success: true;
      newAccessToken: string;
      newRefreshToken: string;
      userId: number;
      sessionId: string;
      familyId: string;
    }
  | {
      success: false;
      reason: "REUSE_DETECTED" | "EXPIRED" | "INACTIVE_TIMEOUT" | "REVOKED" | "NOT_FOUND";
      familyId?: string;
      sessionId?: string;
    };

/**
 * Rotates a refresh token. Reuse of an already-used token revokes the whole
 * family (replay protection); the 30-minute idle and 1-hour absolute limits
 * are enforced; a new refresh token and 15-minute access token are issued.
 */
export async function rotateRefreshToken(
  rawRefreshToken: string,
  userRole: string,
  userEmail: string,
  store: RefreshTokenStore = prismaRefreshTokenStore,
): Promise<RotateResult> {
  if (!rawRefreshToken) return { success: false, reason: "NOT_FOUND" };

  const hash = sha256(rawRefreshToken);
  const record = await store.find(hash);
  if (!record) return { success: false, reason: "NOT_FOUND" };
  const ids = { familyId: record.familyId, sessionId: record.sessionId };

  if (record.revoked) return { success: false, reason: "REVOKED", ...ids };

  if (record.used) {
    await store.revokeFamily(record.familyId);
    console.warn(`[SECURITY ALERT] Refresh token reuse detected for family ${record.familyId}. Family revoked.`);
    return { success: false, reason: "REUSE_DETECTED", ...ids };
  }

  const now = Date.now();
  if (now - record.lastSeenAt.getTime() > IDLE_TIMEOUT_SEC * 1000) {
    await store.revokeFamily(record.familyId);
    return { success: false, reason: "INACTIVE_TIMEOUT", ...ids };
  }
  if (now - record.createdAt.getTime() > REFRESH_TOKEN_TTL_SEC * 1000) {
    await store.revokeFamily(record.familyId);
    return { success: false, reason: "EXPIRED", ...ids };
  }

  // Atomic claim: two concurrent refreshes with the same token cannot both win.
  if (!(await store.markUsed(hash))) {
    await store.revokeFamily(record.familyId);
    return { success: false, reason: "REUSE_DETECTED", ...ids };
  }

  const nextRawRefreshToken = randomToken(48);
  await store.insert({
    tokenHash: sha256(nextRawRefreshToken),
    familyId: record.familyId,
    userId: record.userId,
    sessionId: record.sessionId,
    createdAt: record.createdAt, // absolute lifetime counts from login
    lastSeenAt: new Date(now),
    used: false,
    revoked: false,
  });

  const newAccessToken = createAccessToken({
    userId: record.userId,
    email: userEmail,
    role: userRole,
    sessionId: record.sessionId,
    familyId: record.familyId,
  });

  return { success: true, newAccessToken, newRefreshToken: nextRawRefreshToken, userId: record.userId, ...ids };
}

/** Revokes an entire token family (logout, password change, replay). */
export async function revokeTokenFamily(
  familyId: string,
  store: RefreshTokenStore = prismaRefreshTokenStore,
): Promise<void> {
  await store.revokeFamily(familyId);
}

/** Revokes all refresh tokens of a session. */
export async function revokeSessionTokens(
  sessionId: string,
  store: RefreshTokenStore = prismaRefreshTokenStore,
): Promise<void> {
  await store.revokeSession(sessionId);
}
