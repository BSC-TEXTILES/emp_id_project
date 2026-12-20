import type { NextRequest } from "next/server";
import { z } from "zod";
import { can } from "../../lib/auth";
import { ATT_PERM } from "../../lib/attendance/constants";
import { locationParam, requestIp } from "../../lib/attendance/common";
import { verifyEmployeeIdentity } from "../../lib/security/queries";
import { HttpError, handler, noStore, parseJson, requireApiUser } from "../../lib/http";
import { rateLimit } from "../../lib/rate-limit";

const verifySchema = z
  .object({
    token: z.string().trim().min(1).max(200).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    locationId: z.coerce.number().int().positive().optional(),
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
  .refine((v) => Boolean(v.token) || Boolean(v.q), { message: "Provide a QR token or exact search query", path: ["q"] });

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!can(user, "security.view") && !can(user, "security.scan") && !can(user, ATT_PERM.scan) && !can(user, "scan.use")) {
    throw new HttpError(403, "You do not have permission to verify employee identities");
  }
  const limit = rateLimit(`security-verify:${user.id}`, 120, 60_000);
  if (!limit.ok) throw new HttpError(429, `Too many requests. Try again in ${limit.retryAfter}s.`);
  const sp = req.nextUrl.searchParams;
  const parsed = verifySchema.parse({
    token: sp.get("token") ?? undefined,
    q: sp.get("q") ?? undefined,
    locationId: locationParam(sp, user) ?? undefined,
  });
  const result = await verifyEmployeeIdentity(user, parsed, {
    ip: requestIp(req),
    userAgent: req.headers.get("user-agent"),
  });
  return noStore(result);
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!can(user, "security.view") && !can(user, "security.scan") && !can(user, ATT_PERM.scan) && !can(user, "scan.use")) {
    throw new HttpError(403, "You do not have permission to verify employee identities");
  }
  const limit = rateLimit(`security-verify:${user.id}`, 120, 60_000);
  if (!limit.ok) throw new HttpError(429, `Too many requests. Try again in ${limit.retryAfter}s.`);
  const body = verifySchema.parse(await parseJson(req));
  const result = await verifyEmployeeIdentity(user, body, {
    ip: requestIp(req),
    userAgent: req.headers.get("user-agent"),
  });
  return noStore(result);
});
