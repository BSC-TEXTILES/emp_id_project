import type { NextRequest } from "next/server";
import { z } from "zod";
import { can } from "../../lib/auth";
import { HttpError, handler, noStore, parseJson, requireApiUser } from "../../lib/http";
import { ATT_PERM, QR_MODULES } from "../../lib/attendance/constants";
import { requestIp } from "../../lib/attendance/common";
import { executeQrScan } from "../../lib/qr-engine";
import { rateLimit } from "../../lib/rate-limit";

const scanSchema = z
  .object({
    token: z.string().trim().min(1).max(200).optional(),
    code: z.string().trim().min(1).max(30).regex(/^[A-Za-z0-9/_-]+$/, "Invalid employee ID").optional(),
    locationId: z.coerce.number().int().positive().optional(),
    mode: z.enum(["AUTO", "CHECK_IN", "CHECK_OUT", "VERIFY"]).optional(),
    module: z.enum(QR_MODULES).optional(),
    purpose: z.string().trim().max(60).optional(),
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
  .refine((v) => Boolean(v.token) !== Boolean(v.code), { message: "Send either a QR token or an employee ID", path: ["token"] });

/** Employee Scan & Check-In: routed through the centralized single-QR verification engine. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!can(user, ATT_PERM.scan) && !can(user, "security.scan")) {
    throw new HttpError(403, "You do not have permission to scan employee ID cards");
  }
  const limit = rateLimit(`attendance-scan:${user.id}`, 120, 60_000);
  if (!limit.ok) throw new HttpError(429, `Too many scans. Try again in ${limit.retryAfter} s.`);
  const body = scanSchema.parse(await parseJson(req));
  const resolvedModule =
    body.module ??
    (body.mode === "CHECK_IN"
      ? "ENTRY_TRACKING"
      : body.mode === "CHECK_OUT"
        ? "EXIT_TRACKING"
        : body.mode === "VERIFY"
          ? "EMPLOYEE_VERIFICATION"
          : "ATTENDANCE");
  const res = await executeQrScan(
    user,
    {
      module: resolvedModule,
      purpose: body.purpose,
      token: body.token,
      code: body.code,
      locationId: body.locationId,
      mode: body.mode,
      geoStatus: body.geoStatus,
      geo: body.geo,
    },
    { ip: requestIp(req), userAgent: req.headers.get("user-agent") },
  );
  return noStore(res.outcome ?? res);
});
