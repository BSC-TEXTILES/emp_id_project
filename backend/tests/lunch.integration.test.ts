/**
 * End-to-end tests for Lunch Amount Management over HTTP.
 *
 * Shadow database only: the test process is pinned to bsc_hrms_shadow and
 * refuses to run unless the server answers from the same database (checked
 * with a synthetic employee created here). Start the server with
 *   DB_NAME=bsc_hrms_shadow PORT=3000 node .next/standalone/server.js
 * and run
 *   DB_NAME=bsc_hrms_shadow npx vitest run backend/tests/lunch.integration.test.ts
 *
 * Everything the suite creates (employees, users, lunch rows, imports, stored
 * files, settings changes) is removed or restored afterwards.
 */
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const SHADOW_DB = "bsc_hrms_shadow";
process.env.DB_NAME = SHADOW_DB;

const BASE = process.env.BSC_TEST_BASE_URL || "http://127.0.0.1:3000";
const PASSWORD = "LunchTest#2026a";
const TAG = `lnt${Date.now().toString(36)}`;
const CODE = (n: number) => `${TAG}E${n}`.toUpperCase();
const email = (n: string) => `${TAG}.${n}@example.test`;

type Db = typeof import("../database/connection");
let conn: Db;
let db: typeof import("../lib/db").db;
let ready = false;

class Client {
  cookie = "";
  ip = `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;
  async request(p: string, init: RequestInit & { json?: unknown } = {}) {
    const headers = new Headers(init.headers);
    headers.set("x-requested-with", "bsc-hrms");
    headers.set("x-forwarded-for", this.ip);
    if (this.cookie) headers.set("cookie", this.cookie);
    if (init.json !== undefined) headers.set("content-type", "application/json");
    const res = await fetch(`${BASE}${p}`, { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body, redirect: "manual" });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const [name, value] = pair.split("=");
      if (name === "bsc_session") this.cookie = `bsc_session=${value}`;
    }
    return res;
  }
  get = (p: string) => this.request(p);
  post = (p: string, json?: unknown) => this.request(p, { method: "POST", json });
  put = (p: string, json?: unknown) => this.request(p, { method: "PUT", json });
  del = (p: string, json?: unknown) => this.request(p, { method: "DELETE", json });
  upload(fileName: string, bytes: Buffer, fields: Record<string, string> = {}) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)]), fileName);
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return this.request("/api/lunch/imports", { method: "POST", body: form });
  }
}

async function login(address: string, password = PASSWORD) {
  const c = new Client();
  const res = await c.post("/api/auth/login", { email: address, password });
  expect(res.status, `login ${address}`).toBe(200);
  return c;
}

/** A page is denied by a 307 or, when the layout has already streamed, by an in-page redirect to the denied view. */
async function expectDenied(c: Client, p: string) {
  const res = await c.get(p);
  if (res.status === 307) {
    expect(res.headers.get("location") ?? "", p).toMatch(/denied=1|\/login|no-access|\/dashboard|\/employee/);
    return;
  }
  expect(res.status, p).toBe(200);
  const html = await res.text();
  expect(html, p).toContain("/dashboard?denied=1");
  expect(html, p).not.toContain("Validation rules");
}

async function xlsx(rows: (string | number | null)[][], sheet = "Lunch"): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const csv = (rows: (string | number | null)[][]) => Buffer.from(rows.map((r) => r.map((c) => (c === null ? "" : `"${String(c).replace(/"/g, '""')}"`)).join(",")).join("\r\n"), "utf8");

