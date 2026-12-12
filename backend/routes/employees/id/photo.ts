import { NextRequest } from "next/server";
import { db, ensureDbSynced } from "../../../lib/db";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../../lib/http";
import { tryReadLocal, saveProfilePhoto } from "../../../lib/storage";
import {assertEmployeeIdInScope} from "../../../lib/scope";
import { logActivity, writeAudit } from "../../../lib/audit";
import { broadcast } from "../../../lib/realtime";

import { can, getSessionUser } from "../../../lib/auth";

/** Staff permissions under which other employees' photos are shown (within data scope). */
const PHOTO_PERMISSIONS = [
  "employees.view",
  "birthdays.view",
  "loans.view",
  "loan_recovery.view",
  "loan_notifications.view",
  "loan_documents.view",
  "qr.view",
  "scan.use",
  "documents.view",
  "bank.view",
  "pf_esi.view",
  "salary_docs.view",
];

/** Initials avatar served when no photograph file is available. */
function placeholderPhoto(fullName: string): Response {
  const initials =
    fullName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("")
      .replace(/[^A-Z0-9]/g, "") || "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="112" viewBox="0 0 96 112"><rect width="96" height="112" fill="#eef2ff"/><text x="48" y="56" dy=".35em" text-anchor="middle" font-family="Arial, sans-serif" font-size="34" font-weight="700" fill="#3730a3">${initials}</text></svg>`;
  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=60",
      "X-Content-Type-Options": "nosniff",
      "X-Photo-Missing": "1",
    },
  });
}

export const GET = handler(async (_req: NextRequest, ctx) => {
  const { id } = await ctx.params;
  const employeeId = Number(id);
  if (!employeeId || isNaN(employeeId)) return placeholderPhoto("Unknown");

  await ensureDbSynced().catch(() => undefined);

  let employee = null;
  try {
    employee = await db.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, employeeCode: true, photoPath: true, locationId: true, fullName: true },
    });
  } catch (err) {
    console.error("[photo GET] Failed to fetch employee photo:", err);
    return placeholderPhoto("Employee");
  }
  if (!employee) return placeholderPhoto("Unknown");

  const qrToken = _req.nextUrl.searchParams.get("token")?.trim();
  let authorizedViaQr = false;
  if (qrToken) {
    const tokenRow = await db.employeeQrToken
      .findFirst({
        where: { token: qrToken, employeeId: employee.id, isActive: true, revokedAt: null },
        select: { id: true },
      })
      .catch(() => null);
    authorizedViaQr = Boolean(tokenRow);
  }

  if (!authorizedViaQr) {
    // Photos appear across modules (directory, loans, birthdays, ID cards), so any
    // signed-in user may load one — but only for an employee inside their data scope
    // (own record for self-service). Anything else gets the initials placeholder.
    const user = await getSessionUser().catch(() => null);
    if (!user) throw new HttpError(401, "Authentication required");
    if (user.employeeId !== employee.id) {
      if (!PHOTO_PERMISSIONS.some((p) => can(user, p))) return placeholderPhoto("?");
      try {
        await assertEmployeeIdInScope(user, employee.id);
      } catch {
        return placeholderPhoto("?");
      }
    }
  }

  // Use the current photo, else the newest earlier photo whose file still exists
  let history: Array<{ filePath: string }> = [];
  try {
    history = await db.employeePhoto.findMany({
      where: { employeeId },
      orderBy: { createdAt: "desc" },
      select: { filePath: true },
    });
  } catch {
    // If table not yet present or query fails, continue with employee.photoPath
  }

  const candidates = [employee.photoPath, ...history.map((h) => h.filePath)].filter(
    (p, i, all): p is string => Boolean(p) && all.indexOf(p) === i,
  );
  let found: { buffer: Buffer; path: string } | null = null;
  for (const candidate of candidates) {
    const buffer = await tryReadLocal(candidate);
    if (buffer && buffer.length > 100) {
      found = { buffer, path: candidate };
      break;
    }
  }
  if (!found) return placeholderPhoto(employee.fullName);

  // Optional thumbnail for dashboard lists: ?size=96 → square WebP (48–480 px).
  const sizeParam = Number(_req.nextUrl.searchParams.get("size"));
  if (Number.isInteger(sizeParam) && sizeParam >= 48 && sizeParam <= 480 && !_req.nextUrl.searchParams.has("download")) {
    try {
      const { default: sharp } = await import("sharp");
      const thumb = await sharp(found.buffer, { failOn: "none" })
        .rotate()
        .resize(sizeParam, sizeParam, { fit: "cover", position: sharp.strategy.attention })
        .webp({ quality: 78 })
        .toBuffer();
      return new Response(new Uint8Array(thumb), {
        headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
      });
    } catch {
      // fall through to the original file
    }
  }

  const { buffer } = found;
  const ext = found.path.split(".").pop() || "jpg";
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  const safeName = employee.fullName.replace(/[^a-zA-Z0-9]/g, "_");
  const headers: Record<string, string> = {
    "Content-Type": mime,
    "Content-Length": String(buffer.length),
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
  };
  if (_req.nextUrl.searchParams.has("download") || _req.nextUrl.searchParams.get("download") === "1") {
    headers["Content-Disposition"] = `attachment; filename="BSC_${employee.employeeCode}_${safeName}_Photo.${ext}"`;
  }
  return new Response(new Uint8Array(buffer), { headers });
});

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.edit");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, employeeCode: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, employee.id);

  const form = await req.formData();
  const file = form.get("photo");
  if (!(file instanceof File)) throw new HttpError(422, "Select a photograph to upload");

  const { optimized, relativePath } = await saveProfilePhoto(file, { folder: `photos/employees/${employeeId}` });

  await db.$transaction(async (tx) => {
    await tx.employee.update({ where: { id: employeeId }, data: { photoPath: relativePath } });
    await tx.employeePhoto.updateMany({ where: { employeeId, isPrimary: true }, data: { isPrimary: false } });
    await tx.employeePhoto.create({
      data: {
        employeeId,
        filePath: relativePath,
        mimeType: optimized.original.format === "jpeg" ? "image/jpeg" : optimized.original.format === "png" ? "image/png" : "image/webp",
        size: optimized.original.buffer.length,
        isPrimary: true,
        uploadedById: user.id,
      },
    });
  });

  // Retain the original file for registration review and photo history.

  await logActivity({ employeeId, actorId: user.id, action: "PHOTO_UPDATED", details: "Employee photograph replaced" });
  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "EMPLOYEE_PHOTO_UPDATED",
    entity: "employee",
    entityId: employeeId,
    ip: clientIp(req),
  });

  broadcast("EMPLOYEE_PHOTO_UPDATED", {
    id: employeeId,
    employeeCode: employee.employeeCode,
    photoPath: relativePath,
    timestamp: Date.now(),
  });

  return json({ photoPath: relativePath, optimized: { thumbnail: optimized.thumbnail.path, webp: optimized.webp.path, avatar: optimized.avatar.path } });
});
