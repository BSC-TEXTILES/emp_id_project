import { NextRequest } from "next/server";
import { handler, HttpError, clientIp } from "../../lib/http";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";
import { PHOTO_PLACEHOLDER_SVG, readEmployeePhoto } from "../../lib/id-card/photo";
import { getIdCardConfig } from "../../lib/id-card/config";
import { findActiveToken } from "../../lib/id-card/public-profile";

/**
 * GET /api/public/profile/:token/photo — the employee photograph for the public
 * QR profile. Served only while the QR is active, the employee is active and
 * the administrator shows photographs publicly. Resized; no EXIF metadata.
 */
export const GET = handler(async (req: NextRequest, ctx) => {
  const limit = rateLimit(rateLimitKey("public-profile-photo", clientIp(req)), 60, 60_000);
  if (!limit.ok) throw new HttpError(429, "Too many requests");
  const { token } = await ctx.params;
  const row = await findActiveToken(String(token ?? ""));
  const config = await getIdCardConfig();
  if (!row || row.employee?.statusCode !== "ACTIVE" || !config.profileFields.photo || !row.employee.photoPath) {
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