// --- minimal BIFF8 (.xls) writer: shared strings and numbers in a compound file ---
function rec(type: number, data: Buffer) {
  const h = Buffer.alloc(4);
  h.writeUInt16LE(type, 0);
  h.writeUInt16LE(data.length, 2);
  return Buffer.concat([h, data]);
}
const u16 = (...v: number[]) => {
  const b = Buffer.alloc(v.length * 2);
  v.forEach((x, i) => b.writeUInt16LE(x, i * 2));
  return b;
};
const u32 = (v: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0, 0);
  return b;
};
const f64 = (v: number) => {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(v, 0);
  return b;
};
function xls(rows: (string | number | null)[][]): Buffer {
  const strings: string[] = [];
  const idx = (s: string) => {
    let i = strings.indexOf(s);
    if (i < 0) i = strings.push(s) - 1;
    return i;
  };
  const cells: Buffer[] = [];
  rows.forEach((r, ri) =>
    r.forEach((v, ci) => {
      if (v === null || v === "") return;
      if (typeof v === "number") cells.push(rec(0x0203, Buffer.concat([u16(ri, ci, 15), f64(v)])));
      else cells.push(rec(0x00fd, Buffer.concat([u16(ri, ci, 15), u32(idx(v))])));
    }),
  );
  const bof = (dt: number) => rec(0x0809, Buffer.concat([u16(0x0600, dt, 0x0dbb, 0x07cc), u32(0), u32(0x0206)]));
  const eof = rec(0x000a, Buffer.alloc(0));
  const xfs = Array.from({ length: 16 }, () => rec(0x00e0, Buffer.concat([u16(0, 0), Buffer.alloc(16)])));
  const sst = rec(0x00fc, Buffer.concat([u32(strings.length), u32(strings.length), ...strings.map((s) => Buffer.concat([u16(s.length), Buffer.from([0]), Buffer.from(s, "latin1")]))]));
  const sheet = Buffer.concat([bof(0x0010), ...cells, eof]);
  const name = "Lunch";
  const globals = (offset: number) =>
    Buffer.concat([bof(0x0005), rec(0x0022, u16(0)), ...xfs, rec(0x0085, Buffer.concat([u32(offset), Buffer.from([0, 0, name.length, 0]), Buffer.from(name, "latin1")])), sst, eof]);
  let stream = Buffer.concat([globals(globals(0).length), sheet]);
  if (stream.length < 4096) stream = Buffer.concat([stream, Buffer.alloc(4096 - stream.length)]);
  const S = 512;
  const n = Math.ceil(stream.length / S);
  if (n > 120) throw new Error("test .xls too large");
  const header = Buffer.alloc(S);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(header, 0);
  header.writeUInt16LE(0x3e, 0x18);
  header.writeUInt16LE(3, 0x1a);
  header.writeUInt16LE(0xfffe, 0x1c);
  header.writeUInt16LE(9, 0x1e);
  header.writeUInt16LE(6, 0x20);
  header.writeUInt32LE(1, 0x2c);
  header.writeUInt32LE(1, 0x30);
  header.writeUInt32LE(4096, 0x38);
  header.writeUInt32LE(0xfffffffe, 0x3c);
  header.writeUInt32LE(0, 0x40);
  header.writeUInt32LE(0xfffffffe, 0x44);
  header.writeUInt32LE(0, 0x48);
  for (let i = 0; i < 109; i++) header.writeUInt32LE(i === 0 ? 0 : 0xffffffff, 0x4c + i * 4);
  const fat = Buffer.alloc(S, 0xff);
  fat.writeUInt32LE(0xfffffffd, 0);
  fat.writeUInt32LE(0xfffffffe, 4);
  for (let i = 0; i < n; i++) fat.writeUInt32LE(i === n - 1 ? 0xfffffffe : 3 + i, (2 + i) * 4);
  const dir = Buffer.alloc(S);
  const entry = (i: number, nm: string, type: number, start: number, size: number) => {
    const o = i * 128;
    dir.write(nm, o, "utf16le");
    dir.writeUInt16LE((nm.length + 1) * 2, o + 64);
    dir[o + 66] = type;
    dir.writeUInt32LE(0xffffffff, o + 68);
    dir.writeUInt32LE(0xffffffff, o + 72);
    dir.writeUInt32LE(type === 5 ? 1 : 0xffffffff, o + 76);
    dir.writeUInt32LE(start, o + 116);
    dir.writeUInt32LE(size, o + 120);
  };
  entry(0, "Root Entry", 5, 0xfffffffe, 0);
  entry(1, "Workbook", 2, 2, stream.length);
  const body = Buffer.alloc(n * S);
  stream.copy(body);
  return Buffer.concat([header, fat, dir, body]);
}

let admin: Client;
let hr: Client;
let hrExec: Client;
let adm: Client;
let other: Client;
let hrBel: Client;
const ids = { bel: 0, dav: 0, emp: [] as number[], users: [] as number[] };
const importIds = new Set<number>();
let savedSettings: { key: string; value: string; updatedById: number | null }[] = [];

type Detail = {
  import: { id: number; status: string; insertedRows: number; updatedRows: number; skippedRows: number; rejectedRows: number; fileName: string };
  counts: { total: number; valid: number; invalid: number; duplicate: number; newRecords: number; existing: number; toUpdate: number; unchanged: number };
  problems: string[];
  mapping: { current: Record<string, string>; headers: string[] };
  rows: { rowNumber: number; status: string; errors: string[]; warnings: string[]; outcome: string | null; recordId: number | null }[];
};

async function preview(c: Client, name: string, bytes: Buffer, fields: Record<string, string> = {}) {
  const res = await c.upload(`${TAG}-${name}`, bytes, fields);
  const body = await res.json();
  if (res.status === 201) importIds.add((body as Detail).import.id);
  return { status: res.status, body: body as Detail & { error?: string } };
}

const HEAD = ["Employee ID", "Employee Name", "Location", "Month", "Year", "Lunch Amount", "Eligible Days", "Amount Paid", "Remarks"];

