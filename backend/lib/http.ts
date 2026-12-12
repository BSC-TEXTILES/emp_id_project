import { databaseUnavailable } from "./database-errors";
import { resolveClientIp } from "./security/client-ip";
import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { ZodError } from "zod";
import { getSessionUser, SessionUser, can } from "./auth";
import { ensureDbSynced } from "./db";
import { recordError, recordPerformanceMetric } from "./error-tracker";
import { buildContext, getAuditContext, runWithAuditContext, setAuditActor } from "./audit-trail/context";

export class HttpError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function noStore(data: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json(data, { ...init, headers });
}

/** Rejects cross-site state-changing requests (CSRF defence). */
function assertSameOrigin(req: NextRequest) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  if (!origin) {
    // Same-origin fetch from older browsers may omit Origin; require the custom header instead.
    if (req.headers.get("x-requested-with") !== "bsc-hrms") {
      throw new HttpError(403, "Missing origin header");
    }
    return;
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Invalid origin");
  }
  const trustProxy = process.env.TRUST_PROXY === "true";
  const targetHost = (trustProxy ? req.headers.get("x-forwarded-host") : null) ?? req.headers.get("host");
  if (!targetHost || originHost !== targetHost) {
    throw new HttpError(403, "Cross-origin request blocked");
  }
}

export async function requireApiUser(permission?: string): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Authentication required");
  setAuditActor({
    id: user.id,
    name: user.name,
    roleCode: user.roleCode,
    sessionId: user.sessionId,
    permissions: user.permissions,
  });
  if (permission && !can(user, permission)) {
    const ctx = getAuditContext();
    if (ctx) ctx.notes.deniedPermission = permission;
    throw new HttpError(403, "You do not have permission to perform this action");
  }
  return user;
}

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Wraps route handlers with CSRF, error mapping and no-store defaults, and opens
 * the audit context (transaction ID, IP, device) every audit event in the
 * request inherits. Failed state-changing requests and permission denials are
 * recorded in the audit ledger.
 */
export function handler(fn: Handler): Handler {
  const inner = baseHandler(fn);
  return (req, routeCtx) => {
    const auditCtx = buildContext({
      ip: resolveClientIp(req),
      userAgent: req.headers.get("user-agent"),
      method: req.method,
      path: req.nextUrl?.pathname ?? null,
      transactionId: req.headers.get("x-transaction-id") ?? req.nextUrl?.searchParams.get("atx"),
    });
    return runWithAuditContext(auditCtx, async () => {
      const res = await inner(req, routeCtx);
      try {
        res.headers.set("x-transaction-id", auditCtx.transactionId);
      } catch {
        // immutable headers
      }
      const denied = res.status === 403 && auditCtx.notes.deniedPermission;
      if (denied || (MUTATING.has(req.method) && res.status >= 400 && res.status !== 401)) {
        void recordFailure(req, res, auditCtx.notes.deniedPermission as string | undefined);
      }
      return res;
    });
  };
}

async function recordFailure(req: NextRequest, res: Response, deniedPermission?: string) {
  try {
    let message = "";
    if ((res.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await res.clone().json().catch(() => null)) as { error?: string } | null;
      message = body?.error ?? "";
    }
    const { recordAuditEvent } = await import("./audit-trail/ledger");
    const path = req.nextUrl?.pathname ?? "";
    await recordAuditEvent({
      eventType: res.status === 403 ? "ACCESS_DENIED" : "OPERATION_FAILED",
      result: res.status === 403 ? "DENIED" : "FAILED",
      description: `${req.method} ${path} → ${res.status}${message ? `: ${message}` : ""}`.slice(0, 500),
      permission: deniedPermission ?? null,
      entity: "api",
      entityId: path.slice(0, 60),
      metadata: { status: res.status },
    });
  } catch (error) {
    console.error("[audit-trail] could not record failed request", error);
  }
}

function baseHandler(fn: Handler): Handler {
  return async (req, ctx) => {
    const startedAt = Date.now();
    const correlationId = req.headers.get("x-request-id") || crypto.randomUUID().slice(0, 12);
    const endpoint = req.nextUrl?.pathname ?? "/api";
    // Make the first request wait for first-run migrations/seed instead of
    // querying tables that are still being created on a fresh deployment.
    await ensureDbSynced().catch(() => undefined);
    try {
      assertSameOrigin(req);
      const res = await fn(req, ctx);
      try {
        if (!res.headers.has("Cache-Control")) {
          res.headers.set("Cache-Control", "no-store");
        }
        res.headers.set("x-correlation-id", correlationId);
      } catch {
        // Headers may be immutable on certain Response objects
      }
      const durationMs = Date.now() - startedAt;
      if (durationMs >= 800 && !endpoint.startsWith("/api/error-tracking")) {
        void recordPerformanceMetric({
          metricType: "API",
          moduleName: endpoint.split("/")[2] || "api",
          routeOrEndpoint: endpoint,
          durationMs,
          statusCode: res.status,
        });
      }
      return res;
    } catch (error) {
      if (error instanceof HttpError) {
        return NextResponse.json({ error: error.message, details: error.details }, { status: error.status });
      }
      if (error instanceof ZodError) {
        const fieldErrors: Record<string, string> = {};
        for (const issue of error.issues) {
          const key = issue.path.join(".") || "_form";
          if (!fieldErrors[key]) fieldErrors[key] = issue.message;
        }
        return NextResponse.json(
          { error: "Please correct the highlighted fields", fieldErrors },
          { status: 422 },
        );
      }
      if (
        error &&
        typeof error === "object" &&
        ((error as { code?: string }).code === "ER_DUP_ENTRY" ||
          (error as { code?: string }).code === "P2002" ||
          (error as { errno?: number }).errno === 1062)
      ) {
        return NextResponse.json(
          { error: "A record with this name or code already exists." },
          { status: 409 },
        );
      }
      if (databaseUnavailable(error)) {
        const errInfo =
          error && typeof error === "object"
            ? `${(error as { code?: string }).code ?? "UNKNOWN"}: ${(error as { message?: string }).message ?? ""}`
            : String(error);
        console.error("[api] database unavailable:", errInfo);
        if (!endpoint.startsWith("/api/error-tracking")) {
          void recordError({
            title: `Database Unavailable on ${endpoint}`,
            message: errInfo,
            category: "DATABASE",
            severity: "CRITICAL",
            apiEndpoint: endpoint,
            correlationId,
          });
        }
        return NextResponse.json({ error: "The database is temporarily unavailable. Your request could not be completed. Please contact the administrator before retrying." }, { status: 503, headers: { "Cache-Control": "no-store" } });
      }
      console.error("[api] unhandled error", error);
      if (!endpoint.startsWith("/api/error-tracking")) {
        void recordError({
          title: `Unhandled API Error on ${endpoint}`,
          message: error instanceof Error ? error.message : String(error),
          stackTrace: error instanceof Error ? error.stack : undefined,
          category: "API",
          severity: "HIGH",
          apiEndpoint: endpoint,
          correlationId,
        });
      }
      return NextResponse.json({ error: "Something went wrong. Please try again.", correlationId }, { status: 500 });
    }
  };
}

export async function parseJson(req: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(400, "Invalid request body");
    }
    return body as Record<string, unknown>;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "Invalid JSON body");
  }
}

export function clientIp(req: NextRequest): string {
  return resolveClientIp(req);
}
