import { describe, expect, it, afterEach } from "vitest";
import { resolveClientIp } from "../lib/security/client-ip";
import { decryptSecret, encryptSecret } from "../lib/crypto";
import { sanitizeFormulaInjection } from "../lib/security/file-validator";
import { sanitizeErrorText } from "../lib/error-tracker";

const req = (headers: Record<string, string>) => ({
  headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
});

describe("SEC-18 client IP resolution", () => {
  afterEach(() => {
    delete process.env.TRUST_PROXY_HOPS;
  });

  it("ignores client-supplied left-most X-Forwarded-For entries", () => {
    expect(resolveClientIp(req({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 203.0.113.9" }))).toBe("203.0.113.9");
  });

  it("honours TRUST_PROXY_HOPS for multi-proxy chains", () => {
    process.env.TRUST_PROXY_HOPS = "2";
    expect(resolveClientIp(req({ "x-forwarded-for": "6.6.6.6, 198.51.100.4, 10.0.0.1" }))).toBe("198.51.100.4");
  });

  it("falls back to x-real-ip, then unknown", () => {
    expect(resolveClientIp(req({ "x-real-ip": "192.0.2.7" }))).toBe("192.0.2.7");
    expect(resolveClientIp(req({}))).toBe("unknown");
  });
});

describe("SEC-22 decryptSecret fails closed", () => {
  it("never returns non-encrypted input as plain text", () => {
    expect(decryptSecret("123456789012")).toBeNull();
    expect(decryptSecret("v1:only-three:parts")).toBeNull();
  });

  it("still round-trips encrypted values", () => {
    expect(decryptSecret(encryptSecret("ABCDE1234F"))).toBe("ABCDE1234F");
  });
});

describe("SEC-12 spreadsheet formula injection", () => {
  it("neutralises cells that start with formula characters", () => {
    expect(sanitizeFormulaInjection("=HYPERLINK(\"http://x\")")).toBe("'=HYPERLINK(\"http://x\")");
    expect(sanitizeFormulaInjection("+1")).toBe("'+1");
    expect(sanitizeFormulaInjection("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeFormulaInjection("Ravi Kumar")).toBe("Ravi Kumar");
  });
});

describe("SEC-17 error text redaction", () => {
  it("redacts DB URIs, session cookies and identity numbers", () => {
    const out = sanitizeErrorText(
      "connect mysql://app:pw@db/x failed; bsc_session=abc123; aadhaar 1234 5678 9012 pan ABCDE1234F",
    );
    expect(out).not.toContain("pw@");
    expect(out).not.toContain("abc123");
    expect(out).not.toContain("1234 5678 9012");
    expect(out).not.toContain("ABCDE1234F");
  });
});
