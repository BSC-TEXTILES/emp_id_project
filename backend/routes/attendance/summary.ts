import { handler, noStore, requireApiUser } from "../../lib/http";
import { ATT_PERM } from "../../lib/attendance/constants";
import { locationParam, parseRange } from "../../lib/attendance/common";
import { summary } from "../../lib/attendance/queries";
import { runMissedCheckInSweep } from "../../lib/attendance/service";

/** Daily employee counts: overall, per store and per day. */
export const GET = handler(async (req) => {
  const user = await requireApiUser(ATT_PERM.view);
  const sp = req.nextUrl.searchParams;
  void runMissedCheckInSweep();
  return noStore(await summary(user, parseRange(sp), locationParam(sp, user)));
});
