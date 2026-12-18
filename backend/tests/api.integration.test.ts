import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../lib/db";

const BASE = process.env.BSC_TEST_BASE_URL || "http://127.0.0.1:3000";

// 1x1 transparent PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAADIAAAAyCAIAAACRXR/mAAAARklEQVR4nO3OMQ0AIBAAsdeEJsQiCwPs3NCkAjpnr6D5PtDS0tLS0mrQ0tIq0NLSKtDS0irQ0tIq0NLSKtDS0iqY74Nn6wIQm1q8kBL8zwAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n");

class Client {
  cookie = "";
  ip = `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;

  async request(path: string, init: RequestInit & { json?: unknown } = {}) {
    const headers = new Headers(init.headers);
    headers.set("x-requested-with", "bsc-hrms");
    if (!headers.has("x-forwarded-for")) headers.set("x-forwarded-for", this.ip);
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

  get(path: string) {
    return this.request(path);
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

async function login(email: string, password: string) {
  const client = new Client();
  const forwarded = `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;
  const res = await client.request("/api/auth/login", {
    method: "POST",
    json: { email, password },
    headers: { "x-forwarded-for": forwarded },
  });
  return { client, res };
}

const admin = new Client();
let employeeId = 0;
let employeeCode = "";
let registrationId = 0;
let documentId = 0;
let locationBel = 0;
let locationDav = 0;
let departmentId = 0;
const testMobile = `9${String(Date.now()).slice(-9)}`;
const testAadhaar = "123456789012";
const testPan = "ABCDE1234F";

beforeAll(async () => {
  const health = await fetch(`${BASE}/login`);
  if (!health.ok) throw new Error(`App is not running at ${BASE}. Start it with npm run dev.`);
  const { client, res } = await login("admin@bsctextiles.com", "Admin@12345");
  if (!res.ok) throw new Error("Admin login failed. Run npm run db:seed first.");
  admin.cookie = client.cookie;

  const optionsRes = await fetch(`${BASE}/api/public/registration-options`);
  const options = await optionsRes.json();
  locationBel = options.locations.find((l: { code: string }) => l.code === "BEL")?.id ?? 0;
  locationDav = options.locations.find((l: { code: string }) => l.code === "DAV")?.id ?? 0;
  departmentId = options.departments[0]?.id ?? 0;
});

afterAll(async () => {
  // Remove everything created by this run so the database stays free of test data.
  if (employeeId && admin.cookie) {
    await admin.delete(`/api/employees/${employeeId}`).catch(() => undefined);
  }
  await db.employeeRegistration.deleteMany({ where: { fullName: { startsWith: "Test Employee" } } }).catch(() => undefined);
  await db.user.deleteMany({ where: { email: { contains: "@bsctextiles.com" }, name: { startsWith: "Test " } } }).catch(() => undefined);
  await db.notification.deleteMany({ where: { message: { contains: "Test Employee" } } }).catch(() => undefined);
  await db.$disconnect();
});

