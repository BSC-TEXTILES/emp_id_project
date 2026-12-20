import { readdir, readFile } from "fs/promises";
import path from "path";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ATT_PERM,
  REPORT_TYPES,
  deriveWorkingStatus,
  tokenFromQrText,
} from "../lib/attendance/constants";
import {
  deviceLabel,
  parseRange,
  settingsFromMap,
  validateSettings,
} from "../lib/attendance/common";
import { composeAlert } from "../lib/attendance/alerts";
import type { SessionUser } from "../lib/auth";

function makeUser(overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: 1,
    name: "HR Admin",
    email: "hr@bsctextiles.com",
    roleId: 2,
    roleCode: "HR_ADMIN",
    roleName: "HR Admin",
    locationId: null,
    locationScoped: false,
    scopeLocationIds: [],
    dataScope: "ALL",
    scopeDepartmentIds: [],
    scopeEmployeeIds: [],
    employeeId: null,
    restricted: false,
    teamId: null,
    grants: [],
    permissions: [
      ATT_PERM.view,
      ATT_PERM.scan,
      ATT_PERM.status,
      ATT_PERM.export,
      ATT_PERM.settings,
    ],
    sessionId: "sess-1",
    ...overrides,
  };
}

async function samplePhoto(): Promise<Buffer | null> {
  try {
    const dir = path.join(process.cwd(), "backend/storage/photos/employees");
    const folders = await readdir(dir, { withFileTypes: true });
    for (const f of folders) {
      if (!f.isDirectory()) continue;
      const entries = await readdir(path.join(dir, f.name));
      for (const e of entries) {
        const buf = await readFile(path.join(dir, f.name, e));
        if (buf.length > 100) return buf;
      }
    }
  } catch {
    return null;
  }
  return null;
}

