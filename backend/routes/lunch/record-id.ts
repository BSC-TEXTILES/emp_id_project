import { z } from "zod";
import { handler, json, parseJson, requireApiUser } from "../../lib/http";
import { requestIp } from "../../lib/lunch/common";
import { LUNCH_PERM } from "../../lib/lunch/constants";
import { deleteRecord, getRecordDetail, recordInputSchema, updateRecord } from "../../lib/lunch/records";
import { idParam } from "./_shared";

export const GET = handler(async (_req, ctx) => {
  const user = await requireApiUser(LUNCH_PERM.view);
  const { id } = await ctx.params;
  return json(await getRecordDetail(user, idParam(id)));
});

const updateSchema = recordInputSchema.extend({ version: z.coerce.number().int().positive() });

export const PUT = handler(async (req, ctx) => {
  const user = await requireApiUser(LUNCH_PERM.edit);
  const { id } = await ctx.params;
  const input = updateSchema.parse(await parseJson(req));
  return json(await updateRecord(user, idParam(id), input, requestIp(req)));
});

const deleteSchema = z.object({ reason: z.string().trim().min(3, "Give a reason for deleting this record").max(255) });

export const DELETE = handler(async (req, ctx) => {
  const user = await requireApiUser(LUNCH_PERM.delete);
  const { id } = await ctx.params;
  const { reason } = deleteSchema.parse(await parseJson(req));
  await deleteRecord(user, idParam(id), reason, requestIp(req));
  return json({ ok: true });
});
