import { nowIstSnapshot } from "../../lib/date";
import { handler, json, requireApiUser } from "../../lib/http";

export const GET = handler(async () => {
  await requireApiUser();
  return json(nowIstSnapshot());
});
