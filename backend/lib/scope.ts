/**
 * Server-side record-level access (IDOR protection). Rules live in
 * data-scope.ts; this file applies them to database lookups.
 *
 * Out-of-scope records answer 404, exactly like records that do not exist,
 * so an ID typed into a URL or API call reveals nothing.
 */
import type { DbTypes as Prisma } from "../database/types";
import type { SessionUser } from "./auth";
import { HttpError } from "./http";
import {
  employeeInScope,
  employeeScopeWhere,
  locationScopeWhere,
  registrationScopeWhere,
} from "./data-scope";

export function employeeWhereFor(user: SessionUser): Prisma.EmployeeWhereInput {
  return employeeScopeWhere(user);
}

export function registrationWhereFor(user: SessionUser): Prisma.EmployeeRegistrationWhereInput {
  return registrationScopeWhere(user);
}

/** Locations a user may pick in filters and dropdowns. */
export function locationWhereFor(user: SessionUser): Prisma.LocationWhereInput {
  return locationScopeWhere(user);
}

/** Checks an employee already loaded with id, locationId and departmentId. */
export function assertEmployeeInScope(
  user: SessionUser,
  employee: { id: number; locationId: number | null; departmentId: number | null },
) {
  if (!employeeInScope(user, employee)) throw new HttpError(404, "Employee not found");
}

/** Loads the employee and rejects out-of-scope access with 404. No query for unrestricted users. */
export async function assertEmployeeIdInScope(user: SessionUser, employeeId: number) {
  if (!user.restricted) return;
  const { prisma } = await import("./db");
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, locationId: true, departmentId: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  assertEmployeeInScope(user, employee);
}

export async function assertDocumentInScope(user: SessionUser, documentId: number) {
  if (!user.restricted) return;
  const { prisma } = await import("./db");
  const doc = await prisma.employeeDocument.findUnique({ where: { id: documentId }, select: { employeeId: true } });
  if (!doc) throw new HttpError(404, "Document not found");
  await assertEmployeeIdInScope(user, doc.employeeId);
}

export async function assertRegistrationInScope(user: SessionUser, registrationId: number) {
  if (!user.restricted) return;
  const { prisma } = await import("./db");
  const visible = await prisma.employeeRegistration.count({
    where: { AND: [{ id: registrationId }, registrationScopeWhere(user)] },
  });
  if (!visible) throw new HttpError(404, "Registration not found");
}

/** Adds a restriction to a Prisma where object without overwriting existing AND clauses. */
export function narrow<T extends { AND?: unknown }>(where: T, extra: object): T {
  const prev = where.AND;
  (where as { AND?: unknown }).AND = [...(Array.isArray(prev) ? prev : prev ? [prev] : []), extra];
  return where;
}