beforeAll(async () => {
  conn = await import("../database/connection");
  db = (await import("../lib/db")).db;
  const [{ db: dbName }] = await conn.query<{ db: string }[]>("SELECT DATABASE() AS db");
  if (dbName !== SHADOW_DB) throw new Error(`Refusing to run: test process is on ${dbName}, not ${SHADOW_DB}`);
  admin = new Client();
  const res = await admin.post("/api/auth/login", { email: "admin@bsctextiles.com", password: "Admin@12345" });
  if (res.status !== 200) throw new Error(`Seeded super admin login failed on ${BASE}; start the server on ${SHADOW_DB}`);

  const locs = await conn.query<{ id: number; code: string }[]>("SELECT id, code FROM locations WHERE code IN ('BEL','DAV')");
  ids.bel = locs.find((l) => l.code === "BEL")!.id;
  ids.dav = locs.find((l) => l.code === "DAV")!.id;
  for (const [n, loc, name] of [
    [1, ids.bel, "Lunch Test Asha"],
    [2, ids.bel, "Lunch Test Bharat"],
    [3, ids.dav, "Lunch Test Chandra"],
  ] as const) {
    const e = await db.employee.create({ data: { employeeCode: CODE(n), fullName: name, fatherName: "Test", mobile: "9000000000", currentAddress: "Test", locationId: loc } });
    ids.emp.push(e.id);
  }

  // The server must answer from the same database as this process.
  const probe = await (await admin.get(`/api/lunch/employees?q=${CODE(1)}`)).json();
  if (!probe.employees?.some((e: { id: number }) => e.id === ids.emp[0])) {
    throw new Error(`Refusing to run: the server at ${BASE} is not using ${SHADOW_DB}`);
  }

  savedSettings = await conn.query("SELECT `key`, `value`, updatedById FROM lunch_settings");
  const roles = await conn.query<{ id: number; code: string }[]>("SELECT id, code FROM roles WHERE code IN ('HR_ADMIN','HR_EXECUTIVE','ADMIN','STORE_MANAGER')");
  const role = (code: string) => roles.find((r) => r.code === code)!.id;
  for (const [n, code, locationId] of [
    ["hr", "HR_ADMIN", null],
    ["hrexec", "HR_EXECUTIVE", ids.bel],
    ["admin", "ADMIN", null],
    ["other", "STORE_MANAGER", ids.bel],
    ["hrbel", "HR_ADMIN", ids.bel],
  ] as const) {
    const r = await admin.post("/api/users", { name: `Lunch ${n}`, email: email(n), password: PASSWORD, roleId: role(code), locationId, status: "ACTIVE" });
    expect(r.status, `create ${n}`).toBe(201);
    ids.users.push((await r.json()).id);
  }
  hr = await login(email("hr"));
  hrExec = await login(email("hrexec"));
  adm = await login(email("admin"));
  other = await login(email("other"));
  hrBel = await login(email("hrbel"));
  ready = true;
}, 120_000);

afterAll(async () => {
  if (!conn) return;
  try {
    const emp = ids.emp.length ? ids.emp : [0];
    const imps = await conn.query<{ id: number; storedPath: string | null }[]>("SELECT id, storedPath FROM lunch_imports WHERE fileName LIKE ? OR id IN (?)", [`${TAG}%`, [...importIds, 0]]);
    const impIds = [...imps.map((i) => i.id), 0];
    await conn.execute("DELETE FROM lunch_audit_logs WHERE employeeId IN (?) OR importId IN (?) OR recordId IN (SELECT id FROM lunch_records WHERE employeeId IN (?))", [emp, impIds, emp]);
    await conn.execute("DELETE FROM lunch_records WHERE employeeId IN (?)", [emp]);
    await conn.execute("DELETE FROM lunch_import_rows WHERE importId IN (?)", [impIds]);
    await conn.execute("DELETE FROM lunch_imports WHERE id IN (?)", [impIds]);
    const root = process.env.STORAGE_ROOT;
    for (const i of imps) {
      if (root && i.storedPath) fs.rmSync(path.join(root, i.storedPath), { force: true });
    }
    if (ready) {
      await conn.execute("DELETE FROM lunch_audit_logs WHERE action = 'SETTINGS_UPDATED' AND actorId IN (?)", [[...ids.users, 0]]);
      await conn.execute("DELETE FROM lunch_settings");
      for (const s of savedSettings) await conn.execute("INSERT INTO lunch_settings (`key`, `value`, updatedById) VALUES (?,?,?)", [s.key, s.value, s.updatedById]);
    }
    const users = await db.user.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    await db.auditLog.updateMany({ where: { actorId: { in: userIds } }, data: { actorId: null } });
    await db.session.deleteMany({ where: { userId: { in: userIds } } });
    await db.loginActivity.deleteMany({ where: { userId: { in: userIds } } });
    await db.user.deleteMany({ where: { email: { startsWith: TAG } } });
    await db.employee.deleteMany({ where: { id: { in: ids.emp } } });
  } finally {
    await conn.closePool();
  }
}, 120_000);

