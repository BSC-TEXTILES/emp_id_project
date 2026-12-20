import { z } from "zod";
import { HttpError } from "../../lib/http";

const positiveInt = z.coerce.number().int().positive();

export function idParam(value: string | undefined, label = "id"): number {
  const parsed = positiveInt.safeParse(value);
  if (!parsed.success) throw new HttpError(400, `Invalid ${label}`);
  return parsed.data;
}

export function fileResponse(body: Uint8Array | Buffer, fileName: string, contentType: string): Response {
  const safeName = fileName.replace(/[^A-Za-z0-9._-]+/g, "_");
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
