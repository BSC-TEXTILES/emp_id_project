import { handler, json, requireApiUser } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { employeeLoanProfile } from "../../lib/loans/recovery/queries";
import { PERM, idParam } from "./_shared";

export const GET = handler(async (_req, ctx) => {
  const user = await requireApiUser(PERM.view);
  await ensureDbSynced().catch(() => undefined);
  const { employeeId } = await ctx.params;
  return json(await employeeLoanProfile(user, idParam(employeeId, "employee")));
});
