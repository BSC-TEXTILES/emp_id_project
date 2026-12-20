import type { NextRequest } from "next/server";
import { z } from "zod";
import { QR_MODULES } from "../../lib/attendance/constants";
import { requestIp } from "../../lib/attendance/common";
import { executeQrScan } from "../../lib/qr-engine";
import { HttpError, handler, noStore, parseJson, requireApiUser } from "../../lib/http";
import { rateLimit } from "../../lib/rate-limit";

const executeSchema = z
  .object({
    module: z.enum(QR_MODULES).default("SECURITY_GUARD"),
    purpose: z.string().trim().max(60).optional(),
    token: z.string().trim().min(1).max(200).optional(),
    code: z.string().trim().min(1).max(60).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    locationId: z.coerce.number().int().positive().optional(),
    mode: z.enum(["AUTO", "CHECK_IN", "CHECK_OUT", "VERIFY"]).optional(),
    geoStatus: z.enum(["GRANTED", "DENIED", "UNAVAILABLE", "OFF"]).optional(),
    geo: z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracy: z.number().min(0).max(100000).nullable().optional(),
      })
      .nullable()
      .optional(),
  })
  .refine((v) => Boolean(v.token) || Boolean(v.code) || Boolean(v.q), {
    message: "Provide a QR token or exact employee search identifier",
    path: ["token"],
  });

/**
 * Unified single-QR verification & module execution endpoint.
 * One employee QR code drives every authorized workflow in the organization.
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const limit = rateLimit(`qr-execute:${user.id}`, 120, 60_000);
  if (!limit.ok) throw new HttpError(429, `Too many scans. Try again in ${limit.retryAfter} s.`);
  const body = executeSchema.parse(await parseJson(req));
  const result = await executeQrScan(user, body, {
    ip: requestIp(req),
    userAgent: req.headers.get("user-agent"),
  });
  return noStore(result);
});
