import { NextRequest } from "next/server";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { getFilterOptions, listEvents, parseFilters } from "../../lib/audit-trail/queries";

/** GET /api/audit/events — filtered, sorted, server-paginated ledger (scoped to the viewer). */
export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("audit_trail.view");
  const sp = req.nextUrl.searchParams;
  if (sp.get("options") === "1") return json(await getFilterOptions(user));
  const result = await listEvents(user, parseFilters(sp), {
    page: Number(sp.get("page")) || 1,
    pageSize: Number(sp.get("pageSize")) || 25,
    sort: sp.get("sort") ?? undefined,
    dir: sp.get("dir") ?? undefined,
  });
  return json(result);
});

/** The ledger is append-only: no API may change or remove a recorded event. */
export const immutable = handler(async () => {
  throw new HttpError(405, "Audit records are immutable and cannot be modified or deleted");
});
export const PUT = immutable;
export const PATCH = immutable;
export const DELETE = immutable;
export const POST = immutable;