describe("access control", () => {
  it("blocks other roles from every lunch page, API and file", async () => {
    for (const denied of [other, hrExec]) {
      for (const p of ["/api/lunch/meta", "/api/lunch/dashboard", "/api/lunch/records", "/api/lunch/imports", "/api/lunch/reports?type=monthly", "/api/lunch/settings", "/api/lunch/employees?q=a"]) {
        expect((await denied.get(p)).status, p).toBe(403);
      }
      expect((await denied.get("/api/lunch/reports?type=complete&format=xlsx")).status).toBe(403);
      expect((await denied.get("/api/lunch/imports?template=1")).status).toBe(403);
      expect((await denied.post("/api/lunch/records", { employeeId: ids.emp[0], periodYear: 2026, periodMonth: 10, lunchAmount: 1 })).status).toBe(403);
      expect((await denied.upload("x.csv", csv([HEAD]))).status).toBe(403);
      for (const p of ["/dashboard/lunch-amount", "/dashboard/lunch-amount/records", "/dashboard/lunch-amount/new", "/dashboard/lunch-amount/import", "/dashboard/lunch-amount/import/history", "/dashboard/lunch-amount/settings", "/dashboard/lunch-amount/audit", "/dashboard/lunch-amount/export", "/dashboard/lunch-amount/reports/monthly"]) {
        await expectDenied(denied, p);
      }
    }
  });

  it("gives HR view, add, edit, import and export but not settings, audit or delete", async () => {
    const meta = await (await hr.get("/api/lunch/meta")).json();
    expect(meta.permissions).toMatchObject({ view: true, create: true, edit: true, import: true, export: true, delete: false, settings: false });
    expect((await hr.put("/api/lunch/settings", { maxEligibleDays: 30 })).status).toBe(403);
    expect((await hr.get("/api/lunch/audit")).status).toBe(403);
    expect((await hr.get("/dashboard/lunch-amount")).status).toBe(200);
    expect((await hr.get("/dashboard/lunch-amount/import")).status).toBe(200);
    await expectDenied(hr, "/dashboard/lunch-amount/settings");
    await expectDenied(hr, "/dashboard/lunch-amount/audit");
  });

  it("gives Admin full access including settings and the audit trail", async () => {
    const meta = await (await adm.get("/api/lunch/meta")).json();
    expect(Object.values(meta.permissions).every(Boolean)).toBe(true);
    expect((await adm.get("/api/lunch/audit")).status).toBe(200);
    expect((await adm.get("/dashboard/lunch-amount/settings")).status).toBe(200);
    expect((await adm.get("/dashboard/lunch-amount/audit")).status).toBe(200);
  });

  it("rejects requests without the CSRF header", async () => {
    const res = await fetch(`${BASE}/api/lunch/records`, { method: "POST", headers: { cookie: hr.cookie, "content-type": "application/json" }, body: "{}" });
    expect(res.status).toBe(403);
  });
});

let manualId = 0;

describe("manual records", () => {
  it("adds a record and refuses a second one for the same month", async () => {
    const res = await hr.post("/api/lunch/records", { employeeId: ids.emp[0], periodYear: 2026, periodMonth: 10, lunchAmount: 1500, eligibleDays: 20, amountPaid: 1000, remarks: "first" });
    expect(res.status).toBe(201);
    const { record } = await res.json();
    manualId = record.id;
    expect(record).toMatchObject({ employeeCode: CODE(1), lunchAmount: 150000, amountPaid: 100000, remainingAmount: 50000, status: "PARTIAL", source: "MANUAL", locationId: ids.bel });

    const dup = await hr.post("/api/lunch/records", { employeeId: ids.emp[0], periodYear: 2026, periodMonth: 10, lunchAmount: 99 });
    expect(dup.status).toBe(409);
    expect((await dup.json()).details.existingId).toBe(manualId);
  });

  it("validates amounts, days and dates with field errors", async () => {
    const res = await hr.post("/api/lunch/records", { employeeId: ids.emp[1], periodYear: 2026, periodMonth: 2, lunchAmount: 100, amountPaid: 200, eligibleDays: 30, recordDate: "2099-01-01" });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(Object.keys(body.details.fieldErrors).sort()).toEqual(["amountPaid", "eligibleDays", "recordDate"]);
    expect((await hr.post("/api/lunch/records", { employeeId: ids.emp[1], periodYear: 2026, periodMonth: 10, lunchAmount: -5 })).status).toBe(422);
    expect((await hr.post("/api/lunch/records", { employeeId: 99999999, periodYear: 2026, periodMonth: 10, lunchAmount: 5 })).status).toBe(422);
  });

  it("edits with an optimistic version check and keeps the history", async () => {
    const detail = await (await hr.get(`/api/lunch/records/${manualId}`)).json();
    const base = { employeeId: ids.emp[0], periodYear: 2026, periodMonth: 10, lunchAmount: 1600, eligibleDays: 20, amountPaid: 1600, remarks: "corrected" };
    const ok = await hr.put(`/api/lunch/records/${manualId}`, { ...base, version: detail.record.version });
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.changedFields.sort()).toEqual(["amountPaid", "lunchAmount", "remarks", "status"]);
    expect(body.record.status).toBe("PAID");
    const stale = await hr.put(`/api/lunch/records/${manualId}`, { ...base, lunchAmount: 1, version: detail.record.version });
    expect(stale.status).toBe(409);
    const after = await (await hr.get(`/api/lunch/records/${manualId}`)).json();
    expect(after.record.lunchAmount).toBe(160000);
    expect(after.history.map((h: { action: string }) => h.action)).toEqual(["UPDATED", "CREATED"]);
  });

  it("HR cannot delete; Admin deletes softly with a reason and history", async () => {
    const tmp = await (await hr.post("/api/lunch/records", { employeeId: ids.emp[1], periodYear: 2026, periodMonth: 9, lunchAmount: 300 })).json();
    expect((await hr.del(`/api/lunch/records/${tmp.record.id}`, { reason: "mistake" })).status).toBe(403);
    expect((await adm.del(`/api/lunch/records/${tmp.record.id}`, {})).status).toBe(422);
    expect((await adm.del(`/api/lunch/records/${tmp.record.id}`, { reason: "Entered twice" })).status).toBe(200);
    const [row] = await conn.query<{ deletedAt: Date | null; deleteReason: string }[]>("SELECT deletedAt, deleteReason FROM lunch_records WHERE id = ?", [tmp.record.id]);
    expect(row.deletedAt).not.toBeNull();
    expect(row.deleteReason).toBe("Entered twice");
    const list = await (await hr.get(`/api/lunch/records?q=${CODE(2)}`)).json();
    expect(list.records.some((r: { id: number }) => r.id === tmp.record.id)).toBe(false);
    const audit = await (await adm.get(`/api/lunch/audit?q=${CODE(2)}`)).json();
    expect(audit.entries.some((e: { action: string; reason: string }) => e.action === "DELETED" && e.reason === "Entered twice")).toBe(true);
    // The month is free again after a delete.
    expect((await hr.post("/api/lunch/records", { employeeId: ids.emp[1], periodYear: 2026, periodMonth: 9, lunchAmount: 300 })).status).toBe(201);
  });
});