describe("attendance constants, ranges, settings & alert formatting", () => {
  it("derives working status across employment states and disabled stores", () => {
    expect(deriveWorkingStatus("ACTIVE", "CHECKED_IN")).toBe("WORKING");
    expect(deriveWorkingStatus("ACTIVE", "CHECKED_OUT")).toBe("CHECKED_OUT");
    expect(deriveWorkingStatus("ACTIVE", null)).toBe("NOT_WORKING");
    expect(deriveWorkingStatus("ON_LEAVE", "CHECKED_IN")).toBe("ON_LEAVE");
    expect(deriveWorkingStatus("INACTIVE", "CHECKED_IN")).toBe("INACTIVE");
    expect(deriveWorkingStatus("RESIGNED", null)).toBe("INACTIVE");
    expect(deriveWorkingStatus("TERMINATED", null)).toBe("INACTIVE");
    expect(deriveWorkingStatus("TRANSFERRED", "CHECKED_IN")).toBe("TRANSFERRED");
    expect(deriveWorkingStatus("DISABLED", "CHECKED_IN")).toBe("DISABLED");
    expect(deriveWorkingStatus("ACTIVE", "CHECKED_IN", false)).toBe("DISABLED");
  });

  it("extracts QR token from full URLs and raw tokens", () => {
    expect(tokenFromQrText("https://hr.bsctextiles.com/employee/profile/abc123def456")).toBe("abc123def456");
    expect(tokenFromQrText("  /employee/profile/tok_999  ")).toBe("tok_999");
    expect(tokenFromQrText("tok_raw_123")).toBe("tok_raw_123");
  });

  it("parses and validates attendance settings", () => {
    const defaults = settingsFromMap(new Map());
    expect(defaults).toEqual({
      checkInDeadline: "10:30",
      missedCheckInAlerts: true,
      minMinutesBeforeCheckOut: 5,
      enforceStoreMatch: true,
      captureLocation: "optional",
    });

    expect(
      validateSettings({
        checkInDeadline: "09:45",
        missedCheckInAlerts: false,
        minMinutesBeforeCheckOut: 15,
        enforceStoreMatch: false,
        captureLocation: "off",
      }),
    ).toEqual({
      check_in_deadline: "09:45",
      missed_check_in_alerts: "false",
      min_minutes_before_check_out: "15",
      enforce_store_match: "false",
      capture_location: "off",
    });

    expect(() => validateSettings({ checkInDeadline: "25:00" })).toThrow();
    expect(() => validateSettings({ minMinutesBeforeCheckOut: 500 })).toThrow();
  });

  it("parses date range presets and rejects invalid custom ranges", () => {
    const today = parseRange(new URLSearchParams("preset=today"), "2026-12-20");
    expect(today).toEqual({ preset: "today", from: "2026-12-20", to: "2026-12-20", days: ["2026-12-20"] });

    const yesterday = parseRange(new URLSearchParams("preset=yesterday"), "2026-12-20");
    expect(yesterday.from).toBe("2026-12-19");

    const last7 = parseRange(new URLSearchParams("preset=last7"), "2026-12-20");
    expect(last7.days).toHaveLength(7);

    const last30 = parseRange(new URLSearchParams("preset=last30"), "2026-12-20");
    expect(last30.days).toHaveLength(30);

    const custom = parseRange(new URLSearchParams("preset=custom&from=2026-12-01&to=2026-12-05"), "2026-12-20");
    expect(custom.days).toHaveLength(5);

    expect(() => parseRange(new URLSearchParams("preset=custom&from=2026-12-10&to=2026-12-05"), "2026-12-20")).toThrow();
    expect(() => parseRange(new URLSearchParams("preset=custom&from=2026-12-25&to=2026-12-26"), "2026-12-20")).toThrow();
  });

  it("derives readable browser/device labels and alert messages", () => {
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile")).toBe("Chrome on Android (mobile)");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0) Edg/120.0")).toBe("Edge on Windows (desktop)");

    const alert = composeAlert({
      type: "ATTENDANCE_DISABLED_SCAN",
      severity: "CRITICAL",
      description: "Disabled employee tried to check in at DAV – Davanagere",
      employee: {
        id: 5,
        employeeCode: "BSC-DVG-0005",
        fullName: "GIRISH G H",
        locationId: 2,
        departmentId: 1,
        storeLabel: "DAV – Davanagere",
      },
      dedupeKey: "att:disabled:test",
      at: new Date("2026-12-20T05:00:00Z"),
    });
    expect(alert.title).toContain("GIRISH G H");
    expect(alert.message).toContain("BSC-DVG-0005");
    expect(alert.message).toContain("DAV – Davanagere");
  });
});

