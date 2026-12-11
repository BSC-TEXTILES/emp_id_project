import type { NextRequest } from "next/server";
import { z } from "zod";
import type { SessionUser } from "../../lib/auth";
import { HttpError } from "../../lib/http";
import { resolveClientIp } from "../../lib/security/client-ip";
import type { PortfolioFilters } from "../../lib/loans/recovery/queries";

export const PERM = {
  view: "loan_recovery.view",
  import: "loan_recovery.import",
  record: "loan_recovery.record",
  reverse: "loan_recovery.reverse",
  export: "loan_recovery.export",
  settings: "loan_recovery.settings",
  notifications: "loan_notifications.view",
} as const;

const positiveInt = z.coerce.number().int().positive();

export function intParam(req: NextRequest, name: string, opts: { min?: number; max?: number } = {}): number | null {
  const raw = req.nextUrl.searchParams.get(name);
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || (opts.min !== undefined && n < opts.min) || (opts.max !== undefined && n > opts.max)) {
    throw new HttpError(422, `Invalid ${name}`);
  }
  return n;
}

export function idParam(value: string | undefined, label = "id"): number {
  const parsed = positiveInt.safeParse(value);
  if (!parsed.success) throw new HttpError(400, `Invalid ${label}`);
  return parsed.data;
}

/** Common filters; a location outside the user's scope is rejected, never silently widened. */
export function portfolioFilters(req: NextRequest, user: SessionUser): PortfolioFilters {
  const locationId = intParam(req, "locationId", { min: 1 });
  if (locationId && user.scopeLocationIds.length && !user.scopeLocationIds.includes(locationId)) {
    throw new HttpError(403, "That location is outside your access");
  }
  return {
    q: req.nextUrl.searchParams.get("q")?.slice(0, 100) ?? null,
    locationId,
    departmentId: intParam(req, "departmentId", { min: 1 }),
    employeeId: intParam(req, "employeeId", { min: 1 }),
  };
}

export function ip(req: NextRequest): string | null {
  const value = resolveClientIp(req);
  return value === "unknown" ? null : value;
}
