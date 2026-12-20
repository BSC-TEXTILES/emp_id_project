import { HttpError, handler, noStore, requireApiUser } from "../../lib/http";
import { parseRange } from "../../lib/attendance/common";
import { myAttendance } from "../../lib/attendance/queries";

/** Employee self-service: own working status and attendance only (read-only). */
export const GET = handler(async (req) => {
  const user = await requireApiUser("employee.self_service");
  if (!user.employeeId) throw new HttpError(404, "No employee record is linked to your login");
  const sp = req.nextUrl.searchParams;
  if (!sp.get("preset")) sp.set("preset", "last30");
  return noStore(await myAttendance(user.employeeId, parseRange(sp)));
});
