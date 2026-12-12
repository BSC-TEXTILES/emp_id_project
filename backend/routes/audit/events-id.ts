import { NextRequest } from "next/server";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { getEventDetail } from "../../lib/audit-trail/queries";
import { immutable } from "./events";

/** GET /api/audit/events/[id] — one event with metadata, location, export/import details and related events. */
export const GET = handler(async (_req: NextRequest, ctx) => {
  const user = await requireApiUser("audit_trail.view");
  const { id } = await ctx.params;
  const eventId = Number(id);
  if (!Number.isInteger(eventId) || eventId <= 0) throw new HttpError(422, "Invalid event ID");
  return json(await getEventDetail(user, eventId));
});

export const PUT = immutable;
export const PATCH = immutable;
export const DELETE = immutable;