describe("attendance scan processing & status lifecycle", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  function setupDbMocks(handlers: {
    query: (sql: string, params?: unknown[]) => unknown[] | Promise<unknown[]>;
    execute?: (sql: string, params?: unknown[]) => { insertId?: number; affectedRows?: number };
  }) {
    const mockQuery = vi.fn(async (sql: string, params?: unknown[]) => handlers.query(sql, params));
    const mockExecute = vi.fn(async (sql: string, params?: unknown[]) => ({
      insertId: 101,
      affectedRows: 1,
      ...(handlers.execute ? handlers.execute(sql, params) : {}),
    }));

    vi.doMock("../database/connection", () => ({
      query: mockQuery,
      queryOne: vi.fn(async (sql: string, params?: unknown[]) => {
        const rows = (await mockQuery(sql, params)) as unknown[];
        return rows[0] ?? null;
      }),
      execute: mockExecute,
      withTransaction: vi.fn(async (fn: (conn: unknown) => Promise<unknown>) => fn({ mock: true })),
      getPool: vi.fn(),
    }));
    vi.doMock("../lib/realtime", () => ({ broadcast: vi.fn() }));
    vi.doMock("../lib/audit-trail/ledger", () => ({ recordAuditEvent: vi.fn(async () => {}) }));
    vi.doMock("../lib/audit", () => ({ logActivity: vi.fn(async () => {}), writeAudit: vi.fn(async () => {}) }));
    vi.doMock("../lib/loans/recovery/notifications", () => ({ loadRecipients: vi.fn(async () => []) }));

    return { mockQuery, mockExecute };
  }

  it("checks in a valid active employee via QR token and refuses duplicate check-in within cooldown", async () => {
    const validToken = "a".repeat(32);
    const activeEmp = {
      id: 10,
      employeeCode: "1001",
      fullName: "R.M.KALAKA MALLAIAH",
      statusCode: "ACTIVE",
      statusName: "Active",
      locationId: 1,
      locationCode: "BEL",
      locationName: "Belagavi",
      locationActive: 1,
      departmentId: 2,
      departmentName: "Billing",
      sectionName: "Counter 1",
      designationName: "Cashier",
    };

    let checkedIn = false;
    setupDbMocks({
      query: (sql) => {
        if (sql.includes("FROM locations WHERE id =")) return [{ id: 1, code: "BEL", name: "Belagavi", isActive: 1, isStore: 1 }];
        if (sql.includes("FROM attendance_settings")) return [];
        if (sql.includes("FROM employee_qr_tokens WHERE token =")) return [{ id: 77, employeeId: 10, isActive: 1 }];
        if (sql.includes("FROM employees e")) return [activeEmp];
        if (sql.includes("FROM attendance_records WHERE employeeId = ? AND attendanceDate = ? FOR UPDATE")) {
          return checkedIn ? [{ id: 55, status: "CHECKED_IN", checkInAt: new Date(), checkOutAt: null }] : [];
        }
        if (sql.includes("FROM attendance_records WHERE employeeId = ? AND attendanceDate = ?")) {
          return checkedIn ? [{ date: "2026-12-20", status: "CHECKED_IN", checkInAt: new Date(), checkOutAt: null }] : [];
        }
        return [];
      },
      execute: (sql) => {
        if (sql.startsWith("INSERT INTO attendance_records")) checkedIn = true;
        return { insertId: 55, affectedRows: 1 };
      },
    });

    const { processScan } = await import("../lib/attendance/service");
    const user = makeUser();

    const first = await processScan(
      user,
      { token: validToken, locationId: 1, mode: "AUTO", geo: { latitude: 15.8497, longitude: 74.4977, accuracy: 12 } },
      { ip: "127.0.0.1", userAgent: "Chrome/120.0 Windows" },
    );
    expect(first.ok).toBe(true);
    expect(first.result).toBe("CHECKED_IN");
    expect(first.workingStatus).toBe("WORKING");
    expect(first.employee?.photoUrl).toMatch(/^\/api\/attendance\/scans\/\d+\/photo$/);

    // Second immediate scan is treated as duplicate (no duplicate attendance_records insert)
    const second = await processScan(user, { token: validToken, locationId: 1, mode: "AUTO" }, { ip: "127.0.0.1", userAgent: null });
    expect(second.ok).toBe(false);
    expect(second.result).toBe("ALREADY_CHECKED_IN");
  });

  it("refuses disabled, inactive, wrong-store, and invalid QR scans without creating attendance", async () => {
    const validToken = "b".repeat(32);
    let employeeState: Record<string, unknown> = {
      id: 20,
      employeeCode: "1004",
      fullName: "MANIKANTA MH",
      statusCode: "DISABLED",
      statusName: "Disabled",
      locationId: 1,
      locationCode: "BEL",
      locationName: "Belagavi",
      locationActive: 1,
      departmentId: 1,
      departmentName: "Accounts",
      sectionName: "Cash",
      designationName: "Cashier",
    };

    const { mockExecute } = setupDbMocks({
      query: (sql) => {
        if (sql.includes("FROM locations WHERE id =")) return [{ id: 1, code: "BEL", name: "Belagavi", isActive: 1, isStore: 1 }];
        if (sql.includes("FROM attendance_settings")) return [];
        if (sql.includes("FROM employee_qr_tokens WHERE token =")) return [{ id: 88, employeeId: 20, isActive: 1 }];
        if (sql.includes("FROM employees e")) return [employeeState];
        return [];
      },
    });

    const { processScan } = await import("../lib/attendance/service");
    const user = makeUser();

    const disabledRes = await processScan(user, { token: validToken, locationId: 1 }, { ip: null, userAgent: null });
    expect(disabledRes.ok).toBe(false);
    expect(disabledRes.result).toBe("DISABLED");
    expect(disabledRes.workingStatus).toBe("DISABLED");

    employeeState = { ...employeeState, statusCode: "INACTIVE", statusName: "Inactive" };
    const inactiveRes = await processScan(user, { token: validToken, locationId: 1 }, { ip: null, userAgent: null });
    expect(inactiveRes.result).toBe("INACTIVE");

    employeeState = { ...employeeState, statusCode: "ACTIVE", statusName: "Active", locationId: 2, locationCode: "DAV", locationName: "Davanagere" };
    const wrongStoreRes = await processScan(user, { token: validToken, locationId: 1 }, { ip: null, userAgent: null });
    expect(wrongStoreRes.result).toBe("WRONG_STORE");

    const invalidQrRes = await processScan(user, { token: "bad-token!", locationId: 1 }, { ip: null, userAgent: null });
    expect(invalidQrRes.result).toBe("INVALID_QR");
    expect(invalidQrRes.verification).toBe("INVALID");

    const insertsIntoAttendance = mockExecute.mock.calls.filter(([sql]) => String(sql).startsWith("INSERT INTO attendance_records"));
    expect(insertsIntoAttendance).toHaveLength(0);
  });

  it("forbids manual Employee ID scan for users without attendance.status and blocks self-status modification", async () => {
    setupDbMocks({
      query: (sql) => {
        if (sql.includes("FROM locations WHERE id =")) return [{ id: 1, code: "BEL", name: "Belagavi", isActive: 1, isStore: 1 }];
        if (sql.includes("FROM attendance_settings")) return [];
        if (sql.includes("FROM employee_statuses")) return [{ code: "DISABLED" }];
        return [];
      },
    });

    const { processScan, changeEmployeeStatus } = await import("../lib/attendance/service");
    const storeManager = makeUser({
      roleCode: "STORE_MANAGER",
      employeeId: 10,
      locationId: 1,
      locationScoped: true,
      scopeLocationIds: [1],
      permissions: [ATT_PERM.view, ATT_PERM.scan],
    });

    await expect(
      processScan(storeManager, { code: "1001", locationId: 1 }, { ip: null, userAgent: null }),
    ).rejects.toMatchObject({ status: 403 });

    const hrSelf = makeUser({ employeeId: 10 });
    await expect(
      changeEmployeeStatus(hrSelf, 10, "DISABLED", "Self disable", { ip: null, userAgent: null }),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("attendance Excel and PDF reports", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("generates all 7 attendance report types in Excel and PDF with photos", async () => {
    const photo = await samplePhoto();
    const mockQuery = vi.fn(async (sql: string) => {
      if (sql.includes("FROM locations WHERE")) return [{ id: 1, code: "BEL", name: "Belagavi", isActive: 1 }];
      if (sql.includes("FROM attendance_records a") && sql.includes("JOIN employees e")) {
        return [
          {
            employeeId: 1,
            d: "2026-12-20",
            status: "CHECKED_OUT",
            checkInAt: new Date("2026-12-20T04:00:00Z"),
            checkOutAt: new Date("2026-12-20T12:30:00Z"),
            closedBy: "SCAN",
            remarks: null,
            employeeCode: "1001",
            fullName: "R.M.KALAKA MALLAIAH",
            designation: "Cashier",
            department: "Billing",
            section: "Counter 1",
            storeCode: "BEL",
            assignedStore: "BEL",
          },
        ];
      }
      if (sql.includes("FROM attendance_scans s")) {
        return [
          {
            id: 1,
            scannedAt: new Date("2026-12-20T04:00:00Z"),
            scanDate: "2026-12-20",
            method: "QR",
            employeeId: 1,
            employeeCode: "1001",
            employeeName: "R.M.KALAKA MALLAIAH",
            action: "CHECK_IN",
            result: "CHECKED_IN",
            message: "Checked in",
            employeeStatusCode: "ACTIVE",
            scannedByName: "HR Admin",
            device: "Chrome on Windows (desktop)",
            ip: "127.0.0.1",
            latitude: null,
            longitude: null,
            accuracyM: null,
            scanStoreCode: "BEL",
            scanStoreName: "Belagavi",
            assignedStoreCode: "BEL",
          },
        ];
      }
      if (sql.includes("GROUP BY e.locationId")) {
        return [{ locationId: 1, totalRegistered: 1, active: 1, onLeave: 0, inactive: 0, disabled: 0, unassigned: 0, checkedIn: 1, totalCheckIns: 1, checkedOut: 1, notCheckedIn: 0, currentlyWorking: 0 }];
      }
      if (sql.includes("GROUP BY s.scanLocationId") || sql.includes("GROUP BY a.attendanceDate") || sql.includes("GROUP BY s.scanDate")) {
        return [];
      }
      if (sql.includes("FROM (SELECT e.id, e.employeeCode")) {
        return [
          {
            id: 1,
            employeeCode: "1001",
            fullName: "R.M.KALAKA MALLAIAH",
            statusCode: "DISABLED",
            statusName: "Disabled",
            locationId: 1,
            locationCode: "BEL",
            locationName: "Belagavi",
            departmentName: "Billing",
            sectionName: "Counter 1",
            designationName: "Cashier",
            hasPhoto: 1,
            todayId: null,
            todayStatus: null,
            todayCheckIn: null,
            todayCheckOut: null,
            workingStatus: "DISABLED",
          },
        ];
      }
      if (sql.includes("FROM employee_status_history h")) {
        return [
          {
            id: 1,
            employeeId: 1,
            employeeCode: "1001",
            fullName: "R.M.KALAKA MALLAIAH",
            fromStatus: "ACTIVE",
            toStatus: "DISABLED",
            source: "STATUS",
            reason: "Left store",
            changedByName: "HR Admin",
            createdAt: new Date("2026-12-20T05:00:00Z"),
            fromStore: "BEL",
            toStore: "BEL",
          },
        ];
      }
      return [];
    });

    vi.doMock("../database/connection", () => ({
      query: mockQuery,
      queryOne: vi.fn(async () => null),
      execute: vi.fn(async () => ({ insertId: 1, affectedRows: 1 })),
      withTransaction: vi.fn(),
      getPool: vi.fn(),
    }));
    vi.doMock("../lib/settings", () => ({ getSettings: vi.fn(async () => ({ companyName: "BSC Textiles" })) }));
    vi.doMock("../lib/exports/xlsx", async () => {
      const actual = await vi.importActual<typeof import("../lib/exports/xlsx")>("../lib/exports/xlsx");
      return {
        ...actual,
        loadEmployeePhotos: vi.fn(async () => (photo ? new Map([[1, new Uint8Array(photo)]]) : new Map())),
      };
    });

    const { exportReport } = await import("../lib/attendance/reports");
    const user = makeUser();
    const range = parseRange(new URLSearchParams("preset=today"), "2026-12-20");

    for (const type of REPORT_TYPES) {
      const xlsx = await exportReport(user, type, range, { locationId: null, employeeId: null }, "xlsx");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(xlsx.body) as never);
      expect(wb.worksheets.length).toBe(1);

      const pdf = await exportReport(user, type, range, { locationId: null, employeeId: null }, "pdf");
      const pdfDoc = await PDFDocument.load(pdf.body);
      expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(1);
    }
  });
});
