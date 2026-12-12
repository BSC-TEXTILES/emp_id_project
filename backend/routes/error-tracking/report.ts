import { NextRequest } from "next/server";
import { handler, json, HttpError, clientIp } from "../../lib/http";
import { getSessionUser } from "../../lib/auth";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";
import { recordError, recordPerformanceMetric, type ErrorCategory, type ErrorSeverity } from "../../lib/error-tracker";

export const POST = handler(async (req: NextRequest) => {
  const ip = clientIp(req);
  const rl = rateLimit(rateLimitKey("err-report", ip), 40, 60_000);
  if (!rl.ok) {
    throw new HttpError(429, "Too many error reports");
  }

  const user = await getSessionUser().catch(() => null);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const ALLOWED_METRIC_TYPES = new Set(["API", "DB_QUERY", "PAGE_LOAD", "IMAGE_LOAD"]);
  const ALLOWED_CATEGORIES = new Set<ErrorCategory>([
    "FRONTEND",
    "REACT",
    "API",
    "DATABASE",
    "AUTH",
    "UPLOAD",
    "SYNC",
    "IMAGE",
    "VALIDATION",
    "PERFORMANCE",
    "OTHER",
  ]);
  const ALLOWED_SEVERITIES = new Set<ErrorSeverity>(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);

  if (body.metricType && typeof body.durationMs === "number" && Number.isFinite(body.durationMs)) {
    const rawMetric = String(body.metricType).toUpperCase().slice(0, 30);
    const metricType = ALLOWED_METRIC_TYPES.has(rawMetric) ? (rawMetric as "API" | "DB_QUERY" | "PAGE_LOAD" | "IMAGE_LOAD") : "PAGE_LOAD";
    await recordPerformanceMetric({
      metricType,
      moduleName: String(body.moduleName ?? "frontend").slice(0, 80),
      routeOrEndpoint: String(body.routePath ?? "/").slice(0, 255),
      durationMs: Math.max(0, Math.min(Number(body.durationMs), 600_000)),
      locationId: user?.locationId ?? null,
    });
    return json({ ok: true });
  }

  const message = String(body.message ?? "").trim().slice(0, 2000);
  if (!message) return json({ ok: false }, { status: 400 });

  const rawCategory = body.category ? String(body.category).toUpperCase().slice(0, 40) : "FRONTEND";
  const category: ErrorCategory = ALLOWED_CATEGORIES.has(rawCategory as ErrorCategory) ? (rawCategory as ErrorCategory) : "FRONTEND";
  const rawSeverity = body.severity ? String(body.severity).toUpperCase().slice(0, 20) : "MEDIUM";
  let severity: ErrorSeverity = ALLOWED_SEVERITIES.has(rawSeverity as ErrorSeverity) ? (rawSeverity as ErrorSeverity) : "MEDIUM";
  // Prevent unauthenticated clients from triggering CRITICAL admin alerts.
  if (!user && (severity === "HIGH" || severity === "CRITICAL")) {
    severity = "MEDIUM";
  }

  await recordError({
    title: body.title ? String(body.title).slice(0, 200) : undefined,
    message,
    category,
    severity,
    moduleName: body.moduleName ? String(body.moduleName).slice(0, 80) : undefined,
    routePath: body.routePath ? String(body.routePath).slice(0, 255) : undefined,
    apiEndpoint: body.apiEndpoint ? String(body.apiEndpoint).slice(0, 255) : undefined,
    fileName: body.fileName ? String(body.fileName).slice(0, 255) : undefined,
    lineNumber: typeof body.lineNumber === "number" && Number.isFinite(body.lineNumber) ? body.lineNumber : undefined,
    stackTrace: body.stackTrace ? String(body.stackTrace).slice(0, 4000) : undefined,
    userId: user?.id ?? null,
    locationId: user?.locationId ?? null,
    browserInfo: req.headers.get("user-agent")?.slice(0, 255) ?? undefined,
  });

  return json({ ok: true });
});
