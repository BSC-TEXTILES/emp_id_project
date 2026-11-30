import { Prisma } from "@prisma/client";
import type { SessionUser } from "./auth";
import { HttpError } from "./http";

/** Location managers may only access employees of their assigned location. */
export function employeeWhereFor(user: SessionUser): Prisma.EmployeeWhereInput {
  if (user.roleCode === "LOCATION_MANAGER") {
    return { locationId: user.locationId ?? -1 };
  }
  return {};
}

export function assertEmployeeInScope(user: SessionUser, employeeLocationId: number | null) {
  if (user.roleCode === "LOCATION_MANAGER" && employeeLocationId !== user.locationId) {
    throw new HttpError(403, "You can only access employees of your assigned location");
  }
}
