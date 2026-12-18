import { beforeEach, describe, expect, it, vi } from "vitest";
import path from "node:path";

// ---- mocks -------------------------------------------------------------
const audit: Record<string, unknown>[] = [];
const removed: string[] = [];
let failPath: string | null = null;
let txShouldThrow = false;
let session: { id: number; name: string; roleCode: string; permissions: string[] } | null = null;

const state = {
  employee: null as null | Record<string, unknown>,
  loans: 0,
  payslips: 0,
  pf: 0,
  esi: 0,
  lunch: 0,
  photos: [] as { filePath: string }[],
  docs: [] as { filePath: string }[],
  stillReferenced: [] as string[],
};
const txCalls: string[] = [];

function txProxy() {
  return new Proxy(
    {},
    {
      get(_t, model: string) {
        if (model === "$queryRaw") return async () => [];
        return new Proxy(
          {},
          {
            get(_m, op: string) {
              return async () => {
                txCalls.push(`${model}.${op}`);
                if (txShouldThrow && model === "employee" && (op === "delete" || op === "update")) throw new Error("FK failure");
                return { count: 0 };
              };
            },
          },
        );
      },
    },
  );
}

vi.mock("../lib/db", () => {
  const refs = (field: string) => async () => state.stillReferenced.map((p) => ({ [field]: p }));
  return {
    db: {
      employee: {
        findUnique: async () => state.employee,
        findMany: refs("photoPath"),
      },
      employeePhoto: { findMany: async (a: { where: { employeeId?: number } }) => (a.where.employeeId ? state.photos : []) },
      employeeDocument: { findMany: async (a: { where: { employeeId?: number } }) => (a.where.employeeId ? state.docs : []) },
      employeeRegistration: { findMany: async () => [] },
      registrationDocument: { findMany: async () => [] },
      jobApplication: { findMany: async () => [] },
      loan: { count: async () => state.loans },
      payslip: { count: async () => state.payslips },
      employeePfDetail: { count: async () => state.pf },
      employeeEsiDetail: { count: async () => state.esi },
      $queryRawUnsafe: async () => [{ n: state.lunch }],
      auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => audit.push(data) },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(txProxy()),
    },
  };
});

vi.mock("../lib/auth", () => ({
  getSessionUser: async () => session,
  can: (u: { roleCode: string; permissions: string[] } | null, p: string) =>
    !!u && (u.roleCode === "SUPER_ADMIN" || u.permissions.includes(p)),
}));

vi.mock("../lib/storage", async (orig) => {
  const real = await orig<typeof import("../lib/storage")>();
  return {
    ...real,
    deleteStoredFileStrict: async (p: string) => {
      if (p === failPath) throw new Error("EACCES");
      removed.push(p);
    },
  };
});

const { deleteEmployeeCompletely, parseId, requireDeleteUser, withDeleteLock, mustRetain } = await import("../lib/deletion");
const { deleteStoredFileStrict: _unused } = await import("../lib/storage");
void _unused;

const actor = { id: 1, name: "HR", roleCode: "HR_EXECUTIVE", permissions: ["employees.delete"] } as never;
const fakeReq = { headers: new Headers({ "x-forwarded-for": "10.0.0.1" }) } as never;

beforeEach(() => {
  audit.length = 0;
  removed.length = 0;
  txCalls.length = 0;
  failPath = null;
  txShouldThrow = false;
  Object.assign(state, {
    employee: { id: 7, employeeCode: "1604", fullName: "Test Person", locationId: 1, registrationId: null, photoPath: "employees/7/p.jpg" },
    loans: 0, payslips: 0, pf: 0, esi: 0, lunch: 0,
    photos: [{ filePath: "employees/7/old.jpg" }],
    docs: [{ filePath: "documents/7/a.pdf" }],
    stillReferenced: [],
  });
});

// ---- tests ---------------------------------------------------------------
describe("delete authorisation", () => {
  it("returns 401 without a session and 403 without the permission, auditing the denial", async () => {
    session = null;
    await expect(requireDeleteUser(fakeReq, "employees.delete", { entity: "employee", entityId: 7 })).rejects.toMatchObject({ status: 401 });

    session = { id: 9, name: "Viewer", roleCode: "LOCATION_MANAGER", permissions: ["employees.view"] };
    await expect(requireDeleteUser(fakeReq, "employees.delete", { entity: "employee", entityId: 7 })).rejects.toMatchObject({ status: 403 });
    expect(audit.at(-1)).toMatchObject({ action: "DELETE_DENIED", result: "DENIED", actorRole: "LOCATION_MANAGER", ip: "10.0.0.1" });
  });

  it.each(["SUPER_ADMIN", "HR_ADMIN", "HR_EXECUTIVE"])("allows %s", async (roleCode) => {
    session = { id: 100 + roleCode.length, name: roleCode, roleCode, permissions: roleCode === "SUPER_ADMIN" ? [] : ["employees.delete"] };
    await expect(requireDeleteUser(fakeReq, "employees.delete", { entity: "employee", entityId: 7 })).resolves.toMatchObject({ roleCode });
  });

  it("rate-limits destructive requests per user", async () => {
    session = { id: 555, name: "Busy", roleCode: "HR_ADMIN", permissions: ["employees.delete"] };
    for (let i = 0; i < 20; i++) await requireDeleteUser(fakeReq, "employees.delete", { entity: "employee", entityId: i });
    await expect(requireDeleteUser(fakeReq, "employees.delete", { entity: "employee", entityId: 99 })).rejects.toMatchObject({ status: 429 });
  });
});

