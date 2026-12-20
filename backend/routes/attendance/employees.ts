import { handler, noStore, requireApiUser } from "../../lib/http";
import { ATT_PERM } from "../../lib/attendance/constants";
import { locationParam } from "../../lib/attendance/common";
import { parseTrackingFilters, trackingList } from "../../lib/attendance/queries";

/** Live employee tracking: photo, store, working status, today's check-in/out, last scan. */
export const GET = handler(async (req) => {
  const user = await requireApiUser(ATT_PERM.view);
  const sp = req.nextUrl.searchParams;
  return noStore(await trackingList(user, parseTrackingFilters(sp, locationParam(sp, user))));
});
