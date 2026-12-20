import { can } from "../../lib/auth";
import { ATT_PERM } from "../../lib/attendance/constants";
import { intParam, locationParam, parseRange } from "../../lib/attendance/common";
import { entryExitTransactions } from "../../lib/security/queries";
import { HttpError, handler, noStore, requireApiUser } from "../../lib/http";

export const GET = handler(async (req) => {
  const user = await requireApiUser();
  if (!can(user, "security.view") && !can(user, ATT_PERM.view)) {
    throw new HttpError(403, "You do not have permission to view Entry & Exit Tracking");
  }
  const sp = req.nextUrl.searchParams;
  const range = parseRange(sp);
  const txType = (sp.get("transactionType") ?? "ALL").toUpperCase();
  if (!["ALL", "ENTRY", "EXIT"].includes(txType)) throw new HttpError(422, "Invalid transaction type");
  const page = Number(sp.get("page") ?? 1);
  const pageSize = Number(sp.get("pageSize") ?? 25);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 200) {
    throw new HttpError(422, "Invalid pagination");
  }

  const data = await entryExitTransactions(user, range, {
    locationId: locationParam(sp, user),
    guardId: intParam(sp, "guardId"),
    q: sp.get("q")?.trim().slice(0, 100) || null,
    transactionType: txType as "ALL" | "ENTRY" | "EXIT",
    page,
    pageSize,
  });
  return noStore(data);
});
