import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createAccessToken,
  verifyAccessToken,
  registerRefreshToken,
  rotateRefreshToken,
  memoryRefreshTokenStore,
  REFRESH_TOKEN_TTL_SEC,
  ACCESS_TOKEN_TTL_SEC,
} from "../lib/jwt";
import { randomToken } from "../lib/crypto";

describe("JWT & Refresh Token Rotation (RTR)", () => {
  beforeEach(() => {
    process.env.APP_SECRET = "test-secret-at-least-32-characters-long-1234567890";
  });

  it("creates and verifies a 15-minute JWT Access Token", () => {
    const token = createAccessToken({
      userId: 101,
      email: "staff@bsctextiles.com",
      role: "STAFF",
      sessionId: "sess_123",
      familyId: "fam_abc",
    });

    expect(typeof token).toBe("string");
    expect(token.split(".").length).toBe(3);

    const verified = verifyAccessToken(token);
    expect(verified.valid).toBe(true);
    if (verified.valid) {
      expect(verified.payload.userId).toBe(101);
      expect(verified.payload.role).toBe("STAFF");
      expect(verified.payload.sessionId).toBe("sess_123");
      expect(verified.payload.exp - verified.payload.iat).toBe(ACCESS_TOKEN_TTL_SEC);
    }
  });

  it("detects expired access tokens", () => {
    process.env.JWT_SECRET = "jwt-secret-for-tests-0123456789abcdef0123456789";
    const now = Math.floor(Date.now() / 1000);
    // Create token with exp in the past
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({
        sub: "101",
        userId: 101,
        role: "STAFF",
        sessionId: "sess_123",
        iat: now - 1000,
        exp: now - 100, // expired 100s ago
      }),
    ).toString("base64url");

    const crypto = require("crypto");
    const sig = crypto
      .createHmac("sha256", crypto.createHash("sha256").update(process.env.JWT_SECRET!).digest())
      .update(`${header}.${payload}`)
      .digest("base64url");

    const expiredToken = `${header}.${payload}.${sig}`;
    try {
    const result = verifyAccessToken(expiredToken);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toBe("EXPIRED");
    }
    } finally {
      delete process.env.JWT_SECRET;
    }
  });

  it("successfully rotates refresh token and issues new 15-min access token", async () => {
    const store = memoryRefreshTokenStore();
    const rawRefresh = randomToken(48);
    const familyId = "fam_rotate_1";

    await registerRefreshToken({
      rawToken: rawRefresh,
      familyId,
      userId: 202,
      sessionId: "sess_rotate",
    }, store);

    const rotate1 = await rotateRefreshToken(rawRefresh, "HR_ADMIN", "hr@bsctextiles.com", store);
    expect(rotate1.success).toBe(true);

    if (rotate1.success) {
      expect(rotate1.newAccessToken).toBeDefined();
      expect(rotate1.newRefreshToken).toBeDefined();
      expect(rotate1.newRefreshToken).not.toBe(rawRefresh);

      // Verify the new access token
      const verified = verifyAccessToken(rotate1.newAccessToken);
      expect(verified.valid).toBe(true);
      if (verified.valid) {
        expect(verified.payload.userId).toBe(202);
        expect(verified.payload.role).toBe("HR_ADMIN");
      }
    }
  });

  it("ENFORCES REUSE DETECTION: revokes entire family if an old token is reused", async () => {
    const store = memoryRefreshTokenStore();
    const initialToken = randomToken(48);
    const familyId = "fam_reuse_test";

    await registerRefreshToken({
      rawToken: initialToken,
      familyId,
      userId: 303,
      sessionId: "sess_reuse",
    }, store);

    // 1st rotation - valid
    const firstRotation = await rotateRefreshToken(initialToken, "STAFF", "user@bsctextiles.com", store);
    expect(firstRotation.success).toBe(true);

    // Attacker tries to reuse initialToken!
    const replayAttempt = await rotateRefreshToken(initialToken, "STAFF", "user@bsctextiles.com", store);
    expect(replayAttempt.success).toBe(false);
    if (!replayAttempt.success) {
      expect(replayAttempt.reason).toBe("REUSE_DETECTED");
    }

    // Subsequent rotation with legitimate new token should also now be REVOKED because the family was compromised
    if (firstRotation.success) {
      const subsequentAttempt = await rotateRefreshToken(firstRotation.newRefreshToken, "STAFF", "user@bsctextiles.com", store);
      expect(subsequentAttempt.success).toBe(false);
      if (!subsequentAttempt.success) {
        expect(subsequentAttempt.reason).toBe("REVOKED");
      }
    }
  });

  it("expires the session after 1 hour even while active", async () => {
    const store = memoryRefreshTokenStore();
    const raw = randomToken(48);
    await registerRefreshToken({ rawToken: raw, familyId: "fam_1h", userId: 1, sessionId: "sess_1h" }, store);
    vi.useFakeTimers();
    try {
      // Keep refreshing every 14 minutes: still valid inside the hour...
      let current = raw;
      for (let i = 0; i < 4; i++) {
        vi.setSystemTime(Date.now() + 14 * 60 * 1000);
        const r = await rotateRefreshToken(current, "STAFF", "a@b.c", store);
        expect(r.success).toBe(true);
        if (r.success) current = r.newRefreshToken;
      }
      // ...but not past REFRESH_TOKEN_TTL_SEC (1 hour).
      vi.setSystemTime(Date.now() + 5 * 60 * 1000);
      const late = await rotateRefreshToken(current, "STAFF", "a@b.c", store);
      expect(late.success).toBe(false);
      if (!late.success) expect(late.reason).toBe("EXPIRED");
      expect(REFRESH_TOKEN_TTL_SEC).toBe(3600);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects unsigned alg:none tokens", () => {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const forged = `${enc({ alg: "none", typ: "JWT" })}.${enc({ userId: 1, exp: 9999999999 })}.`;
    expect(verifyAccessToken(forged).valid).toBe(false);
  });

  it("signs with JWT_SECRET, independent of APP_SECRET", () => {
    process.env.JWT_SECRET = "jwt-secret-for-tests-0123456789abcdef0123456789";
    const token = createAccessToken({ userId: 1, email: "a@b.c", role: "STAFF", sessionId: "s", familyId: "f" });
    process.env.JWT_SECRET = "a-different-jwt-secret-0123456789abcdef012345678";
    expect(verifyAccessToken(token).valid).toBe(false);
    delete process.env.JWT_SECRET;
  });
});
