import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "../lib/auth";
import { grantsToPermissionKeys, resolveGrants } from "../lib/modules";
import { ATT_PERM } from "../lib/attendance/constants";

function makeGuardUser(overrides: Partial<SessionUser> = {}): SessionUser {
  const grants = resolveGrants({
    isSuperAdmin: false,
    role: [
      "security_guard:view",
      "security_guard:create",
      "qr_scanner:view",
      "attendance:view",
      "attendance:create",
      "qr_cards:view",
      "profile_photo:view",
      "profile_qr:view",
      "profile_department:view",
      "profile_employment:view",
    ],
    teams: [],
    userGrants: [],
    userDenies: [],
  });
  return {
    id: 50,
    name: "Gate Guard Ramesh",
    email: "guard.bel@bsctextiles.com",
    roleId: 9,
    roleCode: "SECURITY_GUARD",
    roleName: "Security Guard",
    locationId: 1,
    locationScoped: true,
    scopeLocationIds: [1],
    dataScope: "ALL",
    scopeDepartmentIds: [],
    scopeEmployeeIds: [],
    employeeId: null,
    restricted: true,
    teamId: null,
    grants,
    permissions: grantsToPermissionKeys(grants),
    sessionId: "guard-session-001",
    ...overrides,
  };
}

describe("Security Guard RBAC & module permissions", () => {
  it("grants security guard scanner, verification, ID card view, but excludes admin/salary/edit privileges", () => {
    const guard = makeGuardUser();
    expect(guard.permissions).toContain("security.view");
    expect(guard.permissions).toContain("security.scan");
    expect(guard.permissions).toContain("attendance.scan");
    expect(guard.permissions).toContain("qr.view");
    expect(guard.permissions).toContain("employees.section.qr.view");
    expect(guard.permissions).not.toContain("employees.edit");
    expect(guard.permissions).not.toContain("employees.delete");
    expect(guard.permissions).not.toContain("users.manage");
    expect(guard.permissions).not.toContain("employees.section.salary.view");
  });
});

describe("Exact Employee Search backend enforcement", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  function mockExactDb(employees: Array<{
    id: number;
    employeeCode: string;
    fullName: string;
    statusCode: string;
    mobile?: string;
    email?: string;
    qrToken?: string;
  }>) {
    const queryMock = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes("UPPER(TRIM(e.employeeCode)) = ?")) {
        const target = String(params[params.length - 1]).toUpperCase();
        return employees.filter((e) => e.employeeCode.toUpperCase() === target).map(asRawHit);
      }
      if (sql.includes("employee_qr_tokens qr") && sql.includes("qr.token = ?")) {
        const tok = String(params[0]);
        return employees.filter((e) => e.qrToken === tok).map(asRawHit);
      }
      if (sql.includes("e.mobile")) {
        const phone = String(params[params.length - 1]);
        return employees.filter((e) => (e.mobile ?? "").slice(-10) === phone).map(asRawHit);
      }
      if (sql.includes("LOWER(e.fullName) LIKE ?")) {
        const likePattern = String(params[params.length - 1]).replace(/%/g, " ").trim().toLowerCase();
        const words = likePattern.split(/\s+/).filter(Boolean);
        return employees
          .filter((e) => words.every((w) => e.fullName.toLowerCase().includes(w)))
          .map(asRawHit);
      }
      return [];
    });
    vi.doMock("../database/connection", () => ({
      query: queryMock,
      queryOne: vi.fn(),
      execute: vi.fn(),
      withTransaction: vi.fn(),
      getPool: vi.fn(),
    }));
    return queryMock;
  }

  function asRawHit(e: { id: number; employeeCode: string; fullName: string; statusCode: string }) {
    return {
      id: e.id,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      statusCode: e.statusCode,
      statusName: e.statusCode,
      locationId: 1,
      locationCode: "BEL",
      locationName: "Belagavi",
      departmentId: 1,
      department: "Billing",
      section: "Counter 1",
      designation: "Cashier",
      team: null,
      hasPhoto: 1,
    };
  }

  it("prioritizes exact Employee ID, returns single exact full-name or mobile match, and blocks ambiguous/missing matches", async () => {
    mockExactDb([
      { id: 1, employeeCode: "1001", fullName: "SURESH B", statusCode: "ACTIVE", mobile: "9880001001", qrToken: "tok_suresh_1001_aaaaaaaaaaaa" },
      { id: 2, employeeCode: "10010", fullName: "SURESH KUMAR", statusCode: "ACTIVE", mobile: "9880010010", qrToken: "tok_suresh_10010_bbbbbbbbbbb" },
      { id: 3, employeeCode: "1005", fullName: "RAVI PATIL", statusCode: "SUSPENDED", mobile: "9880001005" },
      { id: 4, employeeCode: "1006", fullName: "RAVI PATIL", statusCode: "ACTIVE", mobile: "9880001006" },
    ]);

    const { findExactEmployees } = await import("../lib/exact-search");
    const admin = makeGuardUser({
      roleCode: "SUPER_ADMIN",
      locationId: null,
      locationScoped: false,
      scopeLocationIds: [],
      permissions: ["employees.view", "employees.section.contact.view", "employees.section.department.view", "employees.section.employment.view", "employees.section.photo.view"],
    });

    // 1. Exact Employee ID beats partial match (1001 never matches 10010 or mobile ending in 1001)
    const idHit = await findExactEmployees(admin, "1001");
    expect(idHit.matchedBy).toBe("EMPLOYEE_ID");
    expect(idHit.employees).toHaveLength(1);
    expect(idHit.employees[0].employeeCode).toBe("1001");

    // 2. Exact Mobile matches ONLY the owner
    const mobileHit = await findExactEmployees(admin, "+91 98800-01005");
    expect(mobileHit.matchedBy).toBe("MOBILE");
    expect(mobileHit.employees).toHaveLength(1);
    expect(mobileHit.employees[0].employeeCode).toBe("1005");

    // 3. Exact Full Name matches ONLY exact person
    const nameHit = await findExactEmployees(admin, "  suresh   b ");
    expect(nameHit.matchedBy).toBe("FULL_NAME");
    expect(nameHit.employees).toHaveLength(1);
    expect(nameHit.employees[0].employeeCode).toBe("1001");

    // 4. Similar partial name ("SURESH") must NEVER mix SURESH B & SURESH KUMAR
    const similarHit = await findExactEmployees(admin, "SURESH");
    expect(similarHit.employees).toHaveLength(0);
    expect(similarHit.ambiguous).toBe(true);

    // 5. Duplicate full name ("RAVI PATIL") requires additional ID and returns 0 records
    const dupHit = await findExactEmployees(admin, "RAVI PATIL");
    expect(dupHit.employees).toHaveLength(0);
    expect(dupHit.ambiguous).toBe(true);

    // 6. Nonexistent employee returns clear "No Employee Found"
    const miss = await findExactEmployees(admin, "DOES_NOT_EXIST_999");
    expect(miss.employees).toHaveLength(0);
    expect(miss.message).toBe("No Employee Found");
  });
});

