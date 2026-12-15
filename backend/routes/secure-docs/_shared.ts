import type { NextRequest } from "next/server";
import { clientIp } from "../../lib/http";
import { HttpError } from "../../lib/http";
import type { RequestMeta, ShareInput } from "../../lib/secure-docs/service";

export function requestMeta(req: NextRequest): RequestMeta {
  const ip = clientIp(req);
  return { ip: ip === "unknown" ? null : ip, userAgent: req.headers.get("user-agent") };
}

function parseDate(value: unknown): Date | null {
  if (value == null || value === "") return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new HttpError(422, "Invalid expiry date");
  return d;
}

/** Reads share settings from JSON or multipart form values. */
export function parseShareInput(source: Record<string, unknown>): ShareInput {
  let ids: unknown = source.employeeIds;
  if (typeof ids === "string") {
    const text = ids;
    try {
      ids = JSON.parse(text);
    } catch {
      ids = text.split(",");
    }
  }
  return {
    employeeIds: Array.isArray(ids) ? ids.map(Number) : [],
    accessLevel: String(source.accessLevel ?? "VIEW_ONLY") as ShareInput["accessLevel"],
    expiresAt: parseDate(source.expiresAt),
    message: source.message ? String(source.message).trim() || null : null,
    notifyEmail: source.notifyEmail === undefined ? true : source.notifyEmail === true || source.notifyEmail === "true",
  };
}
