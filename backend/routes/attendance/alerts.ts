import { handler, noStore, requireApiUser } from "../../lib/http";
import { ATT_PERM } from "../../lib/attendance/constants";
import { locationParam } from "../../lib/attendance/common";
import { alerts } from "../../lib/attendance/queries";

/** The signed-in user's attendance alerts (read/unread). Mark read with POST /api/notifications. */
export const GET = handler(async (req) => {
  const user = await requireApiUser(ATT_PERM.view);
  const sp = req.nextUrl.searchParams;
  const limit = Math.min(500, Math.max(1, Number(sp.get("limit") ?? 100) || 100));
  return noStore(await alerts(user, { unreadOnly: sp.get("unread") === "1", locationId: locationParam(sp, user), limit }));
});
