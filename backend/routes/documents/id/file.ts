import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, HttpError } from "../../../lib/http";
import { readStoredFile } from "../../../lib/storage";
import { assertEmployeeInScope } from "../../../lib/scope";

export const GET = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("documents.view");
  const { id } = await ctx.params;
  const document = await prisma.employeeDocument.findUnique({
    where: { id: Number(id) },
    include: { employee: { select: { employeeCode: true, locationId: true, fullName: true } } },
  });
  if (!document) throw new HttpError(404, "Document not found");
  assertEmployeeInScope(user, document.employee.locationId);

  const { buffer } = await readStoredFile(document.filePath);
  const download = req.nextUrl.searchParams.get("download") === "1";
  const safeName = `${document.employee.employeeCode}-${document.title}`.replace(/[^a-zA-Z0-9-_]+/g, "_");

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": document.mimeType,
      "Content-Length": String(buffer.length),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}.${document.filePath.split(".").pop()}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; object-src 'self'; style-src 'unsafe-inline'",
    },
  });
});
