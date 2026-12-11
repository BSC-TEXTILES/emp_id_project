/**
 * End-to-end tests for the monthly loan recovery import, run against the
 * shadow database (bsc_hrms_shadow) only. They seed their own synthetic
 * employees and remove everything they created afterwards.
 *
 * Skipped automatically when MySQL or the shadow database is unavailable.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const SHADOW_DB = process.env.LOAN_TEST_DB ?? "bsc_hrms_shadow";
process.env.DB_NAME = SHADOW_DB;
process.env.STORAGE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "bsc-loan-recovery-"));

type Db = typeof import("../database/connection");
type Service = typeof import("../lib/loans/recovery/import-service");
type Queries = typeof import("../lib/loans/recovery/queries");
type Reports = typeof import("../lib/loans/recovery/reports");
type Notifications = typeof import("../lib/loans/recovery/notifications");
type SessionUser = import("../lib/auth").SessionUser;

let db: Db;
let svc: Service;
let queries: Queries;
let reports: Reports;
let notifications: Notifications;
let available = false;
let admin: SessionUser;
const employeeIds: number[] = [];
const CODES = ["TLR-T-0001", "TLR-T-0002", "TLR-T-0003"];

function sessionUser(id: number, roleCode: string): SessionUser {
  return {
    id,
    name: "Loan test admin",
    email: "loan-test@example.invalid",
    roleId: 1,
    roleCode,
    roleName: roleCode,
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
    permissions: [],
    sessionId: "loan-recovery-test",
  } as SessionUser;
}

async function workbook(headers: string[], rows: (string | number | Date | null)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Recovery");
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const HEADERS = ["EMP ID", "NAME", "LOAN AMOUNT", "EMI", "TENURE", "DISBURSEMENT DATE", "TOTAL RECOVERED", "RECOVERY DATE"];

async function cleanup() {
  if (!available) return;
  const { execute, query } = db;
  const ids = (await query<{ id: number }[]>(`SELECT id FROM employees WHERE employeeCode IN (?, ?, ?)`, CODES)).map((r) => r.id);
  // All loan recovery tables in the shadow database belong to this suite.
  await execute("DELETE FROM loan_notifications");
  await execute("DELETE FROM loan_audit_logs");
  await execute("DELETE FROM loan_recovery_records");
  await execute("DELETE FROM loan_excel_import_rows");
  await execute("DELETE FROM loan_excel_imports");
  if (ids.length) {
    const list = ids.join(",");
    const loans = (await query<{ id: number }[]>(`SELECT id FROM loans WHERE employeeId IN (${list})`)).map((r) => r.id);
    if (loans.length) {
      const l = loans.join(",");
      await execute(`DELETE FROM loan_allocations WHERE repaymentId IN (SELECT id FROM loan_repayments WHERE loanId IN (${l}))`);
      await execute(`DELETE FROM loan_repayments WHERE loanId IN (${l})`);
      await execute(`DELETE FROM loan_audit_events WHERE loanId IN (${l})`);
      await execute(`DELETE FROM loan_installments WHERE loanId IN (${l})`);
      await execute(`DELETE FROM loans WHERE id IN (${l})`);
    }
    await execute(`DELETE FROM employees WHERE id IN (${list})`);
  }
}

beforeAll(async () => {
  try {
    db = await import("../database/connection");
    const [{ name }] = await db.query<{ name: string }[]>("SELECT DATABASE() AS name");
    if (name !== SHADOW_DB) throw new Error(`refusing to run against ${name}`);
    const [hasTable] = await db.query<{ n: number }[]>(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'loan_recovery_records'",
    );
    if (!Number(hasTable.n)) throw new Error("migration 017 not applied to the shadow database");
    available = true;
  } catch (error) {
    console.warn(`[loan-recovery tests] skipped: ${(error as Error).message}`);
    return;
  }
  svc = await import("../lib/loans/recovery/import-service");
  queries = await import("../lib/loans/recovery/queries");
  reports = await import("../lib/loans/recovery/reports");
  notifications = await import("../lib/loans/recovery/notifications");
  await cleanup();
  const [superAdmin] = await db.query<{ id: number }[]>(
    "SELECT u.id FROM users u JOIN roles r ON r.id = u.roleId WHERE r.code = 'SUPER_ADMIN' ORDER BY u.id LIMIT 1",
  );
  admin = sessionUser(superAdmin.id, "SUPER_ADMIN");
  for (const [i, code] of CODES.entries()) {
    const result = await db.execute(
      `INSERT INTO employees (employeeCode, fullName, fatherName, mobile, currentAddress, locationId, statusCode, updatedAt)
       VALUES (?, ?, 'Test', ?, 'Test address', 1, 'ACTIVE', NOW(3))`,
      [code, `Loan Test ${i + 1}`, `90000000${i + 10}`],
    );
    employeeIds.push(Number(result.insertId));
  }
});

afterAll(async () => {
  await cleanup();
  fs.rmSync(process.env.STORAGE_ROOT!, { recursive: true, force: true });
});

describe("monthly loan recovery import", () => {
  let firstImportId = 0;

  it("previews a file: creates loans for new employees, flags unknown IDs", async (ctx) => {
    if (!available) ctx.skip();
    const buffer = await workbook(HEADERS, [
      [CODES[0], "Loan Test 1", 12000, 1000, 12, new Date(Date.UTC(2026, 9, 5)), 1000, new Date(Date.UTC(2026, 9, 31))],
      [CODES[1], "Loan Test 2", 6000, 1000, 6, new Date(Date.UTC(2026, 9, 5)), 400, new Date(Date.UTC(2026, 9, 31))],
      ["NOPE-9999", "Unknown", 5000, 500, 10, new Date(Date.UTC(2026, 9, 5)), 500, new Date(Date.UTC(2026, 9, 31))],
      [CODES[2], "Loan Test 3", "abc", 1000, 12, new Date(Date.UTC(2026, 9, 5)), 1000, new Date(Date.UTC(2026, 9, 31))],
    ]);
    const preview = await svc.previewImport({ buffer, fileName: "oct.xlsx", year: 2026, month: 10, user: admin });
    firstImportId = Number(preview.id);
    expect(preview.status).toBe("PREVIEWED");
    const byCode = Object.fromEntries(preview.rows.map((r) => [String(r.employeeCode), r]));
    expect(byCode[CODES[0]].status).not.toBe("INVALID");
    expect(byCode[CODES[0]].action).toBe("CREATE_LOAN_AND_RECORD");
    expect(byCode["NOPE-9999"].status).toBe("INVALID");
    expect((byCode["NOPE-9999"].errors as string[]).join(" ")).toMatch(/not found|no employee/i);
    expect(byCode[CODES[2]].status).toBe("INVALID");
    // Nothing is written to the ledger by a preview.
    const [{ n }] = await db.query<{ n: number }[]>("SELECT COUNT(*) AS n FROM loan_recovery_records");
    expect(Number(n)).toBe(0);
  });

  it("commits the preview atomically and records recoveries once", async (ctx) => {
    if (!available) ctx.skip();
    const committed = await svc.commitImport(firstImportId, admin);
    expect(committed.status).toBe("COMMITTED");
    const records = await db.query<{ employeeId: number; totalRecovered: number; status: string; shortfall: number }[]>(
      "SELECT employeeId, totalRecovered, status, shortfall FROM loan_recovery_records WHERE reversedAt IS NULL ORDER BY employeeId",
    );
    expect(records).toHaveLength(2);
    expect(Number(records[0].totalRecovered)).toBe(100000); // paise
    expect(records[0].status).toBe("PAID");
    expect(Number(records[1].totalRecovered)).toBe(40000);
    expect(records[1].status).toBe("PARTIAL");
    expect(Number(records[1].shortfall)).toBe(60000);
    const loans = await db.query<{ principal: number; status: string }[]>(
      `SELECT principal, status FROM loans WHERE employeeId IN (${employeeIds.join(",")}) ORDER BY employeeId`,
    );
    expect(loans.map((l) => Number(l.principal))).toEqual([1200000, 600000]);
    // Employees are matched, never duplicated.
    const [{ n }] = await db.query<{ n: number }[]>(`SELECT COUNT(*) AS n FROM employees WHERE employeeCode IN (?, ?, ?)`, CODES);
    expect(Number(n)).toBe(3);
  });

  it("rejects the exact same file a second time", async (ctx) => {
    if (!available) ctx.skip();
    const buffer = await workbook(HEADERS, [
      [CODES[0], "Loan Test 1", 12000, 1000, 12, new Date(Date.UTC(2026, 9, 5)), 1000, new Date(Date.UTC(2026, 9, 31))],
      [CODES[1], "Loan Test 2", 6000, 1000, 6, new Date(Date.UTC(2026, 9, 5)), 400, new Date(Date.UTC(2026, 9, 31))],
      ["NOPE-9999", "Unknown", 5000, 500, 10, new Date(Date.UTC(2026, 9, 5)), 500, new Date(Date.UTC(2026, 9, 31))],
      [CODES[2], "Loan Test Three (copy)", "abc", 1000, 12, new Date(Date.UTC(2026, 9, 5)), 1000, new Date(Date.UTC(2026, 9, 31))],
    ]);
    // ExcelJS embeds timestamps, so compare by re-reading the stored file bytes instead.
    const [stored] = await db.query<{ storedPath: string }[]>("SELECT storedPath FROM loan_excel_imports WHERE id = ?", [firstImportId]);
    const original = fs.readFileSync(path.resolve(process.env.STORAGE_ROOT!, stored.storedPath));
    await expect(svc.previewImport({ buffer: original, fileName: "oct-again.xlsx", year: 2026, month: 10, user: admin })).rejects.toMatchObject({
      status: 409,
    });
    // A different file for the same month is accepted for preview but the rows are duplicates.
    const preview = await svc.previewImport({ buffer, fileName: "oct-copy.xlsx", year: 2026, month: 10, user: admin });
    const row = preview.rows.find((r) => r.employeeCode === CODES[0])!;
    expect(row.status).toBe("DUPLICATE");
    await svc.discardImport(Number(preview.id), admin);
  });

  it("applies the next month, then the dashboard, profile and reports reflect it", async (ctx) => {
    if (!available) ctx.skip();
    const buffer = await workbook(HEADERS, [
      [CODES[0], "Loan Test 1", 12000, 1000, 12, new Date(Date.UTC(2026, 9, 5)), 1000, new Date(Date.UTC(2026, 10, 30))],
      [CODES[1], "Loan Test 2", 6000, 1000, 6, new Date(Date.UTC(2026, 9, 5)), 1600, new Date(Date.UTC(2026, 10, 30))],
    ]);
    const preview = await svc.previewImport({ buffer, fileName: "nov.xlsx", year: 2026, month: 11, user: admin });
    expect(preview.rows.every((r) => r.status !== "INVALID")).toBe(true);
    await svc.commitImport(Number(preview.id), admin);

    const profile = await queries.employeeLoanProfile(admin, employeeIds[1]);
    const position = profile.loans[0].position;
    expect(position.principalRecovered).toBe(200000);
    expect(position.balance).toBe(400000);

    const dashboard = await queries.dashboardData(admin, { page: 1, pageSize: 20 } as never);
    expect(dashboard.kpis.totalDisbursed).toBeGreaterThanOrEqual(1800000);

    for (const type of Object.keys(reports.REPORT_TYPES) as (keyof typeof reports.REPORT_TYPES)[]) {
      const report = await reports.buildReport(admin, type, { year: 2026, month: 11 } as never);
      expect(report.tables.length).toBeGreaterThan(0);
    }
    const xlsx = await reports.reportToXlsx(await reports.buildReport(admin, "EMPLOYEE", {} as never));
    expect(xlsx.subarray(0, 2).toString()).toBe("PK");
    const pdf = await reports.reportToPdf(await reports.buildReport(admin, "OUTSTANDING", {} as never));
    expect(Buffer.from(pdf).subarray(0, 4).toString()).toBe("%PDF");
  });

  it("enforces location scope on the server", async (ctx) => {
    if (!available) ctx.skip();
    const scoped = {
      ...sessionUser(admin.id, "HR_EXECUTIVE"),
      locationId: 2,
      locationScoped: true,
      scopeLocationIds: [2],
      restricted: true,
    } as SessionUser;
    const dashboard = await queries.dashboardData(scoped, { page: 1, pageSize: 50 } as never);
    expect(dashboard.employees.some((e) => employeeIds.includes(e.employee.id))).toBe(false);
    await expect(queries.employeeLoanProfile(scoped, employeeIds[0])).rejects.toMatchObject({ status: expect.any(Number) });
    const report = await reports.buildReport(scoped, "EMPLOYEE", {} as never);
    expect(report.tables.flatMap((t) => t.rows).some((r) => employeeIds.includes(Number(r._employeeId)))).toBe(false);
  });

  it("records and reverses a manual recovery without double counting", async (ctx) => {
    if (!available) ctx.skip();
    const [loan] = await db.query<{ id: number }[]>("SELECT id FROM loans WHERE employeeId = ? AND status = 'ACTIVE'", [employeeIds[0]]);
    const before = (await queries.employeeLoanProfile(admin, employeeIds[0])).loans[0].position!.balance;
    const input = { loanId: loan.id, total: 50000, principal: null, interest: null, date: "2026-12-01", paymentMode: "CASH", reference: "TEST-RCPT-1", remarks: null };
    const res = await queries.recordManualRecovery(admin, input);
    expect(res.balance).toBe(before - 50000);
    // The same receipt reference can't be posted twice.
    await expect(queries.recordManualRecovery(admin, input)).rejects.toMatchObject({ status: 409 });
    await queries.reverseManualRecovery(admin, res.recordId, "Entered by mistake");
    const after = (await queries.employeeLoanProfile(admin, employeeIds[0])).loans[0].position!.balance;
    expect(after).toBe(before);
  });

  it("refuses to reverse an older import while a later one depends on it, then reverses newest-first", async (ctx) => {
    if (!available) ctx.skip();
    await expect(svc.reverseImport(firstImportId, admin, "Testing out-of-order reversal")).rejects.toMatchObject({ status: 409 });
    const [latest] = await db.query<{ id: number }[]>("SELECT id FROM loan_excel_imports WHERE status = 'COMMITTED' ORDER BY id DESC LIMIT 1");
    await svc.reverseImport(latest.id, admin, "Wrong November file");
    await svc.reverseImport(firstImportId, admin, "Wrong October file");
    const [{ live }] = await db.query<{ live: number }[]>("SELECT COUNT(*) AS live FROM loan_recovery_records WHERE reversedAt IS NULL");
    expect(Number(live)).toBe(0);
    const loans = await db.query<{ status: string }[]>(`SELECT status FROM loans WHERE employeeId IN (${employeeIds.join(",")})`);
    expect(loans.every((l) => l.status === "CANCELLED")).toBe(true);
    // The reversed month can be imported again.
    const [stored] = await db.query<{ storedPath: string }[]>("SELECT storedPath FROM loan_excel_imports WHERE id = ?", [firstImportId]);
    const original = fs.readFileSync(path.resolve(process.env.STORAGE_ROOT!, stored.storedPath));
    const again = await svc.previewImport({ buffer: original, fileName: "oct.xlsx", year: 2026, month: 10, user: admin });
    expect(again.status).toBe("PREVIEWED");
    await svc.discardImport(Number(again.id), admin);
  });

  it("produces notifications for admins from real events", async (ctx) => {
    if (!available) ctx.skip();
    const [{ n }] = await db.query<{ n: number }[]>("SELECT COUNT(*) AS n FROM loan_notifications WHERE recipientUserId = ?", [admin.id]);
    expect(Number(n)).toBeGreaterThan(0);
    expect(typeof notifications.runLoanAlertScan).toBe("function");
  });
});