describe("Security Guard scan workflows: Suspended, Verify, Entry/Exit & Duplicate interval", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("refuses SUSPENDED scans with critical alert and prevents duplicate scans within configured interval", async () => {
    const tokenSuspended = "s".repeat(32);
    const tokenActive = "a".repeat(32);
    let lastTxnTime: Date | null = null;
    let recStatus: "NONE" | "CHECKED_IN" | "CHECKED_OUT" = "NONE";

    const mockExecute = vi.fn(async (sql: string) => {
      if (sql.startsWith("INSERT INTO attendance_records")) recStatus = "CHECKED_IN";
      if (sql.includes("SET status = 'CHECKED_OUT'")) recStatus = "CHECKED_OUT";
      if (sql.includes("SET status = 'CHECKED_IN'")) recStatus = "CHECKED_IN";
      if (sql.startsWith("INSERT INTO entry_exit_transactions")) lastTxnTime = new Date();
      return { insertId: 201, affectedRows: 1 };
    });

    const mockQuery = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes("FROM locations WHERE id =")) return [{ id: 1, code: "BEL", name: "Belagavi", isActive: 1, isStore: 1 }];
      if (sql.includes("duplicate_scan_interval_seconds")) return [{ value: "120" }];
      if (sql.includes("FROM attendance_settings")) return [];
      if (sql.includes("FROM employee_qr_tokens WHERE token =")) {
        return [{ id: params?.[0] === tokenSuspended ? 91 : 92, employeeId: params?.[0] === tokenSuspended ? 30 : 31, isActive: 1 }];
      }
      if (sql.includes("FROM employees e")) {
        const id = params?.[0];
        if (id === 30) {
          return [{
            id: 30, employeeCode: "1099", fullName: "SUSPENDED STAFF", statusCode: "SUSPENDED", statusName: "Suspended",
            locationId: 1, locationCode: "BEL", locationName: "Belagavi", locationActive: 1, departmentId: 1, departmentName: "Sales", sectionName: "S1", designationName: "Staff",
          }];
        }
        return [{
          id: 31, employeeCode: "1012", fullName: "CHETHAN KUMAR TK", statusCode: "ACTIVE", statusName: "Active",
          locationId: 1, locationCode: "BEL", locationName: "Belagavi", locationActive: 1, departmentId: 1, departmentName: "IT", sectionName: "Tech", designationName: "HR Manager",
        }];
      }
      if (sql.includes("FROM entry_exit_transactions")) {
        return lastTxnTime ? [{ transactionType: recStatus === "CHECKED_OUT" ? "EXIT" : "ENTRY", transactionAt: lastTxnTime }] : [];
      }
      if (sql.includes("FROM attendance_records WHERE employeeId = ? AND attendanceDate = ? FOR UPDATE")) {
        if (recStatus === "NONE") return [];
        return [{ id: 80, status: recStatus, checkInAt: new Date(Date.now() - 3600_000), checkOutAt: recStatus === "CHECKED_OUT" ? new Date() : null }];
      }
      if (sql.includes("FROM attendance_records WHERE employeeId = ? AND attendanceDate = ?")) {
        if (recStatus === "NONE") return [];
        return [{ date: "2026-12-20", status: recStatus, checkInAt: new Date(), checkOutAt: null }];
      }
      return [];
    });

    vi.doMock("../database/connection", () => ({
      query: mockQuery,
      queryOne: vi.fn(),
      execute: mockExecute,
      withTransaction: vi.fn(async (fn: (conn: unknown) => Promise<unknown>) => fn({ mock: true })),
      getPool: vi.fn(),
    }));
    vi.doMock("../lib/realtime", () => ({ broadcast: vi.fn() }));
    vi.doMock("../lib/audit-trail/ledger", () => ({ recordAuditEvent: vi.fn(async () => {}) }));
    vi.doMock("../lib/audit", () => ({ logActivity: vi.fn(async () => {}), writeAudit: vi.fn(async () => {}) }));
    vi.doMock("../lib/loans/recovery/notifications", () => ({ loadRecipients: vi.fn(async () => []) }));

    const { processScan } = await import("../lib/attendance/service");
    const guard = makeGuardUser();

    // Suspended scan must fail & show SUSPENDED status & sessionId
    const susp = await processScan(guard, { token: tokenSuspended, locationId: 1, mode: "AUTO", geoStatus: "DENIED" }, { ip: "10.0.0.5", userAgent: "Chrome/120 Windows" });
    expect(susp.ok).toBe(false);
    expect(susp.result).toBe("SUSPENDED");
    expect(susp.verificationStatus).toBe("FAILED");
    expect(susp.locationStatus).toBe("DENIED");
    expect(susp.scannedBy.sessionId).toBe("guard-session-001");
    expect(susp.employee?.statusCode).toBe("SUSPENDED");

    // Verify-only mode does not insert attendance_records or entry_exit_transactions
    const verifyOnly = await processScan(guard, { token: tokenActive, locationId: 1, mode: "VERIFY" }, { ip: "10.0.0.5", userAgent: null });
    expect(verifyOnly.scanType).toBe("VERIFY");
    expect(verifyOnly.verificationStatus).toBe("SUCCESS");
    expect(mockExecute.mock.calls.filter(([s]) => String(s).startsWith("INSERT INTO entry_exit_transactions"))).toHaveLength(0);

    // Entry then Exit then immediate re-entry blocked by duplicate interval
    const entry = await processScan(guard, { token: tokenActive, locationId: 1, mode: "CHECK_IN" }, { ip: "10.0.0.5", userAgent: null });
    expect(entry.ok).toBe(true);
    expect(entry.scanType).toBe("ENTRY");

    // Wait-time passed in attendance_records (1h ago), but sinceLastTxnSec is 0 (< 120s) -> blocked duplicate!
    const tooSoonExit = await processScan(guard, { token: tokenActive, locationId: 1, mode: "AUTO" }, { ip: "10.0.0.5", userAgent: null });
    expect(tooSoonExit.ok).toBe(false);
    expect(tooSoonExit.result).toBe("ALREADY_CHECKED_IN");

    // Simulate 5 minutes elapsed since Entry, then explicit Exit succeeds
    lastTxnTime = new Date(Date.now() - 5 * 60_000);
    const exit = await processScan(guard, { token: tokenActive, locationId: 1, mode: "CHECK_OUT" }, { ip: "10.0.0.5", userAgent: null });
    expect(exit.ok).toBe(true);
    expect(exit.scanType).toBe("EXIT");

    // Immediate duplicate Entry after Exit (< 120s) -> blocked as DUPLICATE_SCAN
    lastTxnTime = new Date();
    const dupReEntry = await processScan(guard, { token: tokenActive, locationId: 1, mode: "CHECK_IN" }, { ip: "10.0.0.5", userAgent: null });
    expect(dupReEntry.ok).toBe(false);
    expect(dupReEntry.result).toBe("DUPLICATE_SCAN");

    // Wait > 120s, re-entry succeeds
    lastTxnTime = new Date(Date.now() - 180_000);
    const reEntry = await processScan(guard, { token: tokenActive, locationId: 1, mode: "CHECK_IN" }, { ip: "10.0.0.5", userAgent: null });
    expect(reEntry.ok).toBe(true);
    expect(reEntry.scanType).toBe("ENTRY");

    expect(ATT_PERM.scan).toBe("attendance.scan");
  });

  it("allows self-origin camera and geolocation on dashboard scanner & verification routes", async () => {
    const { NextRequest, NextResponse } = await import("next/server");
    const { applyRouteSpecificHeaders } = await import("../lib/security/headers");

    for (const path of ["/dashboard/attendance/scan", "/dashboard/security/verify", "/dashboard/scan"]) {
      const res = applyRouteSpecificHeaders(
        NextResponse.next(),
        new NextRequest(`https://hr.bsctextiles.com${path}`),
      );
      const pp = res.headers.get("Permissions-Policy") ?? "";
      expect(pp).toContain("camera=(self)");
      expect(pp).toContain("geolocation=(self)");
      expect(pp).not.toContain("camera=()");
    }
  });
});

