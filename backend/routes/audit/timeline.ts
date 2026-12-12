import { NextRequest } from "next/server";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { can } from "../../lib/auth";
import { getTimeline } from "../../lib/audit-trail/queries";

/**
 * GET /api/audit/timeline?employeeId=… | ?registrationId=…
 * The employee's lifecycle diagram (built from recorded events) and full timeline.
 * Audit viewers and lifecycle viewers see employees in their scope; an employee
 * with self-service access sees only their own card status and history.
 */
export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const sp = req.nextUrl.searchParams;
  const employeeId = Number(sp.get("employeeId")) || undefined;
  const registrationId = Number(sp.get("registrationId")) || undefined;
  if (!employeeId && !registrationId) throw new HttpError(422, "Choose an employee or registration");

  const staff = can(user, "audit_trail.view") || can(user, "lifecycle.view");
  if (!staff) {
    const own = can(user, "employee.self_service") && user.employeeId != null && employeeId === user.employeeId && !registrationId;
    if (!own) throw new HttpError(403, "You do not have permission to view this activity history");
  }
  return json(await getTimeline(user, { employeeId, registrationId }));
});
