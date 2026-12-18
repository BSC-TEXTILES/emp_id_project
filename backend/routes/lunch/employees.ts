import { handler, json, requireApiUser } from "../../lib/http";
import { LUNCH_PERM } from "../../lib/lunch/constants";
import { lookupEmployees } from "../../lib/lunch/records";

/** Employee search for the lunch entry form, limited to the caller's data scope. */
export const GET = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.view);
  const sp = req.nextUrl.searchParams;
  const id = Number(sp.get("id"));
  return json({ employees: await lookupEmployees(user, sp.get("q")?.trim().slice(0, 60) || null, Number.isInteger(id) && id > 0 ? id : null) });
});
