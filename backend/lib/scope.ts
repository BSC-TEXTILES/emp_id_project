import { Prisma } from "@prisma/client";
import type { SessionUser } from "./auth";
import { HttpError } from "./http";

/** Location managers may only access employees of their assigned location. */
export function employeeWhereFor(user: SessionUser): Prisma.EmployeeWhereInput {
  if (user.locationScoped) {
    return { locationId: user.locationId ?? -1 };
  }
  return {};
}

export function assertEmployeeInScope(user: SessionUser, employeeLocationId: number | null) {
  if (user.locationScoped && employeeLocationId !== user.locationId) {
    throw new HttpError(403, "You can only access employees of your assigned location");
  }
}

/** Location filter for registrations (pending registrations carry the chosen location). */
export function registrationWhereFor(user: SessionUser): Prisma.EmployeeRegistrationWhereInput {
  return user.locationScoped ? { locationId: user.locationId ?? -1 } : {};
}

/** Loads the employee's location and rejects out-of-scope access. 404 hides other locations' records. */
export async function assertEmployeeIdInScope(user: SessionUser, employeeId: number) {
  if (!user.locationScoped) return;
  const { prisma } = await import("./db");
  const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { locationId: true } });
  if (!employee) throw new HttpError(404, "Employee not found");
  assertEmployeeInScope(user, employee.locationId);
}

export async function assertDocumentInScope(user: SessionUser, documentId: number) {
  if (!user.locationScoped) return;
  const { prisma } = await import("./db");
  const doc = await prisma.employeeDocument.findUnique({ where: { id: documentId }, select: { employee: { select: { locationId: true } } } });
  if (!doc) throw new HttpError(404, "Document not found");
  assertEmployeeInScope(user, doc.employee.locationId);
}

export async function assertRegistrationInScope(user: SessionUser, registrationId: number) {
  if (!user.locationScoped) return;
  const { prisma } = await import("./db");
  const reg = await prisma.employeeRegistration.findUnique({ where: { id: registrationId }, select: { locationId: true } });
  if (!reg) throw new HttpError(404, "Registration not found");
  if (reg.locationId !== user.locationId) throw new HttpError(403, "You can only access registrations of your assigned location");
}
