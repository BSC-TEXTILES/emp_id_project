import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../lib/db";

const BASE = process.env.BSC_TEST_BASE_URL || "http://127.0.0.1:3000";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAADIAAAAyCAIAAACRXR/mAAAARklEQVR4nO3OMQ0AIBAAsdeEJsQiCwPs3NCkAjpnr6D5PtDS0tLS0mrQ0tIq0NLSKtDS0irQ0tIq0NLSKtDS0iqY74Nn6wIQm1q8kBL8zwAAAABJRU5ErkJggg==",
  "base64",
);

class Client {
  cookie = "";

  async request(path: string, init: RequestInit & { json?: unknown } = {}) {
    const headers = new Headers(init.headers);
    headers.set("x-requested-with", "bsc-hrms");
    if (this.cookie) headers.set("cookie", this.cookie);
    if (init.json !== undefined) headers.set("content-type", "application/json");
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
      redirect: "manual",
    });
    const setCookies = res.headers.getSetCookie?.() ?? [];
    for (const cookie of setCookies) {
      const [pair] = cookie.split(";");
      const [name, value] = pair.split("=");
      if (name === "bsc_session") this.cookie = `bsc_session=${value}`;
    }
    return res;
  }

  get(path: string, headers?: Record<string, string>) {
    return this.request(path, { headers });
  }
  post(path: string, json?: unknown) {
    return this.request(path, { method: "POST", json });
  }
  patch(path: string, json?: unknown) {
    return this.request(path, { method: "PATCH", json });
  }
  delete(path: string) {
    return this.request(path, { method: "DELETE" });
  }
}

const admin = new Client();
const suffix = `${Date.now()}`.slice(-7);
let departmentId = 0;
let sectionId = 0;
let subsectionId = 0;
let secondDepartmentId = 0;
let secondSectionId = 0;
let registrationId = 0;
let employeeId = 0;
let secondRegistrationId = 0;
let mobileCounter = 0;
let originalLanguage = "en";

function uniqueMobile() {
  mobileCounter += 1;
  const tail = `${suffix}${String(mobileCounter).padStart(3, "0")}`.slice(-9);
  return `9${tail}`;
}