describe("input validation", () => {
  it("accepts only positive integer ids", () => {
    expect(parseId("12")).toBe(12);
    for (const bad of ["0", "-1", "1.5", "1;DROP", "../1", "", undefined]) expect(() => parseId(bad)).toThrow();
  });
});

describe("complete employee deletion", () => {
  it("requires the typed Employee ID to match", async () => {
    await expect(deleteEmployeeCompletely({ employeeId: 7, confirmEmployeeCode: "1605", actor, ip: "x" })).rejects.toMatchObject({ status: 422 });
    expect(txCalls).toHaveLength(0);
  });

  it("deletes the employee in one transaction, removes every file and audits SUCCESS", async () => {
    const r = await deleteEmployeeCompletely({ employeeId: 7, confirmEmployeeCode: " 1604 ", actor, ip: "10.0.0.1" });
    expect(r.mode).toBe("DELETED");
    expect(txCalls).toContain("employee.delete");
    expect(txCalls).toContain("user.updateMany");
    expect(removed.sort()).toEqual(["documents/7/a.pdf", "employees/7/old.jpg", "employees/7/p.jpg"]);
    expect(audit.at(-1)).toMatchObject({ action: "EMPLOYEE_DELETED", result: "SUCCESS", employeeCode: "1604", actorRole: "HR_EXECUTIVE", referenceId: r.referenceId });
  });

  it("anonymises instead of deleting when statutory or financial records exist", async () => {
    state.loans = 1;
    const r = await deleteEmployeeCompletely({ employeeId: 7, confirmEmployeeCode: "1604", actor, ip: "x" });
    expect(r.mode).toBe("ANONYMIZED");
    expect(txCalls).not.toContain("employee.delete");
    expect(txCalls).toEqual(expect.arrayContaining(["employeeQrToken.deleteMany", "employeeDocument.deleteMany", "employeePhoto.deleteMany", "employee.update"]));
    expect(audit.at(-1)).toMatchObject({ action: "EMPLOYEE_ANONYMIZED" });
    expect(mustRetain({ loans: 0, payslips: 0, pf: 0, esi: 0 })).toBe(false);
  });

  it("anonymises instead of deleting when lunch amount records exist", async () => {
    state.lunch = 2;
    const r = await deleteEmployeeCompletely({ employeeId: 7, confirmEmployeeCode: "1604", actor, ip: "x" });
    expect(r.mode).toBe("ANONYMIZED");
    expect(r.retained.lunch).toBe(2);
    expect(txCalls).not.toContain("employee.delete");
    expect(mustRetain({ loans: 0, payslips: 0, pf: 0, esi: 0, lunch: 1 })).toBe(true);
  });

  it("rolls back, removes no files and audits FAILED when the transaction fails", async () => {
    txShouldThrow = true;
    await expect(deleteEmployeeCompletely({ employeeId: 7, confirmEmployeeCode: "1604", actor, ip: "x" })).rejects.toMatchObject({ status: 500 });
    expect(removed).toHaveLength(0);
    expect(audit.at(-1)).toMatchObject({ action: "EMPLOYEE_DELETE_FAILED", result: "FAILED" });
  });

  it("reports PARTIAL when a file cannot be removed, without exposing its path", async () => {
    failPath = "documents/7/a.pdf";
    const r = await deleteEmployeeCompletely({ employeeId: 7, confirmEmployeeCode: "1604", actor, ip: "x" });
    expect(r.filesFailed).toBe(1);
    const last = audit.at(-1)!;
    expect(last.result).toBe("PARTIAL");
    expect(String(last.details)).not.toContain("a.pdf");
  });

  it("keeps files that another record still references", async () => {
    state.stillReferenced = ["employees/7/p.jpg"];
    await deleteEmployeeCompletely({ employeeId: 7, confirmEmployeeCode: "1604", actor, ip: "x" });
    expect(removed).not.toContain("employees/7/p.jpg");
  });

  it("returns 404 for an employee that is already gone", async () => {
    state.employee = null;
    await expect(deleteEmployeeCompletely({ employeeId: 7, confirmEmployeeCode: "1604", actor, ip: "x" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("duplicate requests", () => {
  it("rejects a second concurrent deletion of the same record with 409", async () => {
    let release!: () => void;
    const first = withDeleteLock("employee:1", () => new Promise<void>((r) => (release = r)));
    await expect(withDeleteLock("employee:1", async () => undefined)).rejects.toMatchObject({ status: 409 });
    release();
    await first;
    await expect(withDeleteLock("employee:1", async () => "ok")).resolves.toBe("ok");
  });
});

describe("secure file deletion", () => {
  it("refuses paths that escape the storage root", async () => {
    const real = await vi.importActual<typeof import("../lib/storage")>("../lib/storage");
    for (const evil of ["../../etc/passwd", "..\\..\\windows\\win.ini", `..${path.sep}outside.txt`]) {
      await expect(real.deleteStoredFileStrict(evil)).rejects.toThrow(/outside storage/);
    }
  });
});
