import { describe, expect, it, vi } from "vitest";
import {
  normalizePhoneLast10,
  sortLoginCandidates,
  type LoginCandidateUser,
} from "../lib/auth-login";
import { hashPassword, verifyPassword } from "../lib/security/password";

function makeCandidate(overrides: Partial<LoginCandidateUser> = {}): LoginCandidateUser {
  return {
    id: 1,
    name: "Test User",
    email: "user@bsctextiles.com",
    phone: "9880574810",
    passwordHash: "hash",
    roleId: 10,
    locationId: null,
    teamId: null,
    employeeId: null,
    language: "en",
    dataScope: "ALL",
    status: "ACTIVE",
    roleCode: "EMPLOYEE",
    ...overrides,
  };
}

describe("login identifier normalization & candidate ranking", () => {
  it("normalizes Indian mobile numbers across formats", () => {
    expect(normalizePhoneLast10("9880574810")).toBe("9880574810");
    expect(normalizePhoneLast10("+91 98805 74810")).toBe("9880574810");
    expect(normalizePhoneLast10("+91-98805-74810")).toBe("9880574810");
    expect(normalizePhoneLast10("09880574810")).toBe("9880574810");
    expect(normalizePhoneLast10("919880574810")).toBe("9880574810");
    expect(normalizePhoneLast10("1001")).toBe("");
    expect(normalizePhoneLast10("")).toBe("");
  });

  it("ranks ACTIVE accounts and direct matches ahead of fallback matches", () => {
    const inactiveDirect = makeCandidate({ id: 1, email: "1001@bsctextiles.com", status: "INACTIVE" });
    const activeEmployee = makeCandidate({ id: 2, email: "kalaka@bsctextiles.com", employeeId: 50, status: "ACTIVE" });
    const activeFallback = makeCandidate({ id: 3, email: "1001@bsctextiles.com", employeeId: null, status: "ACTIVE" });

    const sorted = sortLoginCandidates(
      [inactiveDirect, activeFallback, activeEmployee],
      "1001",
      new Set([50]),
    );
    expect(sorted.map((u) => u.id)).toEqual([2, 3, 1]);
  });

  it("verifies passwords even if stored hash has surrounding whitespace", async () => {
    const hash = await hashPassword("SecretPass#123");
    expect(await verifyPassword(`  ${hash}\n`, "SecretPass#123")).toBe(true);
    expect(await verifyPassword(hash, "WrongPass#123")).toBe(false);
    expect(await verifyPassword("", "SecretPass#123")).toBe(false);
  });

  it("looks up candidates by Email, Mobile Number, and Employee ID including unlinked users", async () => {
    vi.resetModules();
    const mockQuery = vi
      .fn()
      .mockResolvedValueOnce([{ id: 10, employeeCode: "1001", email: "kalaka@bsctextiles.com", mobile: "+91 98805 74810", altMobile: null }])
      .mockResolvedValueOnce([
        makeCandidate({ id: 7, email: "kalaka@bsctextiles.com", phone: "9880574810", employeeId: null }),
      ]);

    vi.doMock("../database/connection", () => ({
      query: mockQuery,
      queryOne: vi.fn(),
      execute: vi.fn(),
      withTransaction: vi.fn(),
      getPool: vi.fn(),
    }));

    const { findLoginCandidates } = await import("../lib/auth-login");
    const res = await findLoginCandidates("1001");

    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(res.matchedEmployees).toHaveLength(1);
    expect(res.candidates).toHaveLength(1);
    expect(res.candidates[0].id).toBe(7);

    // Ensure phone normalization parameters were passed from matched employee
    const secondCallParams = mockQuery.mock.calls[1][1] as unknown[];
    expect(secondCallParams).toContain("1001");
    expect(secondCallParams).toContain("1001@bsctextiles.com");
    expect(secondCallParams).toContain(10);
    expect(secondCallParams).toContain("kalaka@bsctextiles.com");
    expect(secondCallParams).toContain("9880574810");
  });
});