describe("Centralized Single-QR Engine across all modules", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("reuses ONE employee QR token across ID Card, Directory, Verification, Entry/Exit, Attendance, and Audit History while logging module, purpose, and unauthorized failures", async () => {
    const singleToken = "single_emp_qr_token_31_abcdef12345";
    const loggedInserts: { sql: string; params: unknown[] }[] = [];
    let recState: "NONE" | "CHECKED_IN" | "CHECKED_OUT" = "NONE";
    let lastTxnTime: Date | null = null;

    const mockExecute = vi.fn(async (sql: string, params: unknown[] = []) => {
      loggedInserts.push({ sql, params });
      if (sql.startsWith("INSERT INTO attendance_records")) recState = "CHECKED_IN";
      if (sql.includes("SET status = 'CHECKED_OUT'")) recState = "CHECKED_OUT";
      if (sql.startsWith("INSERT INTO entry_exit_transactions")) lastTxnTime = new Date();
      return { insertId: loggedInserts.length + 100, affectedRows: 1 };
    });

    const empRecord = {
      id: 31,
      employeeCode: "1012",
      fullName: "CHETHAN KUMAR TK",
      statusCode: "ACTIVE",
      statusName: "Active",
      locationId: 1,
      locationCode: "BEL",
      locationName: "Belagavi",
      locationActive: 1,
      departmentId: 1,
      departmentName: "IT",
      sectionName: "Tech",
      designationName: "HR Manager",
      todayStatus: null,
      checkInAt: null,
      checkOutAt: null,
      hasActiveQr: 1,
    };

    const mockQuery = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes("FROM locations WHERE id =")) return [{ id: 1, code: "BEL", name: "Belagavi", isActive: 1, isStore: 1 }];
      if (sql.includes("duplicate_scan_interval_seconds")) return [{ value: "120" }];
      if (sql.includes("FROM attendance_settings")) return [];
      if (sql.includes("FROM employee_qr_tokens WHERE token =")) {
        if (params?.[0] === singleToken) return [{ id: 501, employeeId: 31, isActive: 1 }];
        return [];
      }
      if (sql.includes("FROM employees e") && sql.includes("hasActiveQr")) return [empRecord];
      if (sql.includes("SELECT e.id FROM employees e WHERE e.id = ?")) return [{ id: 31 }];
      if (sql.includes("FROM employees e")) return [empRecord];
      if (sql.includes("FROM entry_exit_transactions")) {
        return lastTxnTime ? [{ transactionType: recState === "CHECKED_OUT" ? "EXIT" : "ENTRY", transactionAt: lastTxnTime }] : [];
      }
      if (sql.includes("FROM attendance_records WHERE employeeId = ? AND attendanceDate = ? FOR UPDATE")) {
        return recState === "NONE" ? [] : [{ id: 90, status: recState, checkInAt: new Date(Date.now() - 10 * 60_000), checkOutAt: null }];
      }
      if (sql.includes("FROM attendance_records WHERE employeeId = ? AND attendanceDate = ?")) {
        return recState === "NONE" ? [] : [{ date: "2026-12-20", status: recState, checkInAt: new Date(), checkOutAt: null }];
      }
      return [];
    });

    vi.doMock("../database/connection", () => ({
      query: mockQuery,
      queryOne: vi.fn(),
      execute: mockExecute,
      withTransaction: vi.fn(async (fn: (conn: unknown) => Promise<unknown>) => fn({ mock: true })),
      getPool: vi.fn(),
    }));
    vi.doMock("../lib/realtime", () => ({ broadcast: vi.fn() }));
    vi.doMock("../lib/audit-trail/ledger", () => ({ recordAuditEvent: vi.fn(async () => {}) }));
    vi.doMock("../lib/audit", () => ({ logActivity: vi.fn(async () => {}), writeAudit: vi.fn(async () => {}) }));
    vi.doMock("../lib/loans/recovery/notifications", () => ({ loadRecipients: vi.fn(async () => []) }));

    const { executeQrScan } = await import("../lib/qr-engine");
    const admin = makeGuardUser({
      id: 1,
      name: "HR Admin",
      roleCode: "SUPER_ADMIN",
      locationId: null,
      locationScoped: false,
      scopeLocationIds: [],
      permissions: ["employees.view", "qr.view", "security.view", "security.scan", "attendance.view", "attendance.scan", "scan.use"],
    });

    // Same QR scanned across every module
    const idCardRes = await executeQrScan(admin, { module: "ID_CARD", token: singleToken, locationId: 1 }, { ip: "127.0.0.1", userAgent: null });
    expect(idCardRes.employee?.id).toBe(31);
    expect(idCardRes.redirectTo).toBe("/dashboard/employees/31/card");
    expect(idCardRes.module).toBe("ID_CARD");

    const dirRes = await executeQrScan(admin, { module: "DIRECTORY", token: singleToken, locationId: 1 }, { ip: "127.0.0.1", userAgent: null });
    expect(dirRes.employee?.id).toBe(31);
    expect(dirRes.redirectTo).toBe("/dashboard/employees/31?scanned=1");

    const auditRes = await executeQrScan(admin, { module: "AUDIT_HISTORY", token: singleToken, locationId: 1 }, { ip: "127.0.0.1", userAgent: null });
    expect(auditRes.redirectTo).toBe("/dashboard/attendance/employees/31");

    const verifyRes = await executeQrScan(admin, { module: "EMPLOYEE_VERIFICATION", token: singleToken, locationId: 1 }, { ip: "127.0.0.1", userAgent: null });
    expect(verifyRes.verificationStatus).toBe("SUCCESS");

    const entryRes = await executeQrScan(admin, { module: "ENTRY_TRACKING", token: singleToken, locationId: 1 }, { ip: "127.0.0.1", userAgent: null });
    expect(entryRes.ok).toBe(true);
    expect(entryRes.scanType).toBe("ENTRY");

    // Advance lastTxnTime so EXIT executes cleanly
    lastTxnTime = new Date(Date.now() - 10 * 60_000);
    const exitRes = await executeQrScan(admin, { module: "EXIT_TRACKING", token: singleToken, locationId: 1 }, { ip: "127.0.0.1", userAgent: null });
    expect(exitRes.ok).toBe(true);
    expect(exitRes.scanType).toBe("EXIT");

    // Unauthorized user lacks DIRECTORY permission -> throws 403 AND still logs UNAUTHORIZED scan
    const restrictedGuard = makeGuardUser({
      id: 77,
      permissions: ["security.view"], // no employees.view, no scan.use
    });
    await expect(
      executeQrScan(restrictedGuard, { module: "DIRECTORY", token: singleToken, locationId: 1 }, { ip: "10.0.0.9", userAgent: null }),
    ).rejects.toMatchObject({ status: 403 });

    // Unknown QR -> throws 404 AND logs FAILED INVALID_QR scan
    await expect(
      executeQrScan(admin, { module: "SECURITY_GUARD", token: "unregistered_token_9999999999", locationId: 1 }, { ip: "10.0.0.9", userAgent: null }),
    ).rejects.toMatchObject({ status: 404 });

    const scanInserts = loggedInserts.filter((i) => i.sql.startsWith("INSERT INTO attendance_scans"));
    // ID_CARD + DIRECTORY + AUDIT_HISTORY + EMPLOYEE_VERIFICATION + ENTRY + EXIT + UNAUTHORIZED + INVALID_QR = 8 logged scans
    expect(scanInserts).toHaveLength(8);
    expect(scanInserts.some((s) => s.params.includes("UNAUTHORIZED"))).toBe(true);
    expect(scanInserts.some((s) => s.params.includes("INVALID_QR"))).toBe(true);
  });
});
