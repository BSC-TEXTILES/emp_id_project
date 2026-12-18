import { handler, json, parseJson, requireApiUser } from "../../lib/http";
import { parseFilters, requestIp } from "../../lib/lunch/common";
import { LUNCH_PERM } from "../../lib/lunch/constants";
import { createRecord, listRecords, recordInputSchema } from "../../lib/lunch/records";
import { pageParams } from "./_shared";

export const GET = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.view);
  const sp = req.nextUrl.searchParams;
  const filters = parseFilters(sp, user);
  return json(await listRecords(user, filters, { ...pageParams(req, 25, 100), sort: sp.get("sort"), dir: sp.get("dir") }));
});

export const POST = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.create);
  const input = recordInputSchema.parse(await parseJson(req));
  const record = await createRecord(user, input, requestIp(req));
  return json({ record }, { status: 201 });
});
