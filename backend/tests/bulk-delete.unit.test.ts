import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "../lib/auth";

function makeUser(overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: 1,
    name: "Super Admin",
    email: "admin@bsctextiles.com",
    roleId: 1,
    roleCode: "SUPER_ADMIN",
    roleName: "Super Admin",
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
    permissions: ["employees.view", "employees.delete", "masters.manage", "masters.delete"],
    sessionId: "test-session",
    ...overrides,
  };
}

function makeJsonReq(url: string, method: string, body: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
    body: JSON.stringify(body),
  });
}

describe("Bulk Delete & Retail Section APIs", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("enforces employees.delete permission and DELETE confirmation on /api/employees/bulk-delete", async () => {
    const restrictedUser = makeUser({ permissions: ["employees.view"] });
    const audits: unknown[] = [];

    vi.doMock("../lib/auth", () => ({
      getSessionUser: vi.fn(async () => restrictedUser),
      can: (u: SessionUser | null, perm: string) => !!u && (u.roleCode === "SUPER_ADMIN" || u.permissions.includes(perm)),
      requireApiUser: vi.fn(),
    }));
    vi.doMock("../lib/audit", () => ({
      writeAudit: vi.fn(async (a) => {
        audits.push(a);
      }),
    }));
    vi.doMock("../lib/db", () => ({ db: {}, ensureDbSynced: vi.fn(async () => undefined) }));

    const { POST } = await import("../routes/employees/bulk-delete");

    // Wrong role (even if roleCode adjusted)
    const noPermUser = makeUser({ roleCode: "HR", permissions: ["employees.view"] });
    vi.resetModules();
    vi.doMock("../lib/auth", () => ({
      getSessionUser: vi.fn(async () => noPermUser),
      can: (u: SessionUser | null, perm: string) => !!u && u.permissions.includes(perm),
    }));
    vi.doMock("../lib/audit", () => ({
      writeAudit: vi.fn(async (a) => {
        audits.push(a);
      }),
    }));
    vi.doMock("../lib/db", () => ({ db: {}, ensureDbSynced: vi.fn(async () => undefined) }));

    const mod2 = await import("../routes/employees/bulk-delete");
    const forbiddenRes = await mod2.POST(
      makeJsonReq("http://localhost/api/employees/bulk-delete", "POST", { ids: [1, 2], confirmation: "DELETE" }),
      { params: Promise.resolve({}) },
    );
    expect(forbiddenRes.status).toBe(403);
    expect(audits.length).toBeGreaterThan(0);

    // Authorized user missing DELETE confirmation
    vi.resetModules();
    vi.doMock("../lib/auth", () => ({
      getSessionUser: vi.fn(async () => makeUser()),
      can: () => true,
    }));
    vi.doMock("../lib/audit", () => ({ writeAudit: vi.fn(async () => undefined) }));
    vi.doMock("../lib/db", () => ({ db: {}, ensureDbSynced: vi.fn(async () => undefined) }));

    const mod3 = await import("../routes/employees/bulk-delete");
    const badConfirmRes = await mod3.POST(
      makeJsonReq("http://localhost/api/employees/bulk-delete", "POST", { ids: [1], confirmation: "YES" }),
      { params: Promise.resolve({}) },
    );
    expect(badConfirmRes.status).toBe(422);
    void POST;
  });

  it("processes a mixed employee bulk-delete batch (deleted, anonymized, out-of-scope, missing) and broadcasts realtime events", async () => {
    const broadcasts: Array<{ event: string; payload: unknown }> = [];
    const audits: Array<{ action: string; result?: string }> = [];

    const employeeRows: Record<number, { id: number; employeeCode: string; fullName: string; locationId: number }> = {
      10: { id: 10, employeeCode: "1010", fullName: "Asha", locationId: 1 },
      11: { id: 11, employeeCode: "1011", fullName: "Ravi", locationId: 1 },
      12: { id: 12, employeeCode: "1012", fullName: "Other Store", locationId: 2 },
    };

    const user = makeUser({ roleCode: "ADMIN" });

    vi.doMock("../lib/auth", () => ({
      getSessionUser: vi.fn(async () => user),
      can: () => true,
    }));
    vi.doMock("../lib/audit", () => ({
      writeAudit: vi.fn(async (a: { action: string; result?: string }) => {
        audits.push(a);
      }),
    }));
    vi.doMock("../lib/realtime", () => ({
      broadcast: vi.fn((event: string, payload: unknown) => {
        broadcasts.push({ event, payload });
      }),
    }));
    vi.doMock("../lib/scope", async () => {
      const { HttpError } = await import("../lib/http");
      return {
        assertEmployeeIdInScope: vi.fn(async (_u: SessionUser, id: number) => {
          if (id === 12) throw new HttpError(404, "Employee not found");
        }),
      };
    });
    vi.doMock("../lib/db", () => ({
      ensureDbSynced: vi.fn(async () => undefined),
      db: {
        employee: {
          findUnique: vi.fn(async ({ where }: { where: { id: number } }) => employeeRows[where.id] ?? null),
        },
      },
    }));
    vi.doMock("../lib/deletion", async () => {
      const actual = await vi.importActual<typeof import("../lib/deletion")>("../lib/deletion");
      return {
        ...actual,
        requireDeleteUser: vi.fn(async () => user),
        deleteEmployeeCompletely: vi.fn(async ({ employeeId, confirmEmployeeCode }: { employeeId: number; confirmEmployeeCode: string }) => {
          if (employeeId === 10) {
            return {
              mode: "DELETED" as const,
              referenceId: "DEL-10",
              employeeCode: confirmEmployeeCode,
              filesRemoved: 1,
              filesFailed: 0,
              retained: { loans: 0, payslips: 0, pf: 0, esi: 0 },
            };
          }
          return {
            mode: "ANONYMIZED" as const,
            referenceId: "DEL-11",
            employeeCode: confirmEmployeeCode,
            filesRemoved: 1,
            filesFailed: 0,
            retained: { loans: 1, payslips: 0, pf: 0, esi: 0 },
          };
        }),
      };
    });

    const { POST } = await import("../routes/employees/bulk-delete");
    const res = await POST(
      makeJsonReq("http://localhost/api/employees/bulk-delete", "POST", {
        ids: [10, 11, 12, 999, 10], // includes duplicate 10, out-of-scope 12, missing 999
        confirmation: "delete",
      }),
      { params: Promise.resolve({}) },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deletedCount).toBe(1);
    expect(body.anonymizedCount).toBe(1);
    expect(body.failedCount).toBe(2);
    expect(broadcasts.map((b) => b.event)).toEqual(["EMPLOYEE_DELETED", "EMPLOYEE_UPDATED", "METRICS_UPDATED"]);
    expect(audits[0]).toMatchObject({ action: "EMPLOYEE_BULK_DELETED", result: "PARTIAL" });
  });

  it("allows creating standalone retail sections without departmentId and blocks duplicates in POST /api/org/sections", async () => {
    const sections = [{ id: 1, name: "ARTMIX SECTION", departmentId: null }];
    const audits: unknown[] = [];

    vi.doMock("../lib/http", async () => {
      const actual = await vi.importActual<typeof import("../lib/http")>("../lib/http");
      return {
        ...actual,
        requireApiUser: vi.fn(async () => makeUser()),
      };
    });
    vi.doMock("../lib/audit", () => ({
      writeAudit: vi.fn(async (a) => {
        audits.push(a);
      }),
    }));
    vi.doMock("../lib/deletion", () => ({
      requireDeleteUser: vi.fn(async () => makeUser()),
    }));
    vi.doMock("../lib/db", () => ({
      ensureDbSynced: vi.fn(async () => undefined),
      db: {
        employeeSection: {
          findMany: vi.fn(async () => sections),
          create: vi.fn(async ({ data }: { data: { name: string; departmentId: number | null } }) => {
            const created = { id: sections.length + 1, name: data.name, departmentId: data.departmentId };
            sections.push(created);
            return created;
          }),
        },
      },
    }));

    const { POST } = await import("../routes/org/entity");
    const dupRes = await POST(
      makeJsonReq("http://localhost/api/org/sections", "POST", { name: "artmix section", isActive: true }),
      { params: Promise.resolve({ entity: "sections" }) },
    );
    expect(dupRes.status).toBe(409);

    const createRes = await POST(
      makeJsonReq("http://localhost/api/org/sections", "POST", { name: "NEW RETAIL COUNTER", isActive: true }),
      { params: Promise.resolve({ entity: "sections" }) },
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created).toMatchObject({ name: "NEW RETAIL COUNTER", departmentId: null });
  });

  it("bulk deletes unused sections and safely skips sections referenced by employees on /api/org/bulk-delete", async () => {
    const sections = [
      { id: 1, name: "TOYS SECTION" },
      { id: 2, name: "PURE SILK SECTION" },
    ];
    const deletedSectionIds: number[] = [];

    const tx = {
      subsection: { deleteMany: vi.fn(async () => ({ count: 0 })) },
      employeeSection: {
        delete: vi.fn(async ({ where }: { where: { id: number } }) => {
          deletedSectionIds.push(where.id);
          return { id: where.id };
        }),
      },
    };

    vi.doMock("../lib/audit", () => ({ writeAudit: vi.fn(async () => undefined) }));
    vi.doMock("../lib/deletion", async () => {
      const actual = await vi.importActual<typeof import("../lib/deletion")>("../lib/deletion");
      return {
        ...actual,
        requireDeleteUser: vi.fn(async () => makeUser()),
      };
    });
    vi.doMock("../lib/db", () => ({
      ensureDbSynced: vi.fn(async () => undefined),
      db: {
        employeeSection: {
          findUnique: vi.fn(async ({ where }: { where: { id: number } }) => sections.find((s) => s.id === where.id) ?? null),
        },
        subsection: {
          findMany: vi.fn(async () => []),
        },
        employee: {
          count: vi.fn(async ({ where }: { where: { OR: Array<{ sectionId?: number }> } }) =>
            where.OR.some((c) => c.sectionId === 2) ? 5 : 0,
          ),
        },
        employeeRegistration: { count: vi.fn(async () => 0) },
        employeeDepartmentAssignment: { count: vi.fn(async () => 0) },
        $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
      },
    }));

    const { POST } = await import("../routes/org/bulk-delete");
    const res = await POST(
      makeJsonReq("http://localhost/api/org/bulk-delete", "POST", { entity: "sections", ids: [1, 2, 999] }),
      { params: Promise.resolve({}) },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deletedCount).toBe(1);
    expect(body.skippedCount).toBe(2);
    expect(deletedSectionIds).toEqual([1]);
    expect(body.skipped[0]).toMatchObject({ id: 2, name: "PURE SILK SECTION" });
  });

  it("applies DOCUMENT_CSP_CONFIG (not API_CSP_CONFIG) to photo and document API routes", async () => {
    const { NextResponse } = await import("next/server");
    const { applyRouteSpecificHeaders } = await import("../lib/security/headers");

    for (const urlPath of [
      "/api/employees/1604/photo",
      "/api/registrations/12/photo",
      "/api/documents/5/file",
      "/api/loan-documents/9",
    ]) {
      const res = applyRouteSpecificHeaders(NextResponse.next(), new NextRequest(`https://hr.bsctextiles.com${urlPath}`));
      expect(res.headers.get("Content-Security-Policy")).toContain("img-src 'self' data: blob:");
      expect(res.headers.get("Cross-Origin-Resource-Policy")).toBe("cross-origin");
    }

    const apiRes = applyRouteSpecificHeaders(
      NextResponse.next(),
      new NextRequest("https://hr.bsctextiles.com/api/employees"),
    );
    expect(apiRes.headers.get("Content-Security-Policy")).toContain("img-src 'none'");
  });
});
