import { NextRequest } from "next/server";
import { can } from "../../lib/auth";
import { employeeInScope } from "../../lib/data-scope";
import { handler, HttpError, clientIp, requireApiUser } from "../../lib/http";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";
import { PHOTO_PLACEHOLDER_SVG, readEmployeePhoto } from "../../lib/id-card/photo";
import { findActiveToken } from "../../lib/id-card/public-profile";

/**
 * GET /api/public/profile/:token/photo — authenticated employee photograph endpoint.
 * Requires a signed-in user who either owns the record or has employees.view within scope.
 */
export const GET = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser();
  const limit = rateLimit(rateLimitKey("public-profile-photo", clientIp(req)), 60, 60_000);
  if (!limit.ok) throw new HttpError(429, "Too many requests");
  const { token } = await ctx.params;
  const row = await findActiveToken(String(token ?? ""));
  if (!row || !row.employee || row.employee.statusCode !== "ACTIVE") {
    throw new HttpError(404, "Not found");
  }
  const isSelf = user.employeeId != null && user.employeeId === row.employee.id;
  const isAuthorizedStaff =
    can(user, "employees.view") &&
    employeeInScope(user, { id: row.employee.id, locationId: row.employee.location?.id ?? null, departmentId: null });
  if (!isSelf && !isAuthorizedStaff) {
    throw new HttpError(403, "Forbidden");
  }
  if (!row.employee.photoPath) {
    throw new HttpError(404, "Not found");
  }
  const raw = await readEmployeePhoto(row.employee.id, row.employee.photoPath);
  if (!raw) {
    // File missing from storage: a neutral silhouette instead of a broken image.
    return new Response(PHOTO_PLACEHOLDER_SVG, {
      headers: { "Content-Type": "image/svg+xml", "Cache-Control": "private, max-age=60", "X-Content-Type-Options": "nosniff" },
    });
  }
  const { default: sharp } = await import("sharp");
  const webp = await sharp(raw, { failOn: "none" })
    .rotate()
    .resize(480, 480, { fit: "cover", position: sharp.strategy.attention })
    .webp({ quality: 82 })
    .toBuffer();
  return new Response(new Uint8Array(webp), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
});
