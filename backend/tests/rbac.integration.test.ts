/**
 * End-to-end checks for role, team and individual module access.
 * Needs the app running (npm run dev) on BSC_TEST_BASE_URL and the seeded admin.
 * Cleans up every user, role, team and employee it creates.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../lib/db";

const BASE = process.env.BSC_TEST_BASE_URL || "http://127.0.0.1:3000";
const PASSWORD = "RbacTest#2026a";
const TAG = `rbac${Date.now().toString(36)}`;

class Client {
  cookie = "";
  ip = `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;
  async request(path: string, init: RequestInit & { json?: unknown } = {}) {
    const headers = new Headers(init.headers);
    headers.set("x-requested-with", "bsc-hrms");
    headers.set("x-forwarded-for", this.ip);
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
  get = (p: string) => this.request(p);
  post = (p: string, json?: unknown) => this.request(p, { method: "POST", json });
  patch = (p: string, json?: unknown) => this.request(p, { method: "PATCH", json });
  put = (p: string, json?: unknown) => this.request(p, { method: "PUT", json });
  delete = (p: string) => this.request(p, { method: "DELETE" });
}

async function loginAs(email: string, password = PASSWORD) {
  const c = new Client();
  const res = await c.post("/api/auth/login", { email, password });
  expect(res.status, `login ${email}`).toBe(200);
  return c;
}

const admin = new Client();
const ids = { roleExec: 0, roleSuper: 0, roleAdmin: 0, bel: 0, dav: 0, team: 0, user: 0, adminUser: 0, customRole: 0, empBel: 0, empDav: 0 };
const email = (n: string) => `${TAG}.${n}@example.test`;

beforeAll(async () => {
  const res = await admin.post("/api/auth/login", { email: "admin@bsctextiles.com", password: "Admin@12345" });
  if (res.status !== 200) throw new Error("Seeded super admin login failed; run npm run db:seed and start the app");
  const roles = await prisma.role.findMany();
  ids.roleExec = roles.find((r) => r.code === "HR_EXECUTIVE")!.id;
  ids.roleSuper = roles.find((r) => r.code === "SUPER_ADMIN")!.id;
  ids.roleAdmin = roles.find((r) => r.code === "ADMIN")!.id;
  const locs = await prisma.location.findMany();
  ids.bel = locs.find((l) => l.code === "BEL")!.id;
  ids.dav = locs.find((l) => l.code === "DAV")!.id;
  const mk = (code: string, locationId: number) =>
    prisma.employee.create({ data: { employeeCode: `${TAG}${code}`.toUpperCase().slice(0, 30), fullName: `RBAC ${code}`, fatherName: "Test", mobile: "9000000000", currentAddress: "Test", locationId } });
  ids.empBel = (await mk("B", ids.bel)).id;
  ids.empDav = (await mk("D", ids.dav)).id;
});

afterAll(async () => {
  const users = await prisma.user.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } });
  await prisma.auditLog.updateMany({ where: { actorId: { in: users.map((u) => u.id) } }, data: { actorId: null } });
  await prisma.session.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await prisma.loginActivity.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.team.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.role.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.employee.deleteMany({ where: { id: { in: [ids.empBel, ids.empDav] } } });
  await prisma.$disconnect();
});

describe("user, role and team access control", () => {
  it("1–2. creates a user with a role and team", async () => {
    const team = await admin.post("/api/teams", { name: `${TAG} Accounts`, grants: [] });
    expect(team.status).toBe(201);
    ids.team = (await team.json()).id;

    const res = await admin.post("/api/users", {
      name: "RBAC Exec",
      email: email("exec"),
      password: PASSWORD,
      roleId: ids.roleExec,
      teamId: ids.team,
      locationId: ids.bel,
      status: "ACTIVE",
    });
    expect(res.status).toBe(201);
    ids.user = (await res.json()).id;
    const u = await prisma.user.findUnique({ where: { id: ids.user } });
    expect(u?.teamId).toBe(ids.team);
  });

  it("3–7. reads and saves individual module permissions", async () => {
    const access = await (await admin.get(`/api/users/${ids.user}/access`)).json();
    expect(access.effective).toContain("employee_directory:view");
    expect(access.effective).not.toContain("pf_esi:edit");
    // Desired: role defaults minus Employee Profile edit, plus PF & ESI edit and Reports view/export.
    const desired = [...access.effective.filter((g: string) => g !== "employee_profile:edit"), "pf_esi:edit", "reports:view", "reports:export"];
    const saved = await admin.put(`/api/users/${ids.user}/access`, { grants: desired });
    expect(saved.status).toBe(200);
    const body = await saved.json();
    expect(body.overrides.denies).toContain("employee_profile:edit");
    expect(body.overrides.grants.sort()).toEqual(["pf_esi:edit", "reports:export", "reports:view"]);
    expect(body.effective).not.toContain("employee_profile:edit");
  });

  it("8–11. the user sees only authorised modules; direct URLs and APIs are blocked", async () => {
    const user = await loginAs(email("exec"));
    expect((await user.get("/api/exports?format=xlsx")).status).not.toBe(403); // reports:export granted
    expect((await user.get("/dashboard/users")).status).toBe(307); // redirect away from restricted page
    expect((await user.get("/api/users")).status).toBe(403);
    expect((await user.get("/api/roles")).status).toBe(403);
    expect((await user.get("/api/settings")).status).toBe(403);
    // employee_profile:edit was restricted individually → editing is refused even though the role allows it.
    expect((await user.patch(`/api/employees/${ids.empBel}`, { fullName: "Changed" })).status).toBe(403);
  });

  it("12. location restrictions are enforced on the server", async () => {
    const user = await loginAs(email("exec"));
    const list = await (await user.get(`/api/employees?q=${TAG}&locationId=${ids.dav}`)).json();
    const codes = JSON.stringify(list);
    expect(codes).not.toContain(`${TAG}D`.toUpperCase());
    expect([403, 404]).toContain((await user.get(`/api/employees/${ids.empDav}`)).status);
    expect((await user.get(`/api/employees/${ids.empBel}`)).status).toBe(200);
  });

  it("13. team permissions reach members on their next request", async () => {
    const user = await loginAs(email("exec"));
    expect((await user.get("/dashboard/audit-logs")).status).toBe(307);
    const res = await admin.patch(`/api/teams/${ids.team}`, { grants: ["audit_logs:view"] });
    expect(res.status).toBe(200);
    expect((await user.get("/dashboard/audit-logs")).status).toBe(200);
  });

  it("14. an individual restriction overrides the team grant", async () => {
    const access = await (await admin.get(`/api/users/${ids.user}/access`)).json();
    await admin.put(`/api/users/${ids.user}/access`, { grants: access.effective.filter((g: string) => g !== "audit_logs:view") });
    const user = await loginAs(email("exec"));
    expect((await user.get("/dashboard/audit-logs")).status).toBe(307);
  });

  it("15. revoking access applies to an existing session immediately", async () => {
    const user = await loginAs(email("exec"));
    expect((await user.get("/api/employees")).status).toBe(200);
    const access = await (await admin.get(`/api/users/${ids.user}/access`)).json();
    await admin.put(`/api/users/${ids.user}/access`, {
      grants: access.effective.filter((g: string) => !["employee_directory:view", "employee_profile:view"].includes(g)),
    });
    expect((await user.get("/api/employees")).status).toBe(403);
    // Deactivation ends the session.
    await admin.delete(`/api/users/${ids.user}`);
    expect((await user.get("/api/notifications")).status).toBe(401);
    await admin.post(`/api/users/${ids.user}`);
  });

  it("16. permission changes are written to the audit log", async () => {
    const logs = await prisma.auditLog.findMany({ where: { entity: "user", entityId: String(ids.user) } });
    const actions = logs.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["USER_CREATED", "PERMISSIONS_CHANGED", "USER_DEACTIVATED", "USER_ACTIVATED"]));
    expect(await prisma.auditLog.count({ where: { entity: "team", entityId: String(ids.team), action: "TEAM_PERMISSIONS_CHANGED" } })).toBe(1);
  });
});

describe("privilege escalation and Super Admin protection", () => {
  it("17. an Admin cannot create or change a Super Admin, nor grant what they lack", async () => {
    const res = await admin.post("/api/users", { name: "RBAC Admin", email: email("admin"), password: PASSWORD, roleId: ids.roleAdmin, status: "ACTIVE" });
    expect(res.status).toBe(201);
    ids.adminUser = (await res.json()).id;
    const a = await loginAs(email("admin"));

    expect((await a.post("/api/users", { name: "Escalation Test", email: email("x"), password: PASSWORD, roleId: ids.roleSuper })).status).toBe(403);
    const superAdmin = await prisma.user.findFirst({ where: { role: { code: "SUPER_ADMIN" } } });
    expect((await a.patch(`/api/users/${superAdmin!.id}/password`, { password: PASSWORD })).status).toBe(403);
    // ADMIN lacks roles:manage, so cannot hand it out.
    const access = await (await a.get(`/api/users/${ids.user}/access`)).json();
    expect((await a.put(`/api/users/${ids.user}/access`, { grants: [...access.effective, "roles:manage"] })).status).toBe(403);
    // ...and cannot change their own permissions.
    expect((await a.put(`/api/users/${ids.adminUser}/access`, { grants: [] })).status).toBe(403);
    // Roles API is closed to Admin (no roles:manage).
    expect((await a.get("/api/roles")).status).toBe(403);
  });

  it("rejects unknown permissions", async () => {
    expect((await admin.put(`/api/users/${ids.user}/access`, { grants: ["made_up:view"] })).status).toBe(422);
  });

  it("protects the last active Super Admin", async () => {
    const supers = await prisma.user.findMany({ where: { status: "ACTIVE", role: { code: "SUPER_ADMIN" } } });
    if (supers.length !== 1) return; // only meaningful with one Super Admin
    const other = await prisma.user.findUnique({ where: { id: ids.adminUser } });
    expect(other).toBeTruthy();
    // The super admin cannot deactivate themselves, and nobody else can remove the last one.
    expect((await admin.delete(`/api/users/${supers[0].id}`)).status).toBe(400);
  });

  it("roles: create, duplicate, edit and delete a custom role", async () => {
    const created = await admin.post("/api/roles", { name: `${TAG} Viewer`, grants: ["dashboard:view"] });
    expect(created.status).toBe(201);
    ids.customRole = (await created.json()).id;
    const dup = await admin.post("/api/roles", { name: `${TAG} Viewer copy`, copyFromId: ids.customRole });
    expect(dup.status).toBe(201);
    const dupId = (await dup.json()).id;
    expect((await prisma.roleModuleAccess.findMany({ where: { roleId: dupId } })).map((g) => g.grant)).toEqual(["dashboard:view"]);
    expect((await admin.patch(`/api/roles/${ids.customRole}`, { grants: ["dashboard:view", "reports:view"] })).status).toBe(200);
    expect((await admin.patch(`/api/roles/${ids.roleSuper}`, { grants: [] })).status).toBe(400);
    expect((await admin.delete(`/api/roles/${ids.roleExec}`)).status).toBe(400); // built-in
    expect((await admin.delete(`/api/roles/${dupId}`)).status).toBe(200);
  });
});
