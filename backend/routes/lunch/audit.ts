import { handler, json, requireApiUser } from "../../lib/http";
import { LUNCH_PERM } from "../../lib/lunch/constants";
import { auditTrail } from "../../lib/lunch/reports";
import { pageParams } from "./_shared";

/** Module-wide change history (Admin: lunch_amount:manage). */
export const GET = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.settings);
  const sp = req.nextUrl.searchParams;
  return json(await auditTrail(user, { ...pageParams(req, 50, 200), action: sp.get("action"), q: sp.get("q")?.trim().slice(0, 100) || null }));
});