describe("Excel import", () => {
  let firstImport: Detail;
  let fileBytes: Buffer;

  it("previews a sheet with valid, invalid, duplicate and existing rows, with row numbers and reasons", async () => {
    fileBytes = await xlsx([
      ["Lunch amount for October 2026"],
      [],
      HEAD,
      [CODE(1), "Lunch Test Asha", "BEL", "Oct", 2026, 1700, 21, 1700, "changed"], // existing record, new values
      [CODE(2), "Lunch Test Bharat", "Belagavi", "October", 2026, "1,200.50", 20, null, null], // valid
      [CODE(3), "Lunch Test Chandra", "DAV", 10, 2026, 900, 18, 900, null], // valid
      [CODE(3), "Lunch Test Chandra", "DAV", 10, 2026, 900, 18, 900, null], // duplicate in file
      ["NOPE-404", "Nobody", "BEL", 10, 2026, 500, 10, null, null], // unknown employee
      [CODE(2), "Someone Else Entirely", "BEL", 11, 2026, 400, 10, null, null], // name mismatch
      [CODE(1), "Lunch Test Asha", "BEL", 13, 2026, 400, 10, null, null], // bad month
      [CODE(2), "Lunch Test Bharat", "BEL", 8, 2026, "abc", 10, null, null], // non-numeric amount
      [null, null, null, null, null, null, null, null, null], // empty row
      [CODE(2), "Lunch Test Bharat", "Mars", 7, 2026, 100, 5, null, null], // unknown location
      [CODE(2), "Lunch Test Bharat", "BEL", 6, 2026, null, 5, null, null], // missing amount
    ]);
    const { status, body } = await preview(hr, "october.xlsx", fileBytes);
    expect(status).toBe(201);
    expect(body.problems).toEqual([]);
    // "valid" includes rows matching a saved record; "duplicate" counts in-file repeats plus those matches.
    expect(body.counts).toMatchObject({ total: 10, valid: 3, invalid: 6, duplicate: 2, newRecords: 2, existing: 1, toUpdate: 1 });
    const byRow = new Map(body.rows.map((r) => [r.rowNumber, r]));
    expect(byRow.get(4)!.status).toBe("EXISTING");
    expect(byRow.get(5)!.status).toBe("VALID");
    expect(byRow.get(7)!.status).toBe("DUPLICATE");
    for (const n of [8, 9, 10, 11, 13, 14]) {
      expect(byRow.get(n)!.status, `row ${n}`).toBe("INVALID");
      expect(byRow.get(n)!.errors.length, `row ${n} reason`).toBeGreaterThan(0);
    }
    expect(byRow.has(12)).toBe(false); // empty row ignored
    firstImport = body;
    const invalid = await (await hr.get(`/api/lunch/imports/${body.import.id}?category=invalid`)).json();
    expect(invalid.rows).toHaveLength(6);
  });

  it("does not save anything until confirmed, and asks what to do with existing records", async () => {
    const [{ n }] = await conn.query<{ n: number }[]>("SELECT COUNT(*) n FROM lunch_records WHERE employeeId IN (?) AND deletedAt IS NULL", [ids.emp]);
    expect(Number(n)).toBe(2); // the two manual records only
    const res = await hr.post(`/api/lunch/imports/${firstImport.import.id}`, { action: "commit" });
    expect(res.status).toBe(422);
  });

  it("lets the user correct a row and check it again", async () => {
    // The form sends every field of the row; the correction replaces the row's input.
    const values = { employeeCode: CODE(2), employeeName: "Lunch Test Bharat", location: "BEL", month: "8", year: "2026", lunchAmount: "800", eligibleDays: "10", amountPaid: null, recordDate: null, remarks: null };
    const res = await hr.post(`/api/lunch/imports/${firstImport.import.id}`, { action: "editRow", rowNumber: 11, values });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.row.status).toBe("VALID");
    expect(body.detail.counts.newRecords).toBe(3);
  });

  it("commits in one transaction, skipping existing records", async () => {
    const res = await hr.post(`/api/lunch/imports/${firstImport.import.id}`, { action: "commit", duplicateMode: "SKIP" });
    expect(res.status).toBe(200);
    const body: Detail = await res.json();
    expect(body.import).toMatchObject({ status: "COMMITTED", insertedRows: 3, updatedRows: 0, skippedRows: 2, rejectedRows: 5 });
    const rows = await conn.query<{ employeeId: number; periodMonth: number; lunchAmount: number; source: string; importId: number }[]>(
      "SELECT employeeId, periodMonth, lunchAmount, source, importId FROM lunch_records WHERE importId = ? ORDER BY employeeId, periodMonth",
      [firstImport.import.id],
    );
    expect(rows.map((r) => [r.employeeId, r.periodMonth, Number(r.lunchAmount)])).toEqual([
      [ids.emp[1], 8, 80000],
      [ids.emp[1], 10, 120050],
      [ids.emp[2], 10, 90000],
    ]);
    const [existing] = await conn.query<{ lunchAmount: number }[]>("SELECT lunchAmount FROM lunch_records WHERE id = ?", [manualId]);
    expect(Number(existing.lunchAmount)).toBe(160000); // skipped, not overwritten
    expect((await hr.post(`/api/lunch/imports/${firstImport.import.id}`, { action: "commit", duplicateMode: "SKIP" })).status).toBe(409);
  });

  it("keeps the upload in history with its original file and an error report", async () => {
    const list = await (await hr.get(`/api/lunch/imports?q=${TAG}`)).json();
    expect(list.imports.some((i: { id: number; status: string }) => i.id === firstImport.import.id && i.status === "COMMITTED")).toBe(true);
    const original = Buffer.from(await (await hr.get(`/api/lunch/imports/${firstImport.import.id}?file=1`)).arrayBuffer());
    expect(original.equals(fileBytes)).toBe(true);
    const report = await hr.get(`/api/lunch/imports/${firstImport.import.id}?errors=1`);
    expect(report.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await report.arrayBuffer()) as never);
    const text = JSON.stringify(wb.worksheets[0].getSheetValues());
    expect(text).toContain("NOPE-404");
    expect((await other.get(`/api/lunch/imports/${firstImport.import.id}?file=1`)).status).toBe(403);
  });

  it("updates matching records only when the user chooses to, with history", async () => {
    const { body } = await preview(hr, "october-update.csv", csv([HEAD, [CODE(1), "Lunch Test Asha", "BEL", "Oct", 2026, 1750, 21, 1000, "via csv"]]));
    expect(body.counts).toMatchObject({ total: 1, existing: 1, toUpdate: 1 });
    const res = await hr.post(`/api/lunch/imports/${body.import.id}`, { action: "commit", duplicateMode: "UPDATE" });
    expect(res.status).toBe(200);
    expect((await res.json()).import.updatedRows).toBe(1);
    const detail = await (await hr.get(`/api/lunch/records/${manualId}`)).json();
    expect(detail.record).toMatchObject({ lunchAmount: 175000, amountPaid: 100000, status: "PARTIAL", remarks: "via csv" });
    expect(detail.history[0]).toMatchObject({ action: "UPDATED", importId: body.import.id });
  });

  it("reads .xls workbooks", async () => {
    const { status, body } = await preview(hr, "legacy.xls", xls([HEAD, [CODE(3), "Lunch Test Chandra", "DAV", 9, 2026, 650, 15, 650, "xls"]]));
    expect(status).toBe(201);
    expect(body.counts).toMatchObject({ total: 1, newRecords: 1 });
    expect((await hr.post(`/api/lunch/imports/${body.import.id}`, { action: "discard" })).status).toBe(200);
  });

  it("reports missing required columns and lets the user map them", async () => {
    const { body } = await preview(hr, "nocode.xlsx", await xlsx([["Staff Number X", "Amt Value"], [CODE(2), 444]]), { year: "2026", month: "5" });
    expect(body.problems.length).toBeGreaterThan(0);
    expect((await hr.post(`/api/lunch/imports/${body.import.id}`, { action: "commit", duplicateMode: "SKIP" })).status).toBe(422);
    const res = await hr.post(`/api/lunch/imports/${body.import.id}`, { action: "remap", mapping: { employeeCode: "Staff Number X", lunchAmount: "Amt Value" }, year: 2026, month: 5 });
    expect(res.status).toBe(200);
    const fixed: Detail = await res.json();
    expect(fixed.problems).toEqual([]);
    expect(fixed.counts).toMatchObject({ total: 1, newRecords: 1 });
    const done = await hr.post(`/api/lunch/imports/${fixed.import.id}`, { action: "discard" });
    expect((await done.json()).import.status).toBe("DISCARDED");
  });

  it("rejects wrong file types, disguised files, empty and oversized files", async () => {
    expect((await hr.upload("notes.txt", Buffer.from("hello"))).status).toBe(422);
    expect((await hr.upload("fake.xlsx", csv([HEAD]))).status).toBe(422);
    expect((await hr.upload("empty.csv", Buffer.alloc(0))).status).toBe(422);
    expect((await hr.upload("huge.csv", Buffer.alloc(10 * 1024 * 1024 + 10, 0x41))).status).toBe(413);
    const noRows = await preview(hr, "headers-only.xlsx", await xlsx([HEAD]));
    expect(noRows.status === 422 || noRows.body.counts?.total === 0).toBe(true);
  });

  it("handles a large sheet and enforces the row limit", async () => {
    const rows: (string | number | null)[][] = [HEAD];
    for (let i = 0; i < 3000; i++) rows.push([`${TAG}X${i}`.toUpperCase(), "Bulk", "BEL", 10, 2026, 100, 5, null, null]);
    const started = Date.now();
    const big = await preview(hr, "big.xlsx", await xlsx(rows));
    expect(big.status).toBe(201);
    expect(big.body.counts).toMatchObject({ total: 3000, invalid: 3000 });
    expect(Date.now() - started).toBeLessThan(60_000);
    await hr.post(`/api/lunch/imports/${big.body.import.id}`, { action: "discard" });
    for (let i = 3000; i < 5001; i++) rows.push([`${TAG}X${i}`.toUpperCase(), "Bulk", "BEL", 10, 2026, 100, 5, null, null]);
    const over = await preview(hr, "over.csv", csv(rows));
    expect(over.status).toBe(422);
    expect(over.body.error).toMatch(/limit/);
  }, 180_000);

  it("refuses to commit a stale preview and saves nothing from it", async () => {
    const { body } = await preview(hr, "stale.csv", csv([HEAD, [CODE(3), "Lunch Test Chandra", "DAV", 4, 2026, 500, 10, null, null], [CODE(2), "Lunch Test Bharat", "BEL", 4, 2026, 510, 10, null, null]]));
    expect(body.counts.newRecords).toBe(2);
    // Someone adds one of the same records before the import is confirmed.
    expect((await adm.post("/api/lunch/records", { employeeId: ids.emp[2], periodYear: 2026, periodMonth: 4, lunchAmount: 999 })).status).toBe(201);
    const res = await hr.post(`/api/lunch/imports/${body.import.id}`, { action: "commit", duplicateMode: "SKIP" });
    expect(res.status).toBe(409);
    const [{ n }] = await conn.query<{ n: number }[]>("SELECT COUNT(*) n FROM lunch_records WHERE importId = ?", [body.import.id]);
    expect(Number(n)).toBe(0);
    const refreshed: Detail = await (await hr.get(`/api/lunch/imports/${body.import.id}`)).json();
    expect(refreshed.counts).toMatchObject({ newRecords: 1, existing: 1 });
    const ok = await hr.post(`/api/lunch/imports/${body.import.id}`, { action: "commit", duplicateMode: "SKIP" });
    expect(ok.status).toBe(200);
    expect((await ok.json()).import).toMatchObject({ insertedRows: 1, skippedRows: 1 });
  });
});

