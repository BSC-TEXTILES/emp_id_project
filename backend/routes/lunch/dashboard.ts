import { handler, json, requireApiUser } from "../../lib/http";
import { parseFilters } from "../../lib/lunch/common";
import { LUNCH_PERM } from "../../lib/lunch/constants";
import { dashboard } from "../../lib/lunch/reports";

export const GET = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.view);
  return json(await dashboard(user, parseFilters(req.nextUrl.searchParams, user)));
});
