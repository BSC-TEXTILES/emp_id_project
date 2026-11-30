import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, HttpError } from "../../../lib/http";
import { readStoredFile } from "../../../lib/storage";

export const GET = handler(async (_req: NextRequest, ctx) => {
  await requireApiUser("registrations.view");
  const { id } = await ctx.params;
  const reg = await prisma.employeeRegistration.findUnique({
    where: { id: Number(id) },
    select: { photoPath: true },
  });
  if (!reg?.photoPath) throw new HttpError(404, "No photograph on file");
  const { buffer } = await readStoredFile(reg.photoPath);
  const ext = reg.photoPath.split(".").pop();
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