function randomIp() {
  return `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;
}

async function loginClient(email: string, password: string) {
  const client = new Client();
  const response = await client.request("/api/auth/login", {
    method: "POST",
    json: { email, password },
    headers: { "x-forwarded-for": randomIp() },
  });
  return { client, response };
}

type Hierarchy = {
  stores: { id: number; name: string }[];
  floors: { id: number; name: string; locationId: number }[];
  departments: {
    id: number;
    name: string;
    sections: { id: number; name: string; subsections: { id: number; name: string }[] }[];
  }[];
};

async function submitRegistration(fields: Record<string, string>) {
  const form = new FormData();
  const base: Record<string, string> = {
    fullName: "QA Enhancement",
    fatherName: "QA Father",
    mobile: uniqueMobile(),
    currentAddress: "Fallback address",
    ...fields,
  };
  for (const [key, value] of Object.entries(base)) form.append(key, value);
  form.append("photo", new Blob([PNG], { type: "image/png" }), "photo.png");
  return admin.request("/api/registrations", {
    method: "POST",
    body: form,
    headers: {
      "x-forwarded-for": randomIp(),
    },
  });
}

beforeAll(async () => {
  const health = await fetch(`${BASE}/login`);
  if (!health.ok) throw new Error(`App is not running at ${BASE}`);
  const { client, response } = await loginClient("admin@bsctextiles.com", "Admin@12345");
  if (!response.ok) throw new Error("Admin login failed");
  admin.cookie = client.cookie;
  const data = (await response.json()) as { language?: string };
  originalLanguage = data.language ?? "en";
});

afterAll(async () => {
  if (employeeId) await db.employee.deleteMany({ where: { id: employeeId } });
  await db.employeeRegistration.deleteMany({
    where: { id: { in: [registrationId, secondRegistrationId].filter(Boolean) } },
  });
  if (subsectionId) await db.subsection.deleteMany({ where: { id: subsectionId } });
  if (sectionId) await db.employeeSection.deleteMany({ where: { id: sectionId } });
  if (secondSectionId) await db.employeeSection.deleteMany({ where: { id: secondSectionId } });
  if (departmentId) await db.department.deleteMany({ where: { id: departmentId } });
  if (secondDepartmentId) await db.department.deleteMany({ where: { id: secondDepartmentId } });
  await db.translation.deleteMany({ where: { key: "dashboard.subtitle", locale: "kn" } });
  await db.user.updateMany({ where: { email: "admin@bsctextiles.com" }, data: { language: originalLanguage } });
});

describe("organisation catalogue and management API", () => {
  it("serves the textile catalogue with sections and subsections", async () => {
    const res = await admin.get("/api/org/hierarchy?includeInactive=1");
    expect(res.status).toBe(200);
    const hierarchy = (await res.json()) as Hierarchy;
    const sarees = hierarchy.departments.find((department) => department.name === "Sarees");
    expect(sarees).toBeTruthy();
    expect(sarees?.sections[0]?.name).toBe("Saree Collection");
    expect(sarees?.sections[0]?.subsections.map((subsection) => subsection.name)).toContain("Silk");
    expect(hierarchy.departments.filter((department) => department.name === "Sarees")).toHaveLength(1);
  });

  it("creates departments, sections and subsections and blocks duplicates", async () => {
    const department = await admin.post("/api/org/departments", { name: `QA Dept ${suffix}`, nameKn: `QA ಇಲಾಖೆ ${suffix}`, sortOrder: 99 });
    expect(department.status).toBe(201);
    departmentId = ((await department.json()) as { id: number }).id;

    const section = await admin.post("/api/org/sections", { name: "QA Section", departmentId });
    expect(section.status).toBe(201);
    sectionId = ((await section.json()) as { id: number }).id;

    const subsection = await admin.post("/api/org/subsections", { name: "QA Subsection", sectionId });
    expect(subsection.status).toBe(201);
    subsectionId = ((await subsection.json()) as { id: number }).id;

    const duplicate = await admin.post("/api/org/sections", { name: "QA Section", departmentId });
    expect(duplicate.status).toBe(409);

    const second = await admin.post("/api/org/departments", { name: `QA Dept Two ${suffix}`, sortOrder: 99 });
    expect(second.status).toBe(201);
    secondDepartmentId = ((await second.json()) as { id: number }).id;
    const secondSection = await admin.post("/api/org/sections", { name: "QA Section Two", departmentId: secondDepartmentId });
    expect(secondSection.status).toBe(201);
    secondSectionId = ((await secondSection.json()) as { id: number }).id;
  });

  it("rejects a subsection that does not belong to the selected section", async () => {
    const hierarchy = (await (await admin.get("/api/org/hierarchy")).json()) as Hierarchy;
    const sareeSection = hierarchy.departments.find((department) => department.name === "Sarees")!.sections[0];

    const res = await submitRegistration({
      dateOfBirth: "1990-01-15",
      sectionId: String(sareeSection.id),
      subsectionId: String(subsectionId),
      departmentId: String(departmentId),
    });
    expect(res.status).toBe(422);
    const data = (await res.json()) as { error?: string; details?: Record<string, string> };
    expect(data.error).toBeTruthy();
    expect(JSON.stringify(data)).toContain("subsection");
  });

  it("rejects inactive departments for new assignments", async () => {
    const deactivate = await admin.request(`/api/org/departments`, {
      method: "PATCH",
      json: { id: departmentId, name: `QA Dept ${suffix}`, isActive: false, sortOrder: 99 },
    });
    expect(deactivate.status).toBe(200);

    const res = await submitRegistration({ departmentId: String(departmentId) });
    expect(res.status).toBe(422);

    const reactivate = await admin.request(`/api/org/departments`, {
      method: "PATCH",
      json: { id: departmentId, name: `QA Dept ${suffix}`, isActive: true, sortOrder: 99 },
    });
    expect(reactivate.status).toBe(200);
  });

  it("blocks cross-site writes without the origin / requested-with signal", async () => {
    const res = await fetch(`${BASE}/api/org/departments`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: admin.cookie },
      body: JSON.stringify({ name: "CSRF attempt" }),
    });
    expect(res.status).toBe(403);
  });

  it("requires authentication for hierarchy management", async () => {
    const res = await fetch(`${BASE}/api/org/hierarchy`);
    expect(res.status).toBe(401);
  });
});

describe("employee registration with twin addresses", () => {
  it("stores permanent and present addresses and carries them through approval", async () => {
    const res = await submitRegistration({
      departmentId: String(departmentId),
      sectionId: String(sectionId),
      subsectionId: String(subsectionId),
      dateOfBirth: "1990-01-15",
      currentAddress: "Composed by the form",
      presentHouse: "12/A",
      presentStreet: "MG Road",
      presentArea: "Shivajinagar",
      presentCity: "Bengaluru",
      presentDistrict: "Bengaluru Urban",
      presentState: "Karnataka",
      presentPincode: "560001",
      presentCountry: "India",
      presentLatitude: "12.9716",
      presentLongitude: "77.5946",
      presentPlaceId: "ChIJ_present_test",
      permanentHouse: "7",
      permanentStreet: "Station Road",
      permanentCity: "Hubballi",
      permanentDistrict: "Dharwad",
      permanentState: "Karnataka",
      permanentPincode: "580020",
      permanentCountry: "India",
      sameAsPermanent: "false",
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as { id: number; referenceNo: string };
    registrationId = data.id;

    const detail = await admin.get(`/api/registrations/${registrationId}`);
    expect(detail.status).toBe(200);
    const registration = (await detail.json()) as Record<string, unknown>;
    expect(registration.presentCity).toBe("Bengaluru");
    expect(registration.presentPincode).toBe("560001");
    expect(registration.presentPlaceId).toBe("ChIJ_present_test");
    expect(registration.permanentCity).toBe("Hubballi");
    expect(registration.subsectionId).toBe(subsectionId);
    expect(registration.currentAddress).toContain("MG Road");

    const approval = await admin.patch(`/api/registrations/${registrationId}`, { action: "APPROVE" });
    expect(approval.status).toBe(200);
    const approved = (await approval.json()) as { employeeId: number };
    employeeId = approved.employeeId;

    const employee = (await (await admin.get(`/api/employees/${employeeId}`)).json()) as Record<string, unknown>;
    expect(employee.presentCity).toBe("Bengaluru");
    expect(employee.permanentCity).toBe("Hubballi");
    expect(employee.subsectionId).toBe(subsectionId);
    expect(employee.sectionId).toBe(sectionId);
  });

  it("enforces same-as-permanent on the server", async () => {
    const res = await submitRegistration({
      dateOfBirth: "1992-03-20",
      sameAsPermanent: "true",
      permanentHouse: "9",
      permanentStreet: "Court Road",
      permanentCity: "Belagavi",
      permanentState: "Karnataka",
      permanentPincode: "590001",
      permanentCountry: "India",
      presentCity: "Ignored City",
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as { id: number };
    secondRegistrationId = data.id;

    const detail = (await (await admin.get(`/api/registrations/${secondRegistrationId}`)).json()) as Record<string, unknown>;
    expect(detail.presentCity).toBe("Belagavi");
    expect(detail.presentHouse).toBe("9");
    expect(detail.sameAsPermanent).toBe(true);
  });

  it("preserves stored addresses when an unrelated employee field is edited", async () => {
    const before = (await (await admin.get(`/api/employees/${employeeId}`)).json()) as Record<string, unknown>;
    const res = await admin.patch(`/api/employees/${employeeId}`, {
      fullName: before.fullName,
      fatherName: before.fatherName,
      mobile: before.mobile,
      currentAddress: before.currentAddress,
      skills: "Billing, POS",
    });
    expect(res.status).toBe(200);

    const after = (await (await admin.get(`/api/employees/${employeeId}`)).json()) as Record<string, unknown>;
    expect(after.presentCity).toBe("Bengaluru");
    expect(after.permanentCity).toBe("Hubballi");
    expect(after.skills).toBe("Billing, POS");
    expect(after.departmentId).toBe(departmentId);
  });

  it("transfers the employee and records assignment history", async () => {
    const res = await admin.post(`/api/employees/${employeeId}/transfer`, {
      departmentId: secondDepartmentId,
      sectionId: secondSectionId,
      reason: "QA transfer",
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { fromPath: string; toPath: string; historyId: number };
    expect(data.fromPath).toContain(`QA Dept ${suffix}`);
    expect(data.toPath).toContain(`QA Dept Two ${suffix}`);
    expect(data.historyId).toBeGreaterThan(0);

    const history = (await (await admin.get(`/api/employees/${employeeId}/transfer`)).json()) as { id: number; reason: string | null }[];
    expect(history[0]?.reason).toBe("QA transfer");

    const employee = (await (await admin.get(`/api/employees/${employeeId}`)).json()) as Record<string, unknown>;
    expect(employee.departmentId).toBe(secondDepartmentId);
    expect(employee.subsectionId).toBeNull();
  });

  it("refuses to delete organisation records that are in use", async () => {
    // Create an employee assigned to the department/section/subsection
    const res = await submitRegistration({
      dateOfBirth: "1990-01-15",
      departmentId: String(departmentId),
      sectionId: String(sectionId),
      subsectionId: String(subsectionId),
    });
    expect(res.status).toBe(201);
    const { id: empId } = (await res.json()) as { id: number };
    const approval = await admin.patch(`/api/registrations/${empId}`, { action: "APPROVE" });
    expect(approval.status).toBe(200);
    const { employeeId: approvedEmpId } = (await approval.json()) as { employeeId: number };

    // Now try to delete - should fail with 409
    expect((await admin.delete(`/api/org/departments?id=${departmentId}`)).status).toBe(409);
    expect((await admin.delete(`/api/org/sections?id=${sectionId}`)).status).toBe(409);
    expect((await admin.delete(`/api/org/subsections?id=${subsectionId}`)).status).toBe(409);

    // Clean up - delete the employee first, then the org records
    await admin.delete(`/api/employees/${approvedEmpId}`);
  });
});

describe("language preferences and translations", () => {
  it("saves the language preference on the user profile and sets the cookie", async () => {
    const res = await admin.patch("/api/preferences/language", { locale: "kn" });
    expect(res.status).toBe(200);
    expect((await res.json()).locale).toBe("kn");
    const user = await db.user.findUnique({ where: { email: "admin@bsctextiles.com" }, select: { language: true } });
    expect(user?.language).toBe("kn");

    const { response } = await loginClient("admin@bsctextiles.com", "Admin@12345");
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie?.().some((cookie) => cookie.startsWith("bsc_locale=kn"))).toBe(true);

    await admin.patch("/api/preferences/language", { locale: "en" });
  });

  it("renders Kannada interface text when the locale cookie is set", async () => {
    const res = await fetch(`${BASE}/register`, { headers: { cookie: "bsc_locale=kn" } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('lang="kn"');
    expect(html).toContain("ಹೊಸ ನೌಕರ ನೋಂದಣಿ");
    expect(html).toContain("ನೌಕರ ಸ್ವಯಂ ನೋಂದಣಿ");

    const dashboard = await fetch(`${BASE}/dashboard`, {
      headers: { cookie: `${admin.cookie}; bsc_locale=kn` },
    });
    expect(dashboard.status).toBe(200);
    expect(await dashboard.text()).toContain("ಡ್ಯಾಶ್‌ಬೋರ್ಡ್");
  });

  it("stores and returns manual translation overrides", async () => {
    const list = await admin.get("/api/translations?locale=kn");
    expect(list.status).toBe(200);
    const data = (await list.json()) as { totalKeys: number; rows: unknown[] };
    expect(data.totalKeys).toBeGreaterThan(100);

    const saved = await admin.post("/api/translations", {
      locale: "kn",
      key: "dashboard.subtitle",
      value: "QA ಪರಿವೀರ್ತ ಶೀರ್ಷಿಕೆ",
      reviewed: true,
    });
    expect(saved.status).toBe(200);

    const html = await (await fetch(`${BASE}/dashboard`, { headers: { cookie: `${admin.cookie}; bsc_locale=kn` } })).text();
    expect(html).toContain("QA ಪರಿವೀರ್ತ ಶೀರ್ಷಿಕೆ");

    await db.translation.deleteMany({ where: { locale: "kn", key: "dashboard.subtitle" } });
  });

  it("requires settings permission to manage translations", async () => {
    const res = await fetch(`${BASE}/api/translations?locale=kn`);
    expect(res.status).toBe(401);
  });
});

describe("Google address endpoints degrade gracefully", () => {
  it("returns a structured, non-crashing response from autocomplete", async () => {
    const res = await admin.post("/api/places/autocomplete", { input: "MG Road Bengaluru" });
    expect([200, 429, 502, 503]).toContain(res.status);
    const data = (await res.json()) as { configured?: boolean; suggestions?: unknown[]; error?: string; message?: string };
    expect(Array.isArray(data.suggestions) || typeof data.configured === "boolean").toBe(true);
    if (data.configured === false) {
      expect(data.message).toBeTruthy();
      expect(data.suggestions).toEqual([]);
    }
  });

  it("rejects an invalid place id without contacting Google", async () => {
    const res = await admin.post("/api/places/details", { placeId: "!!" });
    expect(res.status).toBe(422);
  });
});
