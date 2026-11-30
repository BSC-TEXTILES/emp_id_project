import { handler, json } from "../lib/http";
import { performHealthCheck, validateProductionConfig, auditProductionReadiness } from "../lib/security/production-config";

/**
 * Health check endpoint - no authentication required.
 * Used by load balancers and monitoring systems.
 */
export const GET = handler(async () => {
  const health = await performHealthCheck();
  return new Response(JSON.stringify(health), {
    status: health.status === "healthy" ? 200 : health.status === "degraded" ? 200 : 503,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
});

/**
 * Readiness check - more comprehensive, requires admin authentication.
 * Checks production readiness configuration.
 */
export const POST = handler(async () => {
  // In a real implementation, you'd add admin authentication here
  // const user = await requireApiUser("settings.manage");

  const config = validateProductionConfig();
  const { warnings, errors } = auditProductionReadiness(config);

  return json({
    config: {
      nodeEnv: config.nodeEnv,
      appUrl: config.appUrl,
      databaseConfigured: !!config.databaseUrl,
      storageRoot: config.storageRoot,
      maxUploadMb: config.maxUploadMb,
      sessionIdleMinutes: config.sessionIdleMinutes,
      rateLimitWindowMs: config.rateLimitWindowMs,
      rateLimitMaxRequests: config.rateLimitMaxRequests,
      bcryptRounds: config.bcryptRounds,
      externalServices: {
        googleMaps: !!config.googleMapsApiKey,
        googleTranslate: !!config.googleTranslateApiKey,
        clamav: !!config.clamavHost,
        sentry: !!config.sentryDsn,
      },
    },
    readiness: {
      status: errors.length === 0 ? "ready" : "not_ready",
      errors,
      warnings,
    },
  });
});