describe("reports, filters and exports", () => {
  async function dbTotals(where: string, params: unknown[]) {
    const [r] = await conn.query<{ n: number; amount: string | null; paid: string | null }[]>(
      `SELECT COUNT(*) n, SUM(lunchAmount) amount, SUM(amountPaid) paid FROM lunch_records WHERE deletedAt IS NULL AND employeeId IN (?) ${where}`,
      [ids.emp, ...params],
    );
    return { records: Number(r.n), lunchAmount: Number(r.amount ?? 0), amountPaid: Number(r.paid ?? 0) };
  }

  it("monthly totals match the database for the applied filters", async () => {
    const q = encodeURIComponent(TAG);
    const report = await (await adm.get(`/api/lunch/reports?type=monthly&q=${q}`)).json();
    const expected = await dbTotals("", []);
    expect(report.totals).toMatchObject(expected);
    const oct = report.rows.find((r: { key: string }) => r.key === "2026-10");
    expect(oct).toMatchObject(await dbTotals("AND periodYear = 2026 AND periodMonth = 10", []));
    const filtered = await (await adm.get(`/api/lunch/records?q=${q}&year=2026&month=10`)).json();
    expect(filtered.totals).toMatchObject(await dbTotals("AND periodYear = 2026 AND periodMonth = 10", []));
  });

  it("location and employee reports add up to the same total", async () => {
    const q = encodeURIComponent(TAG);
    const loc = await (await adm.get(`/api/lunch/reports?type=location&q=${q}`)).json();
    const emp = await (await adm.get(`/api/lunch/reports?type=employee&q=${q}`)).json();
    const sum = (rows: { lunchAmount: number }[]) => rows.reduce((s, r) => s + r.lunchAmount, 0);
    expect(sum(loc.rows)).toBe(loc.totals.lunchAmount);
    expect(sum(emp.rows)).toBe(emp.totals.lunchAmount);
    expect(emp.totals.lunchAmount).toBe((await dbTotals("", [])).lunchAmount);
    const davOnly = await (await adm.get(`/api/lunch/reports?type=location&q=${q}&locationId=${ids.dav}`)).json();
    expect(davOnly.rows.map((r: { key: string }) => r.key)).toEqual([String(ids.dav)]);
  });

  it("date presets and custom ranges filter by record date and validate input", async () => {
    const today = await (await adm.get(`/api/lunch/records?q=${TAG}&preset=today`)).json();
    expect(today.total).toBeGreaterThan(0); // everything above was recorded today
    const old = await (await adm.get(`/api/lunch/records?q=${TAG}&preset=custom&from=2020-01-01&to=2020-01-31`)).json();
    expect(old.total).toBe(0);
    expect((await adm.get(`/api/lunch/records?preset=custom&from=2026-02-01&to=2026-01-01`)).status).toBe(422);
    expect((await adm.get(`/api/lunch/records?preset=custom&from=2026-02-01`)).status).toBe(422);
    expect((await adm.get(`/api/lunch/records?preset=nonsense`)).status).toBe(422);
  });

  it("exports Excel and PDF with names and IDs, only for users allowed to export", async () => {
    const x = await hr.get(`/api/lunch/reports?type=complete&format=xlsx&q=${TAG}`);
    expect(x.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await x.arrayBuffer()) as never);
    const text = JSON.stringify(wb.worksheets[0].getSheetValues());
    expect(text).toContain(CODE(1));
    expect(text).toContain("Lunch Test Asha");
    const pdf = await hr.get(`/api/lunch/reports?type=employee&format=pdf&q=${TAG}`);
    expect(pdf.status).toBe(200);
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe("%PDF");
  });

  it("limits a location-scoped HR user to their locations", async () => {
    const meta = await (await hrBel.get("/api/lunch/meta")).json();
    expect(meta.locations.map((l: { id: number }) => l.id)).toEqual([ids.bel]);
    const list = await (await hrBel.get(`/api/lunch/records?q=${TAG}&pageSize=100`)).json();
    expect(list.records.length).toBeGreaterThan(0);
    expect(list.records.every((r: { employeeId: number }) => r.employeeId !== ids.emp[2])).toBe(true);
    expect((await hrBel.get(`/api/lunch/records?locationId=${ids.dav}`)).status).toBe(403);
    const davRecord = await (await adm.get(`/api/lunch/records?q=${CODE(3)}`)).json();
    expect((await hrBel.get(`/api/lunch/records/${davRecord.records[0].id}`)).status).toBe(404);
    const lookup = await (await hrBel.get(`/api/lunch/employees?q=${CODE(3)}`)).json();
    expect(lookup.employees).toEqual([]);
    const { body } = await preview(hrBel, "scoped.csv", csv([HEAD, [CODE(3), "Lunch Test Chandra", "DAV", 3, 2026, 100, 5, null, null]]));
    expect(body.rows[0].status).toBe("INVALID");
    await hrBel.post(`/api/lunch/imports/${body.import.id}`, { action: "discard" });
    // Imports uploaded by someone else are not visible to a restricted user.
    expect((await hrBel.get(`/api/lunch/imports/${[...importIds][0]}`)).status).toBe(404);
  });

  it("dashboard KPIs come from saved records", async () => {
    const d = await (await adm.get(`/api/lunch/dashboard?q=${TAG}`)).json();
    const t = await dbTotals("", []);
    expect(d.kpis.records).toBe(t.records);
    expect(d.kpis.totalAmount).toBe(t.lunchAmount);
  });
});

describe("settings", () => {
  it("Admin changes rules that then apply to entries", async () => {
    const res = await adm.put("/api/lunch/settings", { maxLunchAmount: 1000, requireEligibleDays: true });
    expect(res.status).toBe(200);
    const bad = await hr.post("/api/lunch/records", { employeeId: ids.emp[0], periodYear: 2026, periodMonth: 3, lunchAmount: 1500 });
    expect(bad.status).toBe(422);
    expect(Object.keys((await bad.json()).details.fieldErrors).sort()).toEqual(["eligibleDays", "lunchAmount"]);
    expect((await adm.put("/api/lunch/settings", { maxEligibleDays: 99 })).status).toBe(422);
    expect((await adm.put("/api/lunch/settings", { customFields: [{ key: "Bad Key", label: "X", type: "text", required: false }] })).status).toBe(422);
  });
});
