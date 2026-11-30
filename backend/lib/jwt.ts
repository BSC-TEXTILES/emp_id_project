import crypto from "crypto";
import { sha256, randomToken } from "./crypto";

export const ACCESS_TOKEN_COOKIE = "bsc_access_token";
export const REFRESH_TOKEN_COOKIE = "bsc_refresh_token";

export const ACCESS_TOKEN_TTL_SEC = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_SEC = 7 * 24 * 60 * 60; // 7 days max lifetime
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

function secretKey(): Buffer {
  const secret = process.env.APP_SECRET || "";
  if (secret.length < 32) {
    throw new Error("APP_SECRET must be at least 32 characters in .env");
  }
  return crypto.createHash("sha256").update(secret).digest();
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  return buf.toString("base64url");
}

function base64UrlDecode(str: string): Buffer {
  return Buffer.from(str, "base64url");
}

/**
 * Creates a signed JWT Access Token with a 15-minute validity period.
 */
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
  const signature = crypto
    .createHmac("sha256", secretKey())
    .update(`${headerEnc}.${payloadEnc}`)
    .digest();

  return `${headerEnc}.${payloadEnc}.${base64UrlEncode(signature)}`;
}

/**
 * Verifies the signature and expiration of an Access Token.
 */
export function verifyAccessToken(token: string): VerifyResult {
  if (!token || typeof token !== "string") {
    return { valid: false, error: "MALFORMED" };
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return { valid: false, error: "MALFORMED" };
  }

  const [headerEnc, payloadEnc, sigEnc] = parts;

  // 1. Verify HMAC-SHA256 signature
  const expectedSig = crypto
    .createHmac("sha256", secretKey())
    .update(`${headerEnc}.${payloadEnc}`)
    .digest();

  const givenSig = base64UrlDecode(sigEnc);

  if (expectedSig.length !== givenSig.length || !crypto.timingSafeEqual(expectedSig, givenSig)) {
    return { valid: false, error: "INVALID_SIGNATURE" };
  }

  // 2. Decode and check expiration
  try {
    const payloadJson = base64UrlDecode(payloadEnc).toString("utf8");
    const payload = JSON.parse(payloadJson) as AccessTokenPayload;

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) {
      return { valid: false, error: "EXPIRED" };
    }

    return { valid: true, payload };
  } catch {
    return { valid: false, error: "MALFORMED" };
  }
}

/**
 * In-memory / database refresh token state store for Token Rotation & Reuse Detection.
 */
type StoredToken = {
  tokenHash: string;
  familyId: string;
  userId: number;
  sessionId: string;
  createdAt: number;
  lastSeenAt: number;
  used: boolean;
  revoked: boolean;
};

// Global map to support token rotation and instant reuse detection
const tokenStore = new Map<string, StoredToken>();
const familyRevocation = new Set<string>();

/**
 * Registers an initial refresh token when a session is created.
 */
export function registerRefreshToken(data: {
  rawToken: string;
  familyId: string;
  userId: number;
  sessionId: string;
}): void {
  const hash = sha256(data.rawToken);
  const now = Date.now();
  tokenStore.set(hash, {
    tokenHash: hash,
    familyId: data.familyId,
    userId: data.userId,
    sessionId: data.sessionId,
    createdAt: now,
    lastSeenAt: now,
    used: false,
    revoked: false,
  });

  // Periodically clean up stale tokens older than 7 days
  if (tokenStore.size > 2000) {
    const cutoff = now - REFRESH_TOKEN_TTL_SEC * 1000;
    for (const [k, v] of tokenStore.entries()) {
      if (v.createdAt < cutoff) tokenStore.delete(k);
    }
  }
}

export type RotateResult =
  | {
      success: true;
      newAccessToken: string;
      newRefreshToken: string;
      userId: number;
      sessionId: string;
    }
  | {
      success: false;
      reason: "REUSE_DETECTED" | "EXPIRED" | "INACTIVE_TIMEOUT" | "REVOKED" | "NOT_FOUND";
    };

/**
 * Rotates a refresh token:
 * - Checks inactivity timeout (30 minutes).
 * - Detects token reuse (if old token reused, immediately revokes whole family).
 * - Marks old token as used.
 * - Issues a brand new refresh token and 15-minute access token.
 */
export function rotateRefreshToken(
  rawRefreshToken: string,
  userRole: string,
  userEmail: string,
): RotateResult {
  if (!rawRefreshToken) {
    return { success: false, reason: "NOT_FOUND" };
  }

  const hash = sha256(rawRefreshToken);
  const record = tokenStore.get(hash);

  if (!record) {
    return { success: false, reason: "NOT_FOUND" };
  }

  // 1. Check if the token's entire family has been revoked
  if (familyRevocation.has(record.familyId) || record.revoked) {
    return { success: false, reason: "REVOKED" };
  }

  // 2. TOKEN REUSE DETECTION:
  // If an already used refresh token is presented, this is an attempted replay attack.
  // Immediately revoke the ENTIRE token family!
  if (record.used) {
    familyRevocation.add(record.familyId);
    console.warn(`[SECURITY ALERT] Refresh token reuse detected for family ${record.familyId}. Family revoked.`);
    return { success: false, reason: "REUSE_DETECTED" };
  }

  const now = Date.now();

  // 3. Independent Inactivity Timeout Enforcement (30 Minutes)
  const idleMs = (now - record.lastSeenAt);
  if (idleMs > IDLE_TIMEOUT_SEC * 1000) {
    record.revoked = true;
    return { success: false, reason: "INACTIVE_TIMEOUT" };
  }

  // 4. Absolute Refresh Token Expiration (7 Days)
  if (now - record.createdAt > REFRESH_TOKEN_TTL_SEC * 1000) {
    record.revoked = true;
    return { success: false, reason: "EXPIRED" };
  }

  // 5. Mark the presented token as used
  record.used = true;

  // 6. Generate new cryptographically secure refresh token
  const nextRawRefreshToken = randomToken(48);
  const nextHash = sha256(nextRawRefreshToken);

  tokenStore.set(nextHash, {
    tokenHash: nextHash,
    familyId: record.familyId,
    userId: record.userId,
    sessionId: record.sessionId,
    createdAt: record.createdAt, // Preserve original session creation timestamp
    lastSeenAt: now,             // Update activity timestamp
    used: false,
    revoked: false,
  });

  // 7. Generate new 15-minute Access Token
  const newAccessToken = createAccessToken({
    userId: record.userId,
    email: userEmail,
    role: userRole,
    sessionId: record.sessionId,
    familyId: record.familyId,
  });

  return {
    success: true,
    newAccessToken,
    newRefreshToken: nextRawRefreshToken,
    userId: record.userId,
    sessionId: record.sessionId,
  };
}

/**
 * Revokes an entire token family (e.g. upon user logout or password change).
 */
export function revokeTokenFamily(familyId: string): void {
  familyRevocation.add(familyId);
}

/**
 * Revokes all tokens associated with a given session ID.
 */
export function revokeSessionTokens(sessionId: string): void {
  for (const record of tokenStore.values()) {
    if (record.sessionId === sessionId) {
      record.revoked = true;
      familyRevocation.add(record.familyId);
    }
  }
}
