import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createAccessToken,
  verifyAccessToken,
  registerRefreshToken,
  rotateRefreshToken,
  revokeTokenFamily,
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
      .createHmac("sha256", crypto.createHash("sha256").update(process.env.APP_SECRET!).digest())
      .update(`${header}.${payload}`)
      .digest("base64url");

    const expiredToken = `${header}.${payload}.${sig}`;
    const result = verifyAccessToken(expiredToken);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toBe("EXPIRED");
    }
  });

  it("successfully rotates refresh token and issues new 15-min access token", () => {
    const rawRefresh = randomToken(48);
    const familyId = "fam_rotate_1";

    registerRefreshToken({
      rawToken: rawRefresh,
      familyId,
      userId: 202,
      sessionId: "sess_rotate",
    });

    const rotate1 = rotateRefreshToken(rawRefresh, "HR_ADMIN", "hr@bsctextiles.com");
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

  it("ENFORCES REUSE DETECTION: revokes entire family if an old token is reused", () => {
    const initialToken = randomToken(48);
    const familyId = "fam_reuse_test";

    registerRefreshToken({
      rawToken: initialToken,
      familyId,
      userId: 303,
      sessionId: "sess_reuse",
    });

    // 1st rotation - valid
    const firstRotation = rotateRefreshToken(initialToken, "STAFF", "user@bsctextiles.com");
    expect(firstRotation.success).toBe(true);

    // Attacker tries to reuse initialToken!
    const replayAttempt = rotateRefreshToken(initialToken, "STAFF", "user@bsctextiles.com");
    expect(replayAttempt.success).toBe(false);
    if (!replayAttempt.success) {
      expect(replayAttempt.reason).toBe("REUSE_DETECTED");
    }

    // Subsequent rotation with legitimate new token should also now be REVOKED because the family was compromised
    if (firstRotation.success) {
      const subsequentAttempt = rotateRefreshToken(firstRotation.newRefreshToken, "STAFF", "user@bsctextiles.com");
      expect(subsequentAttempt.success).toBe(false);
      if (!subsequentAttempt.success) {
        expect(subsequentAttempt.reason).toBe("REVOKED");
      }
    }
  });
});
