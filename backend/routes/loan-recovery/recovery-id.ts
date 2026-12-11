import { z } from "zod";
import { handler, json, requireApiUser, parseJson } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { reverseManualRecovery } from "../../lib/loans/recovery/queries";
import { PERM, idParam, ip } from "./_shared";

const schema = z.object({ action: z.literal("reverse"), reason: z.string().trim().min(5, "Enter a reason of at least 5 characters").max(500) });

export const POST = handler(async (req, ctx) => {
  const user = await requireApiUser(PERM.reverse);
  await ensureDbSynced().catch(() => undefined);
  const { id } = await ctx.params;
  const input = schema.parse(await parseJson(req));
  return json(await reverseManualRecovery(user, idParam(id), input.reason, ip(req)));
});
