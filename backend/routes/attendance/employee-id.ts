import { handler, noStore, requireApiUser } from "../../lib/http";
import { ATT_PERM } from "../../lib/attendance/constants";
import { parseRange } from "../../lib/attendance/common";
import { employeeTracking } from "../../lib/attendance/queries";
import { idParam } from "./_shared";

/** One employee: working status, date-wise attendance, scan history and status history. */
export const GET = handler(async (req, ctx) => {
  const user = await requireApiUser(ATT_PERM.view);
  const { id } = await ctx.params;
  const sp = req.nextUrl.searchParams;
  if (!sp.get("preset")) sp.set("preset", "last30");
  return noStore(await employeeTracking(user, idParam(id, "employee id"), parseRange(sp)));
});
