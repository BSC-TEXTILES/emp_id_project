import { NextRequest } from "next/server";
import { z } from "zod";
import { handler, json, parseJson, requireApiUser, HttpError } from "../../lib/http";
import { can } from "../../lib/auth";
import { recordAuditEvent } from "../../lib/audit-trail/ledger";
import { CLIENT_REPORTABLE_EVENTS } from "../../lib/audit-trail/catalog";
import { assertEmployeeVisible } from "../../lib/audit-trail/queries";

const schema = z.object({
  eventType: z.enum(CLIENT_REPORTABLE_EVENTS),
  employeeId: z.coerce.number().int().positive().optional(),
  details: z.string().trim().max(300).optional(),
});

/**
 * POST /api/audit/client-event — the few UI moments the server cannot observe
 * on its own (a registration form being opened, a filter applied on screen).
 * Only whitelisted types are accepted; the server stamps the authenticated
 * user, time, IP and device, so the browser cannot forge who or when.
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const body = schema.parse(await parseJson(req));
  if (body.eventType === "REGISTRATION_FORM_OPENED" && !can(user, "registrations.create")) {
    throw new HttpError(403, "You do not have permission to register employees");
  }
  if (body.employeeId) await assertEmployeeVisible(user, body.employeeId);
  const event = await recordAuditEvent({
    eventType: body.eventType,
    description: body.details ? `${body.details}` : undefined,
    employeeId: body.employeeId ?? null,
    entity: "ui",
    metadata: { source: "browser" },
  });
  return json({ ok: true, eventId: event?.id ?? null });
});
