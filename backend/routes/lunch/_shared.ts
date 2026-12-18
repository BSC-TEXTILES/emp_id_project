import type { NextRequest } from "next/server";
import { z } from "zod";
import { HttpError } from "../../lib/http";

const positiveInt = z.coerce.number().int().positive();

export function idParam(value: string | undefined, label = "id"): number {
  const parsed = positiveInt.safeParse(value);
  if (!parsed.success) throw new HttpError(400, `Invalid ${label}`);
  return parsed.data;
}

export function pageParams(req: NextRequest, defaultSize = 25, maxSize = 200) {
  const sp = req.nextUrl.searchParams;
  const page = Number(sp.get("page") ?? 1);
  const pageSize = Number(sp.get("pageSize") ?? defaultSize);
  if (!Number.isInteger(page) || page < 1 || page > 100000) throw new HttpError(422, "Invalid page");
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > maxSize) throw new HttpError(422, "Invalid page size");
  return { page, pageSize };
}

export function periodParam(year: unknown, month: unknown): { year: number; month: number } | null {
  if ((year === null || year === undefined || year === "") && (month === null || month === undefined || month === "")) return null;
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || y < 2000 || y > 2100 || !Number.isInteger(m) || m < 1 || m > 12) {
    throw new HttpError(422, "Choose a valid month and year");
  }
  return { year: y, month: m };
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
