import { describe, expect, it, vi } from "vitest";
import {
  employeeInScope,
  employeeScopeWhere,
  registrationScopeWhere,
  resolveDataScope,
  type ScopeHolder,
} from "../lib/data-scope";

vi.mock("../lib/auth", () => ({ getSessionUser: async () => null, can: () => false }));
const findUnique = vi.fn();
vi.mock("../lib/db", () => ({ prisma: { employee: { findUnique: (...a: unknown[]) => findUnique(...a) } } }));
const { assertEmployeeIdInScope, narrow } = await import("../lib/scope");

const make = (over: Partial<Parameters<typeof resolveDataScope>[0]> = {}, employeeId: number | null = null): ScopeHolder & Record<string, unknown> => ({
  ...resolveDataScope({ isSuperAdmin: false, locationId: null, dataScope: "ALL", rows: [], ...over }),
  employeeId,
});

const BEL = 1, DAV = 2, SHI = 3;
const gaganEmp = { id: 1604, locationId: BEL, departmentId: 10 };
const other = { id: 2000, locationId: BEL, departmentId: 10 };

describe("resolveDataScope", () => {
  it("Super Admin is never restricted, whatever is stored", () => {
    const s = resolveDataScope({ isSuperAdmin: true, locationId: BEL, dataScope: "OWN", rows: [{ kind: "LOCATION", refId: DAV }] });
    expect(s).toMatchObject({ dataScope: "ALL", restricted: false, scopeLocationIds: [] });
  });

  it("combines the account location with extra location rows (BEL + DAV)", () => {
    const s = make({ locationId: BEL, rows: [{ kind: "LOCATION", refId: DAV }, { kind: "LOCATION", refId: BEL }] });
    expect(s.scopeLocationIds).toEqual([BEL, DAV]);
    expect(s.locationScoped).toBe(true);
  });

  it("fails closed to OWN for an unknown scope value", () => {
    expect(make({ dataScope: "EVERYTHING" }).dataScope).toBe("OWN");
  });

  it("an unrestricted user sees everything with no filter", () => {
    const s = make();
    expect(s.restricted).toBe(false);
    expect(employeeScopeWhere(s)).toEqual({});
  });
});

describe("own records only (Gagan, employee 1604)", () => {
  const gagan = make({ dataScope: "OWN" }, 1604);

  it("sees only his own employee record", () => {
    expect(employeeInScope(gagan, gaganEmp)).toBe(true);
    expect(employeeInScope(gagan, other)).toBe(false);
    expect(employeeScopeWhere(gagan)).toEqual({ AND: [{ id: 1604 }] });
  });

  it("without a linked employee sees nothing", () => {
    const unlinked = make({ dataScope: "OWN" }, null);
    expect(employeeInScope(unlinked, gaganEmp)).toBe(false);
    expect(employeeScopeWhere(unlinked)).toEqual({ AND: [{ id: -1 }] });
  });

  it("changing the ID in the URL returns 404, not the other employee", async () => {
    findUnique.mockResolvedValueOnce(other);
    await expect(assertEmployeeIdInScope(gagan as never, other.id)).rejects.toMatchObject({ status: 404 });
    findUnique.mockResolvedValueOnce(gaganEmp);
    await expect(assertEmployeeIdInScope(gagan as never, gaganEmp.id)).resolves.toBeUndefined();
  });
});

describe("selected departments / employees", () => {
  it("department scope (User B) sees only those departments, within its locations", () => {
    const b = make({ dataScope: "DEPARTMENTS", locationId: DAV, rows: [{ kind: "DEPARTMENT", refId: 10 }] });
    expect(employeeInScope(b, { id: 5, locationId: DAV, departmentId: 10 })).toBe(true);
    expect(employeeInScope(b, { id: 6, locationId: DAV, departmentId: 11 })).toBe(false);
    expect(employeeInScope(b, { id: 7, locationId: SHI, departmentId: 10 })).toBe(false);
  });

  it("an empty selection matches nothing instead of everything", () => {
    expect(employeeScopeWhere(make({ dataScope: "DEPARTMENTS" }))).toEqual({ AND: [{ departmentId: { in: [-1] } }] });
    expect(employeeScopeWhere(make({ dataScope: "SELECTED" }))).toEqual({ AND: [{ id: { in: [-1] } }] });
  });

  it("selected employees only", () => {
    const s = make({ dataScope: "SELECTED", rows: [{ kind: "EMPLOYEE", refId: 2000 }] });
    expect(employeeInScope(s, other)).toBe(true);
    expect(employeeInScope(s, gaganEmp)).toBe(false);
  });

  it("registrations follow the same scope", () => {
    const s = make({ dataScope: "DEPARTMENTS", locationId: BEL, rows: [{ kind: "DEPARTMENT", refId: 10 }] });
    expect(registrationScopeWhere(s)).toEqual({ AND: [{ locationId: { in: [BEL] } }, { departmentId: { in: [10] } }] });
  });
});

describe("browser filters cannot widen the scope", () => {
  it("a ?locationId= from the request is ANDed with the restriction", () => {
    const s = make({ locationId: BEL });
    const where: Record<string, unknown> = { ...employeeScopeWhere(s) };
    where.locationId = SHI; // value sent by a tampered request
    narrow(where, employeeScopeWhere(s));
    expect(where.AND).toEqual([{ locationId: { in: [BEL] } }, { AND: [{ locationId: { in: [BEL] } }] }]);
  });

  it("unrestricted users cost no extra query", async () => {
    findUnique.mockClear();
    await assertEmployeeIdInScope(make() as never, 1);
    expect(findUnique).not.toHaveBeenCalled();
  });
});
