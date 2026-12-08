import { NextRequest } from "next/server";
import { handler, json } from "../../lib/http";
import { getSessionUser } from "../../lib/auth";
import { recordError, recordPerformanceMetric, type ErrorCategory, type ErrorSeverity } from "../../lib/error-tracker";

export const POST = handler(async (req: NextRequest) => {
  const user = await getSessionUser().catch(() => null);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (body.metricType && typeof body.durationMs === "number") {
    await recordPerformanceMetric({
      metricType: (String(body.metricType) as "PAGE_LOAD" | "IMAGE_LOAD" | "API") || "PAGE_LOAD",
      moduleName: String(body.moduleName ?? "frontend"),
      routeOrEndpoint: String(body.routePath ?? "/"),
      durationMs: Number(body.durationMs),
      locationId: user?.locationId ?? null,
    });
    return json({ ok: true });
  }

  const message = String(body.message ?? "").trim();
  if (!message) return json({ ok: false }, { status: 400 });

  await recordError({
    title: body.title ? String(body.title) : undefined,
    message,
    category: body.category ? (String(body.category).toUpperCase() as ErrorCategory) : "FRONTEND",
    severity: body.severity ? (String(body.severity).toUpperCase() as ErrorSeverity) : undefined,
    moduleName: body.moduleName ? String(body.moduleName) : undefined,
    routePath: body.routePath ? String(body.routePath) : undefined,
    apiEndpoint: body.apiEndpoint ? String(body.apiEndpoint) : undefined,
    fileName: body.fileName ? String(body.fileName) : undefined,
    lineNumber: typeof body.lineNumber === "number" ? body.lineNumber : undefined,
    stackTrace: body.stackTrace ? String(body.stackTrace) : undefined,
    userId: user?.id ?? null,
    locationId: user?.locationId ?? null,
    browserInfo: req.headers.get("user-agent") ?? undefined,
  });

  return json({ ok: true });
});
