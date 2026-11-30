import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { handler, requireApiUser } from "../../../lib/http";
import { assertRegistrationInScope } from "../../../lib/scope";
import { tryReadLocal } from "../../../lib/storage";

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
  const regId = Number(id);
  if (!regId || isNaN(regId)) return placeholderPhoto("Unknown");
  // Applicant photographs are personal data: HR access only, within location scope.
  const user = await requireApiUser("registrations.view");
  await assertRegistrationInScope(user, regId);

  let reg: { photoPath: string | null; fullName: string } | null = null;
  try {
    reg = await prisma.employeeRegistration.findUnique({
      where: { id: regId },
      select: { photoPath: true, fullName: true },
    });
  } catch (err) {
    console.error("[reg photo GET] DB query failed:", err);
    return placeholderPhoto("Registration");
  }
  if (!reg) return placeholderPhoto("Unknown");
  if (!reg.photoPath) return placeholderPhoto(reg.fullName);

  const buffer = await tryReadLocal(reg.photoPath);
  if (!buffer || buffer.length <= 100) return placeholderPhoto(reg.fullName);

  const ext = reg.photoPath.split(".").pop();
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
