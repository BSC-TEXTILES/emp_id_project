import { handler, json, requireApiUser } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { can } from "../../lib/auth";
import { filterOptions } from "../../lib/loans/recovery/queries";
import { PERM } from "./_shared";

export const GET = handler(async () => {
  const user = await requireApiUser(PERM.view);
  await ensureDbSynced().catch(() => undefined);
  const options = await filterOptions(user);
  return json({
    ...options,
    permissions: {
      import: can(user, PERM.import),
      record: can(user, PERM.record),
      reverse: can(user, PERM.reverse),
      export: can(user, PERM.export),
      settings: can(user, PERM.settings),
      notifications: can(user, PERM.notifications),
    },
  });
});
