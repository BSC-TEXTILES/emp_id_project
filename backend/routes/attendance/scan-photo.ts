import { query } from "../../database/connection";
import { can } from "../../lib/auth";
import { HttpError, handler, requireApiUser } from "../../lib/http";
import { employeeInScope } from "../../lib/data-scope";
import { tryReadLocal } from "../../lib/storage";
import { photoThumbnail } from "../../lib/security/image-optimizer";
import { ATT_PERM } from "../../lib/attendance/constants";
import { idParam } from "./_shared";

const RECENT_MS = 2 * 60 * 60 * 1000;

function placeholder(name: string): Response {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("").replace(/[^A-Z0-9]/g, "") || "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="112" viewBox="0 0 96 112"><rect width="96" height="112" fill="#eef2ff"/><text x="48" y="56" dy=".35em" text-anchor="middle" font-family="Arial, sans-serif" font-size="34" font-weight="700" fill="#3730a3">${initials}</text></svg>`;
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "private, max-age=60", "X-Content-Type-Options": "nosniff", "X-Photo-Missing": "1" } });
}

/**
 * Registered photograph of the employee identified by a scan. The operator who
 * made the scan may see it for two hours (the card holder is in front of them,
 * even when assigned to another store); otherwise the usual data scope applies.
 */
export const GET = handler(async (req, ctx) => {
  const user = await requireApiUser();
  const { id } = await ctx.params;
  const rows = await query<{ scannedById: number | null; scannedAt: Date; result: string; employeeId: number | null; fullName: string | null; photoPath: string | null; locationId: number | null; departmentId: number | null }[]>(
    `SELECT s.scannedById, s.scannedAt, s.result, s.employeeId, e.fullName, e.photoPath, e.locationId, e.departmentId
       FROM attendance_scans s LEFT JOIN employees e ON e.id = s.employeeId WHERE s.id = ?`,
    [idParam(id, "scan id")],
  );
  const scan = rows[0];
  if (!scan || !scan.employeeId) throw new HttpError(404, "Photo not found");
  const ownRecentScan = scan.scannedById === user.id && Date.now() - new Date(scan.scannedAt).getTime() < RECENT_MS && scan.result !== "UNAUTHORIZED" && scan.result !== "INVALID_QR";
  const inScope = can(user, ATT_PERM.view) && employeeInScope(user, { id: scan.employeeId, locationId: scan.locationId, departmentId: scan.departmentId });
  if (!ownRecentScan && !inScope) throw new HttpError(404, "Photo not found");

  const history = await query<{ filePath: string }[]>("SELECT filePath FROM employee_photos WHERE employeeId = ? ORDER BY createdAt DESC LIMIT 5", [scan.employeeId]).catch(() => []);
  const candidates = [scan.photoPath, ...history.map((h) => h.filePath)].filter((p, i, all): p is string => Boolean(p) && all.indexOf(p) === i);
  for (const candidate of candidates) {
    const buffer = await tryReadLocal(candidate);
    if (!buffer || buffer.length <= 100) continue;
    const size = Number(req.nextUrl.searchParams.get("size") ?? 320);
    try {
      const thumb = await photoThumbnail(candidate, buffer, Number.isInteger(size) && size >= 48 && size <= 480 ? size : 320);
      return new Response(new Uint8Array(thumb), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" } });
    } catch {
      const ext = candidate.split(".").pop();
      const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
      return new Response(new Uint8Array(buffer), { headers: { "Content-Type": mime, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" } });
    }
  }
  return placeholder(scan.fullName ?? "?");
});
