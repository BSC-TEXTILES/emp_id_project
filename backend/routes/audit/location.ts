import { NextRequest } from "next/server";
import { z } from "zod";
import { execute, query } from "../../lib/db";
import { handler, json, parseJson, requireApiUser, clientIp } from "../../lib/http";
import { recordAuditEvent } from "../../lib/audit-trail/ledger";
import { LOCATION_CAPTURE_STATUSES } from "../../lib/audit-trail/catalog";

const schema = z.object({
  transactionId: z.string().regex(/^[A-Za-z0-9_-]{6,40}$/, "Invalid transaction ID"),
  purpose: z.string().trim().min(2).max(80),
  status: z.enum(LOCATION_CAPTURE_STATUSES.filter((s) => s !== "NOT_REQUESTED") as [string, ...string[]]),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).max(1_000_000).optional(),
  capturedAt: z.string().datetime().optional(),
});

/** Rough classification only: no third-party geo-IP service receives employee IP addresses. */
export function describeIp(ip: string | null): string | null {
  if (!ip) return null;
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|::1$|fc|fd|fe80)/i.test(ip)) return "Private / office network";
  return "Public internet (geo-IP lookup not configured)";
}

/**
 * POST /api/audit/location — the browser reports the outcome of a location
 * request the user was asked to allow (granted with coordinates, denied, or
 * unavailable). It is tied to the transaction of the action it was requested for.
 * Called only after an explicit, explained prompt; nothing is collected in the background.
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const body = schema.parse(await parseJson(req));
  const granted = body.status === "GRANTED" && body.latitude != null && body.longitude != null;
  const ip = clientIp(req);

  const office = user.locationId
    ? await query<{ code: string }[]>("SELECT code FROM locations WHERE id = ?", [user.locationId])
    : [];
  const capturedAt = body.capturedAt ? new Date(body.capturedAt) : new Date();
  await execute(
    `INSERT INTO location_activity_logs (transactionId, userId, purpose, captureStatus, latitude, longitude, accuracyMeters,
       ipAddress, ipApproxLocation, assignedLocationCode, userOfficeLocationCode, capturedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    [
      body.transactionId,
      user.id,
      body.purpose,
      granted ? "GRANTED" : body.status === "GRANTED" ? "UNAVAILABLE" : body.status,
      granted ? body.latitude : null,
      granted ? body.longitude : null,
      granted ? (body.accuracy ?? null) : null,
      ip === "unknown" ? null : ip,
      describeIp(ip === "unknown" ? null : ip),
      office[0]?.code ?? null,
      capturedAt,
    ],
  );

  const eventType = granted ? "LOCATION_CAPTURED" : body.status === "PERMISSION_DENIED" ? "LOCATION_PERMISSION_DENIED" : "LOCATION_UNAVAILABLE";
  await recordAuditEvent({
    eventType,
    transactionId: body.transactionId,
    description: granted
      ? `Browser location shared with permission for: ${body.purpose}${body.accuracy != null ? ` (accuracy ${Math.round(body.accuracy)} m)` : ""}`
      : `${body.status === "PERMISSION_DENIED" ? "Location permission denied" : "Location unavailable"} for: ${body.purpose}`,
    entity: "location",
    metadata: { purpose: body.purpose, status: body.status },
  });
  return json({ ok: true });
});
