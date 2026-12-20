import { can } from "../../lib/auth";
import { HttpError, handler, noStore, requireApiUser } from "../../lib/http";
import { ATT_PERM } from "../../lib/attendance/constants";
import { intParam, locationParam, parseRange } from "../../lib/attendance/common";
import { scanCount, scanRows } from "../../lib/attendance/queries";

/** Scan log: every attempt (accepted, duplicate, refused, invalid) with device and GPS. */
export const GET = handler(async (req) => {
  const user = await requireApiUser();
  if (!can(user, ATT_PERM.view) && !can(user, "security.view")) {
    throw new HttpError(403, "You do not have permission to perform this action");
  }
  const sp = req.nextUrl.searchParams;
  const range = parseRange(sp);
  const groupRaw = sp.get("result") ?? "all";
  if (!["all", "accepted", "rejected"].includes(groupRaw)) throw new HttpError(422, "Invalid result filter");
  const page = Number(sp.get("page") ?? 1);
  const pageSize = Number(sp.get("pageSize") ?? 50);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 200) throw new HttpError(422, "Invalid page");
  const f = {
    from: range.from,
    to: range.to,
    employeeId: intParam(sp, "employeeId"),
    locationId: locationParam(sp, user),
    group: groupRaw as "all" | "accepted" | "rejected",
    q: sp.get("q")?.trim().slice(0, 100) || null,
  };
  const [total, rows] = await Promise.all([scanCount(user, f), scanRows(user, f, pageSize, (page - 1) * pageSize)]);
  return noStore({ total, page, pageSize, rows });
});
