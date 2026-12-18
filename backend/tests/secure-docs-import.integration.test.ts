/**
 * End-to-end checks for secure document sharing, email queueing and the
 * employee master-data import (compare → approve → commit → rollback).
 *
 * Talks to the running app over HTTP AND reads/cleans rows directly, so the
 * server and this test must use the same database. It refuses to run against
 * anything but the shadow database:
 *
 *   DB_NAME=bsc_hrms_shadow PORT=3000 node .next/standalone/server.js
 *   DB_NAME=bsc_hrms_shadow npx vitest run backend/tests/secure-docs-import.integration.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execute, query, queryOne, closePool } from "../database/connection";
import { decryptSecret } from "../lib/crypto";

const BASE = process.env.BSC_TEST_BASE_URL || "http://127.0.0.1:3000";
const SHADOW = process.env.DB_NAME === "bsc_hrms_shadow";
const PASSWORD = "SecureDoc#2026a";
const TAG = `sdt${Date.now().toString(36)}`;
// Identifiers must be unique per run: the shadow DB holds real employees, and the
// import correctly rejects a UAN, mobile or account number that is already in use.
const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
const UAN = `1${digits(11)}`;
const ACCOUNT = `${digits(8)}9012`;
const MOBILE_NEW = `9${digits(9)}`;
const MOBILE_NOID = `8${digits(9)}`;
const MOBILE_NOID_FIXED = `7${digits(9)}`;
const email = (n: string) => `${TAG}.${n}@example.test`;

class Client {
  cookie = "";
  ip = `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;
  async request(path: string, init: RequestInit & { json?: unknown } = {}) {
    const headers = new Headers(init.headers);
    headers.set("x-requested-with", "bsc-hrms");
    headers.set("x-forwarded-for", this.ip);
    if (this.cookie) headers.set("cookie", this.cookie);
    if (init.json !== undefined) headers.set("content-type", "application/json");
    const res = await fetch(`${BASE}${path}`, { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body, redirect: "manual" });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const [name, value] = pair.split("=");
      if (name === "bsc_session") this.cookie = `bsc_session=${value}`;
    }
    return res;
  }
  get = (p: string) => this.request(p);
  post = (p: string, json?: unknown) => this.request(p, { method: "POST", json });
  patch = (p: string, json?: unknown) => this.request(p, { method: "PATCH", json });
  put = (p: string, json?: unknown) => this.request(p, { method: "PUT", json });
  upload = (p: string, form: FormData) => this.request(p, { method: "POST", body: form });
}

async function login(mail: string, password = PASSWORD) {
  const c = new Client();
  const res = await c.post("/api/auth/login", { email: mail, password });
  expect(res.status, `login ${mail}`).toBe(200);
  return c;
}

async function minimalPdf(text: string) {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  page.drawText(text, { x: 40, y: 150, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
  return Buffer.from(await doc.save());
}

const admin = new Client();
let empA: Client, empB: Client, floor: Client;
const ids = { empA: 0, empB: 0, empC: 0, userA: 0, userB: 0, userFloor: 0, bel: 0 };
const codes = { A: `${TAG}A`.toUpperCase(), B: `${TAG}B`.toUpperCase(), C: `${TAG}C`.toUpperCase(), NEW: `${TAG}N`.toUpperCase() };
const created = { docUids: [] as string[], importUids: [] as string[] };

describe.skipIf(!SHADOW)("secure documents, email and master import (shadow DB only)", () => {
  beforeAll(async () => {
    const res = await admin.post("/api/auth/login", { email: process.env.BSC_TEST_ADMIN_EMAIL ?? "admin@bsctextiles.com", password: process.env.BSC_TEST_ADMIN_PASSWORD ?? "Admin@12345" });
    if (res.status !== 200) throw new Error("Super admin login failed on the shadow server");
    const roles = await query<{ id: number; code: string }[]>("SELECT id, code FROM roles");
    const role = (c: string) => roles.find((r) => r.code === c)!.id;
    ids.bel = (await queryOne<{ id: number }>("SELECT id FROM locations WHERE code = 'BEL'"))!.id;
    const mkEmp = async (code: string, name: string, mobile: string) =>
      (await execute("INSERT INTO employees (employeeCode, fullName, fatherName, mobile, email, currentAddress, locationId, updatedAt) VALUES (?, ?, 'Test Father', ?, ?, 'Test address', ?, NOW(3))", [code, name, mobile, email(code.toLowerCase()), ids.bel])).insertId;
    ids.empA = await mkEmp(codes.A, "Ragvendra Test", "9000011111");
    ids.empB = await mkEmp(codes.B, "Other Test", "9000022222");
    ids.empC = await mkEmp(codes.C, "Third Test", "9000033333");
    const mkUser = async (n: string, roleCode: string) => {
      const r = await admin.post("/api/users", { name: `${TAG} ${n}`, email: email(n), password: PASSWORD, roleId: role(roleCode), locationId: ids.bel });
      expect(r.status, `create user ${n}: ${await r.clone().text()}`).toBe(201);
      return (await queryOne<{ id: number }>("SELECT id FROM users WHERE email = ?", [email(n)]))!.id;
    };
    ids.userA = await mkUser("empa", "EMPLOYEE");
    ids.userB = await mkUser("empb", "EMPLOYEE");
    ids.userFloor = await mkUser("floor", "FLOOR_MANAGER");
    for (const [userId, employeeId] of [[ids.userA, ids.empA], [ids.userB, ids.empB]]) {
      const r = await admin.put(`/api/users/${userId}/data-scope`, { dataScope: "OWN", employeeId, locationIds: [], departmentIds: [], employeeIds: [] });
      expect(r.status, await r.clone().text()).toBe(200);
    }
    empA = await login(email("empa"));
    empB = await login(email("empb"));
    floor = await login(email("floor"));
  });

  afterAll(async () => {
    const docIds = created.docUids.length ? (await query<{ id: number; filePath: string }[]>(`SELECT id, filePath FROM secure_documents WHERE uid IN (${created.docUids.map(() => "?").join(",")})`, created.docUids)) : [];
    for (const d of docIds) {
      await execute("DELETE FROM secure_document_access_logs WHERE documentId = ?", [d.id]);
      await execute("DELETE FROM secure_document_view_sessions WHERE documentId = ?", [d.id]);
      await execute("DELETE FROM secure_document_shares WHERE documentId = ?", [d.id]);
      await execute("DELETE FROM secure_documents WHERE id = ?", [d.id]);
      const { deleteStoredFile } = await import("../lib/storage");
      await deleteStoredFile(d.filePath).catch(() => undefined);
    }
    await execute("DELETE FROM secure_document_access_logs WHERE userId IN (?, ?, ?)", [ids.userA, ids.userB, ids.userFloor]);
    await execute("DELETE FROM email_outbox WHERE toEmail LIKE ?", [`${TAG}%`]);
    for (const uid of created.importUids) {
      const imp = await queryOne<{ id: number }>("SELECT id FROM employee_master_imports WHERE uid = ?", [uid]);
      if (!imp) continue;
      const regs = await query<{ createdRegistrationId: number }[]>("SELECT createdRegistrationId FROM employee_master_import_rows WHERE importId = ? AND createdRegistrationId IS NOT NULL", [imp.id]);
      for (const r of regs) await execute("DELETE FROM employee_registrations WHERE id = ?", [r.createdRegistrationId]);
      await execute("DELETE FROM employee_master_import_rows WHERE importId = ?", [imp.id]);
      await execute("DELETE FROM employee_master_imports WHERE id = ?", [imp.id]);
    }
    const emps = [ids.empA, ids.empB, ids.empC].filter(Boolean);
    if (emps.length) {
      const list = emps.map(() => "?").join(",");
      for (const t of ["employee_bank_details", "employee_pf_details", "employee_esi_details", "employee_salary_structures"]) await execute(`DELETE FROM ${t} WHERE employeeId IN (${list})`, emps);
    }
    const users = await query<{ id: number }[]>("SELECT id FROM users WHERE email LIKE ?", [`${TAG}%`]);
    const uids = users.map((u) => u.id);
    if (uids.length) {
      const list = uids.map(() => "?").join(",");
      await execute(`UPDATE audit_logs SET actorId = NULL WHERE actorId IN (${list})`, uids);
      await execute(`DELETE FROM notifications WHERE userId IN (${list})`, uids);
      for (const t of ["sessions", "refresh_tokens", "login_activities", "user_module_access", "user_data_scopes"]) await execute(`DELETE FROM ${t} WHERE userId IN (${list})`, uids).catch(() => undefined);
      await execute(`DELETE FROM users WHERE id IN (${list})`, uids);
    }
    if (emps.length) await execute(`DELETE FROM employees WHERE id IN (${emps.map(() => "?").join(",")})`, emps);
    await closePool();
  });

  let pdfDocUid = "";
  let shareA = "";

  it("a floor manager uploads a payslip and shares it view-only with one employee; email is queued without attachment", async () => {
    const form = new FormData();
    form.set("file", new File([await minimalPdf("Payslip for Ragvendra")], "payslip.pdf", { type: "application/pdf" }));
    form.set("title", `${TAG} Payslip Nov`);
    form.set("category", "PAYSLIP");
    form.set("periodLabel", "Nov 2026");
    form.set("employeeIds", JSON.stringify([ids.empA]));
    form.set("accessLevel", "VIEW_ONLY");
    form.set("notifyEmail", "true");
    const res = await floor.upload("/api/secure-docs", form);
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(201);
    pdfDocUid = body.document.uid;
    created.docUids.push(pdfDocUid);
    expect(body.shares).toHaveLength(1);
    expect(body.shares[0].emailQueued).toBe(true);
    const mail = await queryOne<{ template: string; htmlBody: string; status: string }>("SELECT template, htmlBody, status FROM email_outbox WHERE toEmail = ?", [email(codes.A.toLowerCase())]);
    expect(mail?.template).toBe("PAYSLIP_SHARED");
    expect(mail?.htmlBody).toContain("/dashboard/my-documents?open=");
    expect(mail?.htmlBody).not.toMatch(/%PDF|base64/);
  });

  it("only the recipient sees the document in their list", async () => {
    const a = await (await empA.get("/api/secure-docs/mine")).json();
    expect(a.rows).toHaveLength(1);
    shareA = a.rows[0].shareUid;
    expect(a.rows[0]).toMatchObject({ status: "ACTIVE", accessLevel: "VIEW_ONLY", category: "PAYSLIP" });
    expect(JSON.stringify(a)).not.toContain("secure-docs/2026");
    const b = await (await empB.get("/api/secure-docs/mine")).json();
    expect(b.rows).toHaveLength(0);
  });

  it("employees cannot reach the administration API", async () => {
    expect((await empA.get("/api/secure-docs")).status).toBe(403);
    expect((await empA.get(`/api/secure-docs/${pdfDocUid}`)).status).toBe(403);
    expect((await empA.get("/api/master-import")).status).toBe(403);
    expect((await empA.get("/api/email/outbox")).status).toBe(403);
  });

  let tokenA = "";
  it("the recipient opens a watermarked copy; download is refused for view-only", async () => {
    const open = await empA.post("/api/secure-docs/open", { share: shareA });
    const meta = await open.json();
    expect(open.status, JSON.stringify(meta)).toBe(200);
    expect(meta).toMatchObject({ canDownload: false, canPrint: false, via: "RECIPIENT" });
    expect(meta.watermark).toContain(codes.A);
    tokenA = meta.token;
    const content = await empA.get(`/api/secure-docs/view/${tokenA}`);
    expect(content.status).toBe(200);
    expect(content.headers.get("content-type")).toBe("application/pdf");
    expect(content.headers.get("cache-control")).toContain("no-store");
    expect(content.headers.get("content-disposition")).toBe("inline");
    const bytes = Buffer.from(await content.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    const { PDFDocument } = await import("pdf-lib");
    expect((await PDFDocument.load(bytes, { updateMetadata: false })).getProducer()).toBe("BSC HRMS secure viewer");
    expect((await empA.get(`/api/secure-docs/view/${tokenA}?download=1`)).status).toBe(404);
  });

  it("another employee is refused with a changed share ID or a copied token, and the attempt is logged", async () => {
    expect((await empB.post("/api/secure-docs/open", { share: shareA })).status).toBe(404);
    expect((await empB.post("/api/secure-docs/open", { document: pdfDocUid })).status).toBe(404);
    expect((await empB.get(`/api/secure-docs/view/${tokenA}`)).status).toBe(404);
    expect((await empB.post("/api/secure-docs/open", { share: "0".repeat(32) })).status).toBe(404);
    const denied = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM secure_document_access_logs WHERE userId = ? AND result = 'DENIED'", [ids.userB]);
    expect(Number(denied?.n)).toBeGreaterThanOrEqual(4);
  });

  it("viewing time is recorded and the session closes", async () => {
    await new Promise((r) => setTimeout(r, 1200));
    expect((await empA.post(`/api/secure-docs/view/${tokenA}/heartbeat`, { seconds: 1 })).status).toBe(200);
    expect((await empA.post(`/api/secure-docs/view/${tokenA}/heartbeat`, { seconds: 0, ended: true, event: "PRINT_BLOCKED" })).status).toBe(200);
    const share = await queryOne<{ viewCount: number; totalViewSeconds: number }>("SELECT viewCount, totalViewSeconds FROM secure_document_shares WHERE uid = ?", [shareA]);
    expect(share?.viewCount).toBe(1);
    expect(share?.totalViewSeconds).toBeGreaterThanOrEqual(1);
    const actions = await query<{ action: string }[]>("SELECT action FROM secure_document_access_logs WHERE shareId = (SELECT id FROM secure_document_shares WHERE uid = ?)", [shareA]);
    expect(actions.map((a) => a.action)).toEqual(expect.arrayContaining(["SHARE", "VIEW_START", "PRINT_BLOCKED", "VIEW_END"]));
    // A closed session cannot be used again.
    expect((await empA.get(`/api/secure-docs/view/${tokenA}`)).status).toBe(404);
  });

  it("revoking access works immediately, including for an open viewer", async () => {
    const open = await (await empA.post("/api/secure-docs/open", { share: shareA })).json();
    const r = await floor.patch(`/api/secure-docs/shares/${shareA}`, { action: "revoke", reason: "test" });
    expect(r.status, await r.clone().text()).toBe(200);
    expect((await empA.get(`/api/secure-docs/view/${open.token}`)).status).toBe(404);
    expect((await empA.post("/api/secure-docs/open", { share: shareA })).status).toBe(404);
    const mine = await (await empA.get("/api/secure-docs/mine")).json();
    expect(mine.rows[0].status).toBe("REVOKED");
    expect((await empB.patch(`/api/secure-docs/shares/${shareA}`, { action: "restore" })).status).toBe(403);
    expect((await floor.patch(`/api/secure-docs/shares/${shareA}`, { action: "restore" })).status).toBe(200);
  });

  it("a floor manager without download permission cannot grant download access", async () => {
    const r = await floor.post(`/api/secure-docs/${pdfDocUid}/shares`, { employeeIds: [ids.empB], accessLevel: "VIEW_DOWNLOAD" });
    expect(r.status).toBe(403);
  });

  it("Excel/CSV documents get a read-only cell preview; download only when the share allows it", async () => {
    const form = new FormData();
    form.set("file", new File(["Employee ID,Net Pay\n" + codes.A + ",18500\n"], "salary.csv", { type: "text/csv" }));
    form.set("title", `${TAG} Salary sheet`);
    form.set("category", "SALARY");
    const up = await admin.upload("/api/secure-docs", form);
    const body = await up.json();
    expect(up.status, JSON.stringify(body)).toBe(201);
    created.docUids.push(body.document.uid);
    const sh = await admin.post(`/api/secure-docs/${body.document.uid}/shares`, { employeeIds: [ids.empA], accessLevel: "VIEW_DOWNLOAD", notifyEmail: false });
    expect(sh.status).toBe(201);
    const share = (await sh.json()).shares[0].shareUid;
    const open = await (await empA.post("/api/secure-docs/open", { share })).json();
    expect(open.canDownload).toBe(true);
    const preview = await (await empA.get(`/api/secure-docs/view/${open.token}`)).json();
    expect(preview.sheets[0].rows).toEqual([["Employee ID", "Net Pay"], [codes.A, "18500"]]);
    const dl = await empA.get(`/api/secure-docs/view/${open.token}?download=1`);
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-disposition")).toContain("attachment");
  });

  it("disguised or unsupported files are rejected", async () => {
    const form = new FormData();
    form.set("file", new File([Buffer.from("MZ\x90\x00 this is not a pdf")], "payslip.pdf", { type: "application/pdf" }));
    form.set("title", "evil");
    form.set("category", "PAYSLIP");
    expect((await admin.upload("/api/secure-docs", form)).status).toBe(415);
  });

  it("administrators see every refused attempt in the access log", async () => {
    const res = await admin.get("/api/secure-docs/logs?result=DENIED&pageSize=200");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.rows.some((r: { userName: string }) => r.userName === `${TAG} empb`)).toBe(true);
  });

  it("the email history lists queued mail and queued mail can be cancelled", async () => {
    const res = await admin.get(`/api/email/outbox?search=${TAG}`);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.rows.length).toBeGreaterThanOrEqual(1);
    const queued = body.rows.find((r: { status: string }) => r.status === "QUEUED");
    if (queued) {
      expect((await admin.post(`/api/email/outbox/${queued.id}`, { action: "cancel" })).status).toBe(200);
      expect((await admin.post(`/api/email/outbox/${queued.id}`, { action: "retry" })).status).toBe(200);
    }
  });

  // ------------------------------------------------------------ master import
  let importUid = "";

  it("compares an uploaded workbook with the database and classifies every row", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Employees");
    ws.addRow(["Employee ID", "Employee Name", "Father's/Husband's Name", "Mobile Number", "Email Address", "Permanent Address", "Bank Name", "Bank Account Number", "IFSC Code", "UAN Number", "ESI Number", "Gross Salary"]);
    ws.addRow([codes.A, "", "", "", email("a.new"), "", "State Bank of India", ACCOUNT, "SBIN0001234", UAN, "", "18500"]);
    ws.addRow([codes.B, "", "", "", "", "", "", "", "", "", "", ""]);
    ws.addRow([codes.C, "", "", "12345", "", "", "", "", "", "", "", ""]);
    ws.addRow([codes.NEW, "New Joiner", "Father Name", MOBILE_NEW, "", "Davangere", "", "", "", "", "", ""]);
    ws.addRow(["", "No Id Person", "", MOBILE_NOID, "", "", "", "", "", "", "", ""]);
    ws.addRow([codes.C, "", "", "", "", "", "", "", "", "", "", ""]);
    const form = new FormData();
    form.set("file", new File([Buffer.from(await wb.xlsx.writeBuffer())], `${TAG}.xlsx`));
    const res = await admin.upload("/api/master-import", form);
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(201);
    importUid = body.import.uid;
    created.importUids.push(importUid);
    expect(body.import.summary).toMatchObject({ totalRows: 6, matchedRows: 1, unchangedRows: 1, newRows: 1, missingIdRows: 1, duplicateRows: 2, invalidRows: 0 });
    const rowA = body.rows.find((r: { employeeCode: string }) => r.employeeCode === codes.A);
    expect(rowA.category).toBe("MATCHED");
    expect(rowA.needsApproval).toBe(true);
    expect(rowA.missingBank).toBe(false);
    expect(rowA.values.bankAccountNumber).toBe("••••••••9012");
    const emailChange = rowA.changes.find((c: { field: string }) => c.field === "email");
    expect(emailChange).toMatchObject({ current: email(codes.A.toLowerCase()), next: email("a.new") });
    // Nothing changed yet.
    const e = await queryOne<{ email: string }>("SELECT email FROM employees WHERE id = ?", [ids.empA]);
    expect(e?.email).toBe(email(codes.A.toLowerCase()));
  });

  it("HR can correct a row; corrections are re-validated", async () => {
    const detail = await (await admin.get(`/api/master-import/${importUid}?tab=missing`)).json();
    const noId = detail.rows.find((r: { category: string }) => r.category === "MISSING_ID");
    // Still no Employee ID: stays flagged for manual verification, never guessed from the name.
    const still = await (await admin.post(`/api/master-import/${importUid}`, { action: "correct", rowId: noId.id, values: { mobile: MOBILE_NOID_FIXED } })).json();
    expect(still.category).toBe("MISSING_ID");
    const bad = await (await admin.post(`/api/master-import/${importUid}`, { action: "correct", rowId: noId.id, values: { employeeCode: `${codes.NEW}X`, mobile: "123", fatherName: "Father Test", permanentAddress: "Davangere" } })).json();
    expect(bad.category).toBe("INVALID");
    const fixed = await (await admin.post(`/api/master-import/${importUid}`, { action: "correct", rowId: noId.id, values: { mobile: MOBILE_NOID_FIXED } })).json();
    expect(fixed.category).toBe("NEW");
  });

  it("rows needing approval are not applied until approved; commit applies them and keeps history", async () => {
    const all = await (await admin.get(`/api/master-import/${importUid}?pageSize=200`)).json();
    const rowA = all.rows.find((r: { employeeCode: string }) => r.employeeCode === codes.A);
    const rowNew = all.rows.find((r: { category: string }) => r.category === "NEW");
    const dup = all.rows.find((r: { category: string }) => r.category === "DUPLICATE");
    expect((await admin.post(`/api/master-import/${importUid}`, { action: "decide", rowIds: [dup.id, all.rows.find((r: { category: string }) => r.category === "UNCHANGED").id], decision: "APPROVED" })).status).toBe(422);
    expect((await admin.post(`/api/master-import/${importUid}`, { action: "decide", rowIds: [rowA.id, rowNew.id], decision: "APPROVED" })).status).toBe(200);
    expect((await admin.post(`/api/master-import/${importUid}`, { action: "commit" })).status).toBe(422);
    const commit = await admin.post(`/api/master-import/${importUid}`, { action: "commit", confirm: true });
    const result = await commit.json();
    expect(commit.status, JSON.stringify(result)).toBe(200);
    expect(result).toMatchObject({ status: "COMMITTED", applied: 2, failed: 0 });

    const e = await queryOne<{ email: string; uanNumber: string }>("SELECT email, uanNumber FROM employees WHERE id = ?", [ids.empA]);
    expect(e).toMatchObject({ email: email("a.new"), uanNumber: UAN });
    const bank = await queryOne<{ accountNumberEncrypted: string; ifscCode: string; accountNumberMasked: string }>("SELECT * FROM employee_bank_details WHERE employeeId = ?", [ids.empA]);
    expect(bank?.ifscCode).toBe("SBIN0001234");
    expect(bank?.accountNumberEncrypted).not.toContain(ACCOUNT);
    expect(decryptSecret(bank!.accountNumberEncrypted)).toBe(ACCOUNT);
    const pf = await queryOne<{ uanNumber: string }>("SELECT uanNumber FROM employee_pf_details WHERE employeeId = ?", [ids.empA]);
    expect(pf?.uanNumber).toBe(UAN);
    const salary = await queryOne<{ grossSalary: string; isCurrent: number }>("SELECT grossSalary, isCurrent FROM employee_salary_structures WHERE employeeId = ?", [ids.empA]);
    expect(Number(salary?.grossSalary)).toBe(18500);
    const reg = await queryOne<{ statusCode: string; requestedEmployeeCode: string }>("SELECT statusCode, requestedEmployeeCode FROM employee_registrations WHERE requestedEmployeeCode = ?", [codes.NEW]);
    expect(reg).toMatchObject({ statusCode: "PENDING", requestedEmployeeCode: codes.NEW });
    // The duplicate rows were never applied.
    const c = await queryOne<{ mobile: string }>("SELECT mobile FROM employees WHERE id = ?", [ids.empC]);
    expect(c?.mobile).toBe("9000033333");
    // A committed import cannot be edited.
    expect((await admin.post(`/api/master-import/${importUid}`, { action: "decide", rowIds: [rowA.id], decision: "SKIPPED" })).status).toBe(409);
  });

  it("rollback restores previous values and withdraws pending registrations", async () => {
    expect((await admin.post(`/api/master-import/${importUid}`, { action: "rollback", reason: "" })).status).toBe(422);
    const res = await admin.post(`/api/master-import/${importUid}`, { action: "rollback", reason: "integration test" });
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.restored).toBe(2);
    expect(body.conflicts).toEqual([]);
    const e = await queryOne<{ email: string; uanNumber: string | null }>("SELECT email, uanNumber FROM employees WHERE id = ?", [ids.empA]);
    expect(e).toMatchObject({ email: email(codes.A.toLowerCase()), uanNumber: null });
    expect(await queryOne("SELECT id FROM employee_bank_details WHERE employeeId = ?", [ids.empA])).toBeNull();
    expect(await queryOne("SELECT id FROM employee_pf_details WHERE employeeId = ?", [ids.empA])).toBeNull();
    expect(await queryOne("SELECT id FROM employee_salary_structures WHERE employeeId = ?", [ids.empA])).toBeNull();
    const reg = await queryOne<{ statusCode: string }>("SELECT statusCode FROM employee_registrations WHERE requestedEmployeeCode = ?", [codes.NEW]);
    expect(reg?.statusCode).toBe("REJECTED");
    const hist = await (await admin.get("/api/master-import")).json();
    expect(hist.rows.find((r: { uid: string }) => r.uid === importUid).status).toBe("ROLLED_BACK");
  });

  it("an employee cannot see or act on imports", async () => {
    expect((await empA.get(`/api/master-import/${importUid}`)).status).toBe(403);
    expect((await empA.post(`/api/master-import/${importUid}`, { action: "rollback", reason: "x" })).status).toBe(403);
  });
});
