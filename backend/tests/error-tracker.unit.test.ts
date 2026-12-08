import { describe, it, expect } from "vitest";
import { sanitizeErrorText } from "../lib/error-tracker";

describe("Error Tracker sanitization", () => {
  it("redacts bearer tokens and passwords from error logs", () => {
    const raw = 'Failed auth Bearer eyJhbGciOiJIUzI1NiJ9.abc.def password="Secret123!" cookie=sess_xyz';
    const clean = sanitizeErrorText(raw);
    expect(clean).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(clean).not.toContain("Secret123!");
    expect(clean).not.toContain("sess_xyz");
    expect(clean).toContain("[REDACTED]");
  });
});
