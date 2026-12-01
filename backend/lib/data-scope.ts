/**
 * Record-level data access (client-safe: no database import).
 *
 * Two independent restrictions are combined with AND:
 *   1. Locations: users.locationId plus LOCATION rows in user_data_scopes.
 *      Empty = every location.
 *   2. Record scope (users.dataScope):
 *        ALL          every record (within the locations above)
 *        DEPARTMENTS  employees of the selected departments
 *        SELECTED     only the selected / assigned employees
 *        OWN          only the employee record linked to the login
 * Super Admin is never restricted. An unknown scope value fails closed (OWN).
 */
import type { DbTypes as Prisma } from "../database/types";

export const DATA_SCOPES = ["ALL", "DEPARTMENTS", "SELECTED", "OWN"] as const;
export type DataScope = (typeof DATA_SCOPES)[number];

export const DATA_SCOPE_LABELS: Record<DataScope, string> = {
  ALL: "All records",
  DEPARTMENTS: "Selected departments",
  SELECTED: "Selected / assigned employees",
  OWN: "Own records only",
};

/** Breadth order used by the delegation guard: a higher rank sees more. */
export const DATA_SCOPE_RANK: Record<DataScope, number> = { ALL: 3, DEPARTMENTS: 2, SELECTED: 1, OWN: 0 };

export type ScopeKind = "LOCATION" | "DEPARTMENT" | "EMPLOYEE";

export type ResolvedScope = {
  dataScope: DataScope;
  scopeLocationIds: number[];
  scopeDepartmentIds: number[];
  scopeEmployeeIds: number[];
  locationScoped: boolean;
  restricted: boolean;
};

export type ScopeHolder = ResolvedScope & { employeeId: number | null };

export function isDataScope(value: unknown): value is DataScope {
  return typeof value === "string" && (DATA_SCOPES as readonly string[]).includes(value);
}

export function resolveDataScope(input: {
  isSuperAdmin: boolean;
  locationId: number | null;
  dataScope: string | null | undefined;
  rows: { kind: string; refId: number }[];
}): ResolvedScope {
  if (input.isSuperAdmin) {
    return { dataScope: "ALL", scopeLocationIds: [], scopeDepartmentIds: [], scopeEmployeeIds: [], locationScoped: false, restricted: false };
  }
  const ids = (kind: ScopeKind) => [...new Set(input.rows.filter((r) => r.kind === kind).map((r) => r.refId))].sort((a, b) => a - b);
  const locations = [...new Set([...(input.locationId != null ? [input.locationId] : []), ...ids("LOCATION")])].sort((a, b) => a - b);
  const dataScope: DataScope = isDataScope(input.dataScope) ? input.dataScope : "OWN";
  return {
    dataScope,
    scopeLocationIds: locations,
    scopeDepartmentIds: ids("DEPARTMENT"),
    scopeEmployeeIds: ids("EMPLOYEE"),
    locationScoped: locations.length > 0,
    restricted: locations.length > 0 || dataScope !== "ALL",
  };
}

const NONE = [-1];
const orNone = (ids: number[]) => (ids.length ? ids : NONE);

/**
 * Prisma filter for the employees a user may see. Wrapped in AND so that a
 * filter added later by the request (e.g. ?locationId=) can only narrow it.
 */
export function employeeScopeWhere(user: ScopeHolder): Prisma.EmployeeWhereInput {
  const and: Prisma.EmployeeWhereInput[] = [];
  if (user.scopeLocationIds.length) and.push({ locationId: { in: user.scopeLocationIds } });
  if (user.dataScope === "DEPARTMENTS") and.push({ departmentId: { in: orNone(user.scopeDepartmentIds) } });
  if (user.dataScope === "SELECTED") and.push({ id: { in: orNone(user.scopeEmployeeIds) } });
  if (user.dataScope === "OWN") and.push({ id: user.employeeId ?? -1 });
  return and.length ? { AND: and } : {};
}

/** Registrations follow the same rules; SELECTED/OWN only see registrations of their employees. */
export function registrationScopeWhere(user: ScopeHolder): Prisma.EmployeeRegistrationWhereInput {
  const and: Prisma.EmployeeRegistrationWhereInput[] = [];
  if (user.scopeLocationIds.length) and.push({ locationId: { in: user.scopeLocationIds } });
  if (user.dataScope === "DEPARTMENTS") and.push({ departmentId: { in: orNone(user.scopeDepartmentIds) } });
  if (user.dataScope === "SELECTED") and.push({ approvedEmployeeId: { in: orNone(user.scopeEmployeeIds) } });
  if (user.dataScope === "OWN") and.push({ approvedEmployeeId: user.employeeId ?? -1 });
  return and.length ? { AND: and } : {};
}

/** Locations offered in filters and dropdowns. */
export function locationScopeWhere(user: ScopeHolder): Prisma.LocationWhereInput {
  return user.scopeLocationIds.length ? { id: { in: user.scopeLocationIds } } : { isActive: true };
}

/** In-memory check for a loaded employee. */
export function employeeInScope(
  user: ScopeHolder,
  employee: { id: number; locationId: number | null; departmentId: number | null },
): boolean {
  if (user.scopeLocationIds.length && (employee.locationId == null || !user.scopeLocationIds.includes(employee.locationId))) return false;
  switch (user.dataScope) {
    case "ALL":
      return true;
    case "DEPARTMENTS":
      return employee.departmentId != null && user.scopeDepartmentIds.includes(employee.departmentId);
    case "SELECTED":
      return user.scopeEmployeeIds.includes(employee.id);
    case "OWN":
      return user.employeeId != null && employee.id === user.employeeId;
  }
}
