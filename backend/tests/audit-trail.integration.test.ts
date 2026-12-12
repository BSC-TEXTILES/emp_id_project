/**
 * End-to-end audit-trail workflow (specification §15) over HTTP plus direct
 * database checks.
 *
 * SHADOW DATABASE ONLY: run the server AND vitest with DB_NAME=bsc_hrms_shadow,
 *   DB_NAME=bsc_hrms_shadow PORT=3000 node .next/standalone/server.js
 *   DB_NAME=bsc_hrms_shadow npx vitest run backend/tests/audit-trail.integration.test.ts
 * The suite refuses to run against any other database. Audit rows it creates are
 * append-only by design and are intentionally left in place.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, query } from "../lib/db";

const BASE = process.env.BSC_TEST_BASE_URL || "http://127.0.0.1:3000";
const ON_SHADOW = process.env.DB_NAME === "bsc_hrms_shadow";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAADIAAAAyCAIAAACRXR/mAAAARklEQVR4nO3OMQ0AIBAAsdeEJsQiCwPs3NCkAjpnr6D5PtDS0tLS0mrQ0tIq0NLSKtDS0irQ0tIq0NLSKtDS0iqY74Nn6wIQm1q8kBL8zwAAAABJRU5ErkJggg==",
  "base64",
);
const TAG = `aud${Date.now().toString(36)}`;
const PASSWORD = "AuditTest#2026a";

class Client {
  cookie = "";
  ip = `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;
  async request(path: string, init: RequestInit & { json?: unknown } = {}) {
    const headers = new Headers(init.headers);
    headers.set("x-requested-with", "bsc-hrms");
    headers.set("x-forwarded-for", this.ip);
    headers.set("user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36");
    if (this.cookie) headers.set("cookie", this.cookie);
    if (init.json !== undefined) headers.set("content-type", "application/json");
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
      redirect: "manual",
    });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const [name, value] = pair.split("=");
      if (name === "bsc_session") this.cookie = `bsc_session=${value}`;
    }
    return res;
  }
  get = (p: string, headers?: Record<string, string>) => this.request(p, { headers });
  post = (p: string, json?: unknown, headers?: Record<string, string>) => this.request(p, { method: "POST", json, headers });
}

const admin = new Client();
const ids = { registration: 0, employee: 0, user: 0, dav: 0 };
const mobile = `9${String(Date.now()).slice(-9)}`;

async function events(where: string, params: unknown[]) {
  return query<{ id: number; eventType: string; occurredAt: Date; actorName: string | null; transactionId: string; result: string; locationCaptureStatus: string; previousData: unknown; updatedData: unknown }[]>(
    `SELECT id, eventType, occurredAt, actorName, transactionId, result, locationCaptureStatus, previousData, updatedData FROM audit_transaction_logs WHERE ${where} ORDER BY id`,
    params,
  );
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!ON_SHADOW)("audit trail end to end (shadow DB)", () => {
  beforeAll(async () => {
    const res = await admin.post("/api/auth/login", { email: "admin@bsctextiles.com", password: "Admin@12345" });
    if (res.status !== 200) throw new Error("Seeded super admin login failed on the shadow server");
    const loc = await db.location.findFirst({ where: { code: "DAV" } });
    ids.dav = loc!.id;
  });

  afterAll(async () => {
    // Only the throwaway user is removed; audit rows are immutable by design.
    if (ids.user) {
      await db.session.deleteMany({ where: { userId: ids.user } });
      await db.loginActivity.deleteMany({ where: { userId: ids.user } }).catch(() => undefined);
      await db.auditLog.updateMany({ where: { actorId: ids.user }, data: { actorId: null } });
      await db.user.deleteMany({ where: { id: ids.user } });
    }
  });

  const tx = `REG-${TAG.toUpperCase()}`;

  it("1-4. records registration initiated, photograph upload and submission with ms timestamps", async () => {
    const opened = await admin.post("/api/audit/client-event", { eventType: "REGISTRATION_FORM_OPENED" }, { "x-transaction-id": tx });
    expect(opened.status).toBe(200);
    // Location consent outcome (user declined) for the submission.
    const loc = await admin.post("/api/audit/location", { transactionId: tx, purpose: "submit a new employee registration", status: "PERMISSION_DENIED" });
    expect(loc.status).toBe(200);

    const form = new FormData();
    for (const [k, v] of Object.entries({ fullName: `XYZ ${TAG}`, fatherName: "XYZ Father", mobile, currentAddress: "Davanagere", dateOfBirth: "1995-05-05", locationId: String(ids.dav) })) form.append(k, v);
    form.append("photo", new Blob([PNG], { type: "image/png" }), "photo.png");
    const before = Date.now();
    const res = await admin.request("/api/registrations", { method: "POST", body: form, headers: { "x-transaction-id": tx } });
    expect(res.status, await res.clone().text()).toBe(201);
    ids.registration = ((await res.json()) as { id: number }).id;

    const rows = await events("transactionId = ?", [tx]);
    const types = rows.map((r) => r.eventType);
    expect(types).toEqual(expect.arrayContaining(["REGISTRATION_FORM_OPENED", "LOCATION_PERMISSION_DENIED", "REGISTRATION_PHOTO_UPLOADED", "REGISTRATION_SUBMITTED"]));
    const submitted = rows.find((r) => r.eventType === "REGISTRATION_SUBMITTED")!;
    expect(submitted.actorName).toBeTruthy();
    expect(submitted.locationCaptureStatus).toBe("PERMISSION_DENIED");
    const at = new Date(submitted.occurredAt).getTime();
    expect(Math.abs(at - before)).toBeLessThan(60_000);
  });

  it("5-9. HR opens, requests corrections; details are updated with before/after values and resubmitted", async () => {
    expect((await admin.get(`/api/registrations/${ids.registration}`)).status).toBe(200);
    const corr = await admin.request(`/api/registrations/${ids.registration}`, { method: "PATCH", json: { action: "CORRECTION", remarks: "Father name spelling" } });
    expect(corr.status).toBe(200);
    const resub = await admin.post(`/api/registrations/${ids.registration}/resubmit`, { changes: { fatherName: "XYZ Corrected Father" }, remarks: "Fixed" });
    expect(resub.status, await resub.clone().text()).toBe(200);

    const rows = await events("registrationId = ?", [ids.registration]);
    const types = rows.map((r) => r.eventType);
    expect(types).toEqual(expect.arrayContaining(["REGISTRATION_VIEWED", "REGISTRATION_CORRECTION", "REGISTRATION_UPDATED", "REGISTRATION_RESUBMITTED"]));
    const upd = rows.find((r) => r.eventType === "REGISTRATION_UPDATED")!;
    expect(JSON.stringify(upd.previousData)).toContain("XYZ Father");
    expect(JSON.stringify(upd.updatedData)).toContain("XYZ Corrected Father");
  });

  it("10-13. approval creates the employee and completes the whole lifecycle atomically", async () => {
    const res = await admin.request(`/api/registrations/${ids.registration}`, { method: "PATCH", json: { action: "APPROVE", remarks: "Verified" } });
    expect(res.status, await res.clone().text()).toBe(200);
    ids.employee = ((await res.json()) as { employeeId: number }).employeeId;
    const rows = await events("employeeId = ?", [ids.employee]);
    const types = rows.map((r) => r.eventType);
    expect(types).toEqual(
      expect.arrayContaining(["HR_VERIFICATION_COMPLETED", "REGISTRATION_APPROVED", "EMPLOYEE_CREATED", "MANAGEMENT_APPROVED", "QR_GENERATED", "ID_CARD_GENERATED", "ID_CARD_ISSUED"]),
    );
    // One approval, one transaction.
    expect(new Set(rows.filter((r) => ["REGISTRATION_APPROVED", "EMPLOYEE_CREATED", "ID_CARD_ISSUED"].includes(r.eventType)).map((r) => r.transactionId)).size).toBe(1);

    const timeline = await admin.get(`/api/audit/timeline?employeeId=${ids.employee}`);
    expect(((await timeline.json()) as { diagram: { overallStatus: string } }).diagram.overallStatus).toBe("COMPLETED");

    // Management approval was given with the approval; it cannot be recorded twice.
    expect((await admin.post("/api/audit/lifecycle", { employeeId: ids.employee, action: "MANAGEMENT_APPROVE" })).status).toBe(409);
  });

  it("14-15. card download is tracked as generated then delivered; print is recorded", async () => {
    const res = await admin.get(`/api/employees/${ids.employee}/qr-card?download=1&side=both`);
    expect(res.status).toBe(200);
    await res.arrayBuffer(); // consume the stream so delivery completes
    const print = await admin.post("/api/audit/lifecycle", { employeeId: ids.employee, action: "PRINT" });
    expect(print.status).toBe(200);
    const issue = await admin.post("/api/audit/lifecycle", { employeeId: ids.employee, action: "ISSUE" });
    expect(issue.status).toBe(200);
    await wait(300);
    const types = (await events("employeeId = ?", [ids.employee])).map((r) => r.eventType);
    expect(types).toEqual(expect.arrayContaining(["ID_CARD_GENERATED", "ID_CARD_DOWNLOADED", "ID_CARD_PRINTED", "ID_CARD_ISSUED", "MANAGEMENT_APPROVED"]));
  });

  it("16-18. Excel export records initiated / generated / delivered with record count and location status", async () => {
    const atx = `EXP-${TAG.toUpperCase()}`;
    await admin.post("/api/audit/location", { transactionId: atx, purpose: "export employees", status: "GRANTED", latitude: 14.4644, longitude: 75.9218, accuracy: 25 });
    const res = await admin.get(`/api/exports?report=employees&format=csv&ids=${ids.employee}&atx=${atx}`);
    expect(res.status).toBe(200);
    await res.arrayBuffer();
    await wait(300);
    const phases = await query<{ phase: string; recordCount: number | null; exportFormat: string }[]>(
      "SELECT phase, recordCount, exportFormat FROM export_activity_logs WHERE exportTransactionId = ? ORDER BY id",
      [atx],
    );
    expect(phases.map((p) => p.phase)).toEqual(["INITIATED", "GENERATED", "DELIVERED"]);
    expect(phases[1].recordCount).toBe(1);
    const gen = (await events("transactionId = ? AND eventType = 'EXPORT_GENERATED'", [atx]))[0];
    expect(gen.locationCaptureStatus).toBe("GRANTED");
    const loc = await query<{ eventId: number; latitude: string }[]>("SELECT eventId, latitude FROM location_activity_logs WHERE transactionId = ?", [atx]);
    expect(Number(loc[0].latitude)).toBeCloseTo(14.4644, 3);
  });

  it("19-20. the timeline and workflow diagram are built from the recorded events", async () => {
    const res = await admin.get(`/api/audit/timeline?employeeId=${ids.employee}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { diagram: { nodes: { key: string; status: string; by: string | null; at: string | null }[]; overallStatus: string }; events: { eventType: string }[] };
    const node = (k: string) => body.diagram.nodes.find((n) => n.key === k)!;
    for (const k of ["REGISTRATION_INITIATED", "DETAILS_SUBMITTED", "HR_VERIFICATION", "CORRECTION_REQUIRED", "DETAILS_UPDATED", "RESUBMITTED", "HR_APPROVAL", "MANAGEMENT_APPROVAL", "ID_CARD_GENERATION", "QR_CODE_GENERATION", "ID_CARD_DOWNLOAD_PRINT", "ID_CARD_ISSUED", "COMPLETED"]) {
      expect(node(k)?.status, k).toBe("DONE");
    }
    expect(node("HR_APPROVAL").by).toBeTruthy();
    expect(body.events.map((e) => e.eventType)).toContain("REGISTRATION_FORM_OPENED");
    expect(body.diagram.overallStatus).toBe("COMPLETED");
  });

  it("21. users without audit permission are refused on the backend, and the refusal is recorded", async () => {
    const role = await db.role.findFirst({ where: { code: "HR_EXECUTIVE" } });
    const created = await admin.post("/api/users", { name: `${TAG} exec`, email: `${TAG}.exec@example.test`, password: PASSWORD, roleId: role!.id, locationId: ids.dav });
    expect([200, 201]).toContain(created.status);
    ids.user = ((await created.json()) as { id: number }).id;
    const exec = new Client();
    expect((await exec.post("/api/auth/login", { email: `${TAG}.exec@example.test`, password: PASSWORD })).status).toBe(200);
    expect((await exec.get("/api/audit/events")).status).toBe(403);
    expect((await exec.get("/api/audit/summary")).status).toBe(403);
    expect((await exec.get("/api/audit/reports?report=user-activity&format=csv")).status).toBe(403);
    expect((await exec.get("/api/audit/integrity")).status).toBe(403);
    await wait(300);
    const denied = await events("actorUserId = ? AND eventType = 'ACCESS_DENIED'", [ids.user]);
    expect(denied.length).toBeGreaterThanOrEqual(1);
  });

  it("22. audit history cannot be modified or deleted through the API or directly", async () => {
    const [first] = await events("registrationId = ?", [ids.registration]);
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const res = await admin.request(`/api/audit/events/${first.id}`, { method, json: {} });
      expect(res.status).toBe(405);
    }
    const triggers = await query<{ n: number }[]>("SELECT COUNT(*) AS n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() AND EVENT_OBJECT_TABLE = 'audit_transaction_logs'");
    if (Number(triggers[0].n) > 0) {
      await expect(query("UPDATE audit_transaction_logs SET description = 'x' WHERE id = ?", [first.id])).rejects.toThrow(/append-only/);
      await expect(query("DELETE FROM audit_transaction_logs WHERE id = ?", [first.id])).rejects.toThrow(/append-only/);
    }
    const integrity = await admin.get("/api/audit/integrity");
    expect(integrity.status).toBe(200);
    const report = (await integrity.json()) as { ok: boolean; checked: number; problems: unknown[] };
    expect(report.problems).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.checked).toBeGreaterThan(10);
  });

  it("dashboard summary and filtered list come from the ledger", async () => {
    const summary = (await (await admin.get("/api/audit/summary")).json()) as Record<string, number>;
    expect(summary.totalActivities).toBeGreaterThan(0);
    expect(summary.idCardsDownloaded).toBeGreaterThan(0);
    const list = (await (await admin.get(`/api/audit/events?employeeCode=${encodeURIComponent("")}&transactionId=${tx}&sort=occurredAt&dir=asc`)).json()) as { rows: { eventType: string }[]; total: number };
    expect(list.rows[0].eventType).toBe("REGISTRATION_FORM_OPENED");
    const report = await admin.get(`/api/audit/reports?report=lifecycle&format=xlsx&employeeId=${ids.employee}`);
    expect(report.status).toBe(200);
    expect(report.headers.get("content-type")).toContain("spreadsheet");
    await report.arrayBuffer();
  });
});