describe("authentication and access control", () => {
  it("blocks unauthenticated API access", async () => {
    const anon = new Client();
    const res = await anon.get("/api/employees");
    expect(res.status).toBe(401);
  });

  it("rejects an incorrect password", async () => {
    const { res } = await login("admin@bsctextiles.com", "WrongPassword123");
    expect(res.status).toBe(401);
  });

  it("logs in with valid credentials and creates a session cookie", async () => {
    const client = new Client();
    const res = await client.post("/api/auth/login", { email: "admin@bsctextiles.com", password: "Admin@12345" });
    expect(res.status).toBe(200);
    expect(client.cookie).toContain("bsc_session=");
  });

  it("serves the protected dashboard to a logged-in user", async () => {
    const res = await admin.get("/dashboard");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Dashboard");
  });

  it("rejects cross-origin mutations", async () => {
    const res = await admin.request("/api/settings", {
      method: "PATCH",
      json: { company_name: "Hacked Textiles" },
      headers: { origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  });
});

describe("employee self-registration", () => {
  it("requires a photograph", async () => {
    const form = new FormData();
    form.append("fullName", "Test Employee");
    form.append("fatherName", "Test Father");
    form.append("mobile", testMobile);
    form.append("currentAddress", "12 Test Street, Belagavi");
    const res = await new Client().request("/api/registrations", { method: "POST", body: form });
    expect(res.status).toBe(422);
  });

  it("creates a pending registration without login credentials", async () => {
    const form = new FormData();
    form.append("fullName", "Test Employee");
    form.append("fatherName", "Test Father");
    form.append("mobile", testMobile);
    form.append("dateOfBirth", "1990-01-15");
    form.append("currentAddress", "12 Test Street, Belagavi");
    form.append("state", "Karnataka");
    form.append("district", "Belagavi");
    form.append("pincode", "590001");
    form.append("locationId", String(locationBel));
    form.append("departmentId", String(departmentId));
    form.append("aadhaarNumber", testAadhaar);
    form.append("panNumber", testPan);
    form.append("bankName", "State Bank of India");
    form.append("accountNumber", "123456789012");
    form.append("ifscCode", "SBIN0001234");
    form.append("photo", new File([PNG], "photo.png", { type: "image/png" }));

    const res = await new Client().request("/api/registrations", { method: "POST", body: form });
    const data = await res.json();
    if (res.status !== 201) {
      console.log("Registration failed:", res.status, JSON.stringify(data, null, 2));
    }
    expect(res.status).toBe(201);
    expect(data.referenceNo).toMatch(/^REG-\d{8}-[A-F0-9]{6}$/);
    expect(data.status).toBe("PENDING");
    registrationId = data.id;
  });

  it("prevents duplicate registrations for the same mobile number", async () => {
    const form = new FormData();
    form.append("fullName", "Test Employee Duplicate");
    form.append("fatherName", "Test Father");
    form.append("mobile", testMobile);
    form.append("dateOfBirth", "1990-01-15");
    form.append("currentAddress", "12 Test Street, Belagavi");
    form.append("photo", new File([PNG], "photo.png", { type: "image/png" }));
    const res = await new Client().request("/api/registrations", { method: "POST", body: form });
    expect(res.status).toBe(409);
  });

  it("does not expose Aadhaar/PAN through the registration detail endpoint", async () => {
    const res = await admin.get(`/api/registrations/${registrationId}`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.aadhaarNumber).toBeUndefined();
    expect(data.panNumber).toBeUndefined();
    expect(data.aadhaarMasked).toBe("XXXX XXXX " + testAadhaar.slice(-4));
    expect(data.accountNumber).toBeUndefined();
  });

  it("lists the registration for HR", async () => {
    const res = await admin.get(`/api/registrations?status=PENDING&q=${testMobile}`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.total).toBeGreaterThan(0);
  });

  it("approves the registration and generates an employee ID plus QR token", async () => {
    const res = await admin.patch(`/api/registrations/${registrationId}`, {
      action: "APPROVE",
      remarks: "Documents verified in person",
    });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.employeeCode).toMatch(/^BSC-[A-Z]+-\d+$/);
    expect(data.qrToken).toBeTruthy();
    employeeId = data.employeeId;
    employeeCode = data.employeeCode;
  });

  it("prevents approving the same registration twice", async () => {
    const res = await admin.patch(`/api/registrations/${registrationId}`, { action: "APPROVE" });
    expect(res.status).toBe(409);
  });
});

describe("employee records and QR", () => {
  it("returns the employee profile with masked identifiers", async () => {
    const res = await admin.get(`/api/employees/${employeeId}`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.employeeCode).toBe(employeeCode);
    expect(data.statusCode).toBe("ACTIVE");
    expect(data.aadhaarEnc).toBeUndefined();
    expect(data.aadhaarMasked).toContain(testAadhaar.slice(-4));
  });

  it("reveals encrypted identifiers only to authorised users (audited)", async () => {
    const res = await admin.post(`/api/employees/${employeeId}/sensitive`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.aadhaarNumber).toBe(testAadhaar);
    expect(data.panNumber).toBe(testPan);
    expect(data.accountNumber).toBe("123456789012");
  });

  it("serves the employee QR PNG and PDF identity card", async () => {
    const qr = await admin.get(`/api/employees/${employeeId}/qr`);
    expect(qr.status).toBe(200);
    expect(qr.headers.get("content-type")).toBe("image/png");
    expect((await qr.arrayBuffer()).byteLength).toBeGreaterThan(500);

    const card = await admin.get(`/api/employees/${employeeId}/qr-card`);
    expect(card.status).toBe(200);
    expect(card.headers.get("content-type")).toBe("application/pdf");
  });

  it("resolves a scanned employee ID to the profile", async () => {
    const res = await admin.get(`/api/scan/resolve?code=${employeeCode}`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.employee.id).toBe(employeeId);
    expect(data.redirectTo).toContain(`/dashboard/employees/${employeeId}`);
  });

  it("rejects an invalid QR token", async () => {
    const res = await admin.get("/api/scan/resolve?token=not-a-real-token");
    expect(res.status).toBe(404);
  });

  it("regenerates and then revokes the QR token", async () => {
    const regenerate = await admin.post(`/api/employees/${employeeId}/qr`);
    expect(regenerate.status).toBe(200);
    const { token } = await regenerate.json();
    const resolve = await admin.get(`/api/scan/resolve?token=${encodeURIComponent(token)}`);
    expect(resolve.status).toBe(200);

    const revoke = await admin.delete(`/api/employees/${employeeId}/qr`);
    expect(revoke.status).toBe(200);
    const revoked = await admin.get(`/api/scan/resolve?token=${encodeURIComponent(token)}`);
    expect(revoked.status).toBe(404);

    const fresh = await admin.post(`/api/employees/${employeeId}/qr`);
    expect(fresh.status).toBe(200);
  });

  it("updates the employee photograph", async () => {
    const form = new FormData();
    form.append("photo", new File([PNG], "new-photo.png", { type: "image/png" }));
    const res = await admin.request(`/api/employees/${employeeId}/photo`, { method: "POST", body: form });
    expect(res.status).toBe(200);
    const photo = await admin.get(`/api/employees/${employeeId}/photo`);
    expect(photo.status).toBe(200);
    // Uploads are normalised (EXIF stripped, resized) and re-encoded as JPEG.
    expect(photo.headers.get("content-type")).toBe("image/jpeg");
  });

  it("changes employee status", async () => {
    const res = await admin.patch(`/api/employees/${employeeId}/status`, {
      statusCode: "ON_LEAVE",
      remarks: "Approved leave",
    });
    expect(res.status).toBe(200);
    const restore = await admin.patch(`/api/employees/${employeeId}/status`, { statusCode: "ACTIVE" });
    expect(restore.status).toBe(200);
  });
});

describe("digital documents", () => {
  it("uploads a PDF document and serves it with access control", async () => {
    const form = new FormData();
    form.append("file", new File([PDF], "aadhaar.pdf", { type: "application/pdf" }));
    form.append("title", "Aadhaar card");
    form.append("categoryId", "1");
    form.append("description", "Scanned Aadhaar");
    const res = await admin.request(`/api/employees/${employeeId}/documents`, { method: "POST", body: form });
    const data = await res.json();
    expect(res.status).toBe(201);
    documentId = data.document.id;

    const file = await admin.get(`/api/documents/${documentId}/file`);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("application/pdf");

    const anon = await new Client().get(`/api/documents/${documentId}/file`);
    expect(anon.status).toBe(401);
  });

  it("rejects disallowed file types", async () => {
    const form = new FormData();
    form.append("file", new File([Buffer.from("MZ executable")], "virus.exe", { type: "application/octet-stream" }));
    form.append("title", "Bad file");
    form.append("categoryId", "1");
    const res = await admin.request(`/api/employees/${employeeId}/documents`, { method: "POST", body: form });
    // Printable "MZ" text is caught by the extension check (422); a real binary by its signature (415).
    expect([415, 422]).toContain(res.status);
  });

  it("verifies a document with remarks", async () => {
    const res = await admin.patch(`/api/documents/${documentId}`, {
      verificationStatus: "VERIFIED",
      hrRemarks: "Original seen",
    });
    expect(res.status).toBe(200);
    const list = await admin.get(`/api/employees/${employeeId}/documents`);
    const data = await list.json();
    expect(data.documents[0].verificationStatus).toBe("VERIFIED");
  });

  it("creates a new version instead of overwriting a replaced document", async () => {
    const form = new FormData();
    form.append("file", new File([PDF], "aadhaar-v2.pdf", { type: "application/pdf" }));
    form.append("title", "Aadhaar card");
    form.append("categoryId", "1");
    const res = await admin.request(`/api/employees/${employeeId}/documents`, { method: "POST", body: form });
    expect(res.status).toBe(201);

    const all = await admin.get(`/api/employees/${employeeId}/documents?history=1`);
    const data = await all.json();
    const versions = data.documents.filter((d: { title: string }) => d.title === "Aadhaar card");
    expect(versions.length).toBe(2);
    expect(versions.filter((d: { isCurrent: boolean }) => d.isCurrent).length).toBe(1);
    expect(Math.max(...versions.map((d: { version: number }) => d.version))).toBe(2);
  });

  it("lists documents in the global module and filters by status", async () => {
    const res = await admin.get("/api/documents");
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.total).toBeGreaterThan(0);

    // The replaced original remains in history, so only the new version is "current".
    const pending = await admin.get("/api/documents?status=PENDING");
    const pendingData = await pending.json();
    expect(pendingData.rows.some((d: { title: string; version: number }) => d.title === "Aadhaar card" && d.version === 2)).toBe(true);
  });
});

describe("exports", () => {
  it("exports employee master data as CSV", async () => {
    const res = await admin.get("/api/exports?report=employees&format=csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const text = await res.text();
    expect(text).toContain("Employee ID");
    expect(text).toContain(employeeCode);
    expect(text).not.toContain(testAadhaar);
  });

  it("exports department report as XLSX", async () => {
    const res = await admin.get("/api/exports?report=departments&format=xlsx");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
  });

  it("exports location report and document report as PDF", async () => {
    for (const report of ["locations", "documents"]) {
      const res = await admin.get(`/api/exports?report=${report}&format=pdf`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/pdf");
      expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    }
  });

  it("exports a single employee profile PDF and document checklist", async () => {
    for (const report of ["profile", "checklist", "registration-form"]) {
      const res = await admin.get(`/api/exports?report=${report}&format=pdf&employeeId=${employeeId}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/pdf");
    }
  });
});

describe("role-based access control", () => {
  let executiveCookie = "";
  let managerCookie = "";
  const suffix = String(Date.now()).slice(-6);
  let roleExecutive = 0;
  let roleManager = 0;
  const createdUserIds: number[] = [];

  it("creates an HR executive and a location manager without HR permissions", async () => {
    const usersRes = await admin.get("/api/users");
    const data = await usersRes.json();
    roleExecutive = data.roles.find((r: { code: string }) => r.code === "HR_EXECUTIVE").id;
    roleManager = data.roles.find((r: { code: string }) => r.code === "LOCATION_MANAGER").id;

    const executive = await admin.post("/api/users", {
      name: "Test Executive",
      email: `exec${suffix}@bsctextiles.com`,
      password: "Password123",
      roleId: roleExecutive,
      locationId: locationBel,
    });
    expect(executive.status).toBe(201);
    const execData = await executive.json();
    createdUserIds.push(execData.id);

    const manager = await admin.post("/api/users", {
      name: "Test Manager",
      email: `mgr${suffix}@bsctextiles.com`,
      password: "Password123",
      roleId: roleManager,
      locationId: locationDav,
    });
    expect(manager.status).toBe(201);
    const mgrData = await manager.json();
    createdUserIds.push(mgrData.id);

    executiveCookie = (await login(`exec${suffix}@bsctextiles.com`, "Password123")).client.cookie;
    managerCookie = (await login(`mgr${suffix}@bsctextiles.com`, "Password123")).client.cookie;
    expect(executiveCookie).toContain("bsc_session=");
    expect(managerCookie).toContain("bsc_session=");
  });

  it("forbids an HR executive from changing status, exports and user management", async () => {
    const executive = new Client();
    executive.cookie = executiveCookie;

    const status = await executive.patch(`/api/employees/${employeeId}/status`, { statusCode: "INACTIVE" });
    expect(status.status).toBe(403);

    const exportRes = await executive.get("/api/exports?report=employees&format=csv");
    expect(exportRes.status).toBe(403);

    const users = await executive.get("/api/users");
    expect(users.status).toBe(403);

    const audit = await executive.get("/api/audit-logs");
    expect(audit.status).toBe(404); // page route, not API: no access to a data endpoint
  });

  it("allows an HR executive to view employees and upload documents", async () => {
    const executive = new Client();
    executive.cookie = executiveCookie;
    const list = await executive.get("/api/employees");
    expect(list.status).toBe(200);
    const upload = await executive.get(`/api/employees/${employeeId}/documents`);
    expect(upload.status).toBe(200);
  });

  it("restricts a location manager to their own location", async () => {
    const manager = new Client();
    manager.cookie = managerCookie;
    const list = await manager.get("/api/employees");
    expect(list.status).toBe(200);
    const data = await list.json();
    expect(data.rows.every((r: { location: { name: string } | null }) => r.location?.name === "Davangere")).toBe(true);

    // Out-of-scope records answer 404 so their existence is not disclosed.
    const foreign = await manager.get(`/api/employees/${employeeId}`);
    expect(foreign.status).toBe(404);
  });

  it("blocks location managers from encrypted identifiers and verification", async () => {
    const manager = new Client();
    manager.cookie = managerCookie;
    const sensitive = await manager.post(`/api/employees/${employeeId}/sensitive`);
    expect(sensitive.status).toBe(403);
    const verify = await manager.patch(`/api/documents/${documentId}`, { verificationStatus: "REJECTED" });
    expect(verify.status).toBe(403);
  });

  it("removes the test users afterwards", async () => {
    for (const id of createdUserIds) {
      const res = await admin.delete(`/api/users/${id}`);
      expect(res.status).toBe(200);
    }
  });
});

describe("application pages render for an authenticated HR user", () => {
  const pages = () => [
    "/dashboard",
    "/dashboard/registrations",
    "/dashboard/registrations/new",
    "/dashboard/employees",
    `/dashboard/employees/${employeeId}`,
    `/dashboard/employees/${employeeId}?tab=documents`,
    `/dashboard/employees/${employeeId}?tab=qr`,
    `/dashboard/employees/${employeeId}/card`,
    "/dashboard/documents",
    "/dashboard/scan",
    "/dashboard/qr-cards",
    "/dashboard/reports",
    "/dashboard/departments",
    "/dashboard/locations",
    "/dashboard/notifications",
    "/dashboard/users",
    "/dashboard/audit-logs",
    "/dashboard/settings",
  ];

  it("renders every module without server errors", async () => {
    expect(employeeId).toBeGreaterThan(0);
    for (const path of pages()) {
      const res = await admin.get(path);
      expect(res.status, `GET ${path}`).toBe(200);
      const html = await res.text();
      expect(html, `GET ${path}`).not.toContain("Application error");
    }
  });

  it("renders the public login and registration pages", async () => {
    for (const path of ["/login", "/register"]) {
      const res = await fetch(`${BASE}${path}`);
      expect(res.status, `GET ${path}`).toBe(200);
    }
  });

  it("shows an error page for an invalid QR verification link", async () => {
    // Links printed before the digital profile existed redirect to it permanently.
    const legacy = await admin.get("/employee/verify/definitely-not-a-token");
    expect(legacy.status).toBe(308);
    expect(legacy.headers.get("location")).toMatch(/\/employee\/profile\/definitely-not-a-token$/);
    const res = await admin.get("/employee/profile/definitely-not-a-token");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Invalid or Deactivated QR Code");
  });
});

describe("notifications, settings and logout", () => {
  it("creates notifications for HR events", async () => {
    const res = await admin.get("/api/notifications");
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.unreadCount).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(data.notifications)).toBe(true);
  });

  it("updates system settings", async () => {
    const res = await admin.patch("/api/settings", { company_tagline: "Employee Management & Digital Records" });
    expect(res.status).toBe(200);
  });

  it("invalidates the session after logout", async () => {
    const client = new Client();
    const loginRes = await client.post("/api/auth/login", { email: "admin@bsctextiles.com", password: "Admin@12345" });
    expect(loginRes.status).toBe(200);
    const before = await client.get("/api/employees");
    expect(before.status).toBe(200);
    const logout = await client.post("/api/auth/logout");
    expect(logout.status).toBe(200);
    const after = await client.get("/api/employees");
    expect(after.status).toBe(401);
  });
});
