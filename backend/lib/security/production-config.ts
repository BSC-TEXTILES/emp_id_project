/**
 * Production Deployment Configuration & Validation
 * Ensures all required environment variables and security settings are properly configured.
 */

import { HttpError } from "../http";

export interface ProductionConfig {
  // Database
  databaseUrl: string;
  shadowDatabaseUrl: string;

  // Application
  appUrl: string;
  appSecret: string;
  nodeEnv: "development" | "production" | "test";

  // Session
  sessionIdleMinutes: number;
  sessionCookieSecure: boolean;

  // File Storage
  storageRoot: string;
  maxUploadMb: number;

  // Security
  bcryptRounds: number;
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;

  // External Services (optional)
  googleMapsApiKey?: string;
  googleTranslateApiKey?: string;
  clamavHost?: string;
  clamavPort?: number;

  // Monitoring
  sentryDsn?: string;
  logLevel: "debug" | "info" | "warn" | "error";
}

const REQUIRED_VARS = [
  "DATABASE_URL",
  "SHADOW_DATABASE_URL",
  "APP_URL",
  "APP_SECRET",
] as const;

const OPTIONAL_VARS = [
  "GOOGLE_MAPS_API_KEY",
  "GOOGLE_TRANSLATE_API_KEY",
  "CLAMAV_HOST",
  "CLAMAV_PORT",
  "SENTRY_DSN",
  "LOG_LEVEL",
] as const;

/**
 * Validates and returns production configuration from environment variables.
 * Throws HttpError if required variables are missing or invalid.
 */
export function validateProductionConfig(): ProductionConfig {
  const missing = REQUIRED_VARS.filter((v) => !process.env[v]);
  if (missing.length > 0) {
    throw new HttpError(500, `Missing required environment variables: ${missing.join(", ")}`);
  }

  const nodeEnv = (process.env.NODE_ENV as ProductionConfig["nodeEnv"]) ?? "development";
  const isProduction = nodeEnv === "production";

  // Validate APP_SECRET strength
  const appSecret = process.env.APP_SECRET!;
  if (appSecret.length < 64) {
    throw new HttpError(500, "APP_SECRET must be at least 64 characters (256-bit key)");
  }

  // Validate DATABASE_URL format
  const databaseUrl = process.env.DATABASE_URL!;
  if (!databaseUrl.startsWith("mysql://") && !databaseUrl.startsWith("postgresql://")) {
    throw new HttpError(500, "DATABASE_URL must be a valid MySQL or PostgreSQL connection string");
  }

  // Validate APP_URL format
  const appUrl = process.env.APP_URL!;
  try {
    new URL(appUrl);
  } catch {
    throw new HttpError(500, "APP_URL must be a valid URL");
  }

  if (isProduction && !appUrl.startsWith("https://")) {
    throw new HttpError(500, "APP_URL must use HTTPS in production");
  }

  // Validate STORAGE_ROOT
  const storageRoot = process.env.STORAGE_ROOT ?? "./backend/storage";
  if (!storageRoot || storageRoot.trim() === "") {
    throw new HttpError(500, "STORAGE_ROOT must be set");
  }

  // Validate numeric values
  const sessionIdleMinutes = Number(process.env.SESSION_IDLE_MINUTES ?? 30);
  if (isNaN(sessionIdleMinutes) || sessionIdleMinutes < 1 || sessionIdleMinutes > 1440) {
    throw new HttpError(500, "SESSION_IDLE_MINUTES must be between 1 and 1440");
  }

  const maxUploadMb = Number(process.env.MAX_UPLOAD_MB ?? 15);
  if (isNaN(maxUploadMb) || maxUploadMb < 1 || maxUploadMb > 100) {
    throw new HttpError(500, "MAX_UPLOAD_MB must be between 1 and 100");
  }

  const rateLimitWindowMs = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60000);
  const rateLimitMaxRequests = Number(process.env.RATE_LIMIT_MAX_REQUESTS ?? 100);

  return {
    databaseUrl,
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL!,
    appUrl,
    appSecret,
    nodeEnv,
    sessionIdleMinutes,
    sessionCookieSecure: isProduction,
    storageRoot,
    maxUploadMb,
    bcryptRounds: Number(process.env.BCRYPT_ROUNDS ?? 12),
    rateLimitWindowMs,
    rateLimitMaxRequests,
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY,
    googleTranslateApiKey: process.env.GOOGLE_TRANSLATE_API_KEY,
    clamavHost: process.env.CLAMAV_HOST,
    clamavPort: Number(process.env.CLAMAV_PORT ?? 3310),
    sentryDsn: process.env.SENTRY_DSN,
    logLevel: (process.env.LOG_LEVEL as ProductionConfig["logLevel"]) ?? "info",
  };
}

/**
 * Validates that the application is ready for production deployment.
 * Returns array of warnings (non-blocking) and errors (blocking).
 */
export function auditProductionReadiness(config: ProductionConfig): { warnings: string[]; errors: string[] } {
  const warnings: string[] = [];
  const errors: string[] = [];

  if (config.nodeEnv !== "production") {
    warnings.push("NODE_ENV is not set to 'production'");
  }

  if (!config.sentryDsn) {
    warnings.push("SENTRY_DSN not configured - error monitoring disabled");
  }

  if (!config.clamavHost) {
    warnings.push("CLAMAV_HOST not configured - malware scanning will use heuristics only");
  }

  if (!config.googleMapsApiKey) {
    warnings.push("GOOGLE_MAPS_API_KEY not configured - address autocomplete disabled");
  }

  if (!config.googleTranslateApiKey) {
    warnings.push("GOOGLE_TRANSLATE_API_KEY not configured - auto-translation disabled");
  }

  if (config.bcryptRounds < 12) {
    warnings.push(`BCRYPT_ROUNDS is ${config.bcryptRounds}, recommended minimum is 12`);
  }

  if (config.maxUploadMb > 20) {
    warnings.push(`MAX_UPLOAD_MB is ${config.maxUploadMb}, consider limiting to 20MB for security`);
  }

  if (config.rateLimitMaxRequests > 200) {
    warnings.push(`RATE_LIMIT_MAX_REQUESTS is ${config.rateLimitMaxRequests}, consider lowering for production`);
  }

  // Check for default/insecure values
  if (config.appSecret === "change-this-in-production" || config.appSecret.includes("default")) {
    errors.push("APP_SECRET appears to be a default/placeholder value");
  }

  if (config.databaseUrl.includes("localhost") && config.nodeEnv === "production") {
    errors.push("DATABASE_URL points to localhost in production");
  }

  if (config.appUrl.startsWith("http://") && config.nodeEnv === "production") {
    errors.push("APP_URL uses HTTP in production - must use HTTPS");
  }

  return { warnings, errors };
}

/**
 * Generates a secure random secret for APP_SECRET.
 * Use this during initial setup: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 */
export function generateAppSecret(): string {
  const crypto = require("crypto");
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Validates file storage permissions and accessibility.
 */
export async function validateStorageAccess(storageRoot: string): Promise<{ readable: boolean; writable: boolean; path: string }> {
  const fs = await import("fs/promises");
  const path = await import("path");

  try {
    await fs.mkdir(storageRoot, { recursive: true });
    const testFile = path.join(storageRoot, ".write-test");
    await fs.writeFile(testFile, "test");
    await fs.readFile(testFile);
    await fs.rm(testFile);
    return { readable: true, writable: true, path: storageRoot };
  } catch (e) {
    return { readable: false, writable: false, path: storageRoot };
  }
}

/**
 * Health check endpoint data.
 */
export interface HealthCheckResult {
  status: "healthy" | "degraded" | "unhealthy";
  timestamp: string;
  checks: {
    database: { status: "up" | "down"; latencyMs?: number; error?: string };
    storage: { status: "up" | "down"; latencyMs?: number; error?: string };
    memory: { usedMb: number; totalMb: number; percentage: number };
    uptime: number;
  };
}

/**
 * Performs comprehensive health check.
 */
export async function performHealthCheck(): Promise<HealthCheckResult> {
  const start = Date.now();
  const checks: HealthCheckResult["checks"] = {
    database: { status: "down" },
    storage: { status: "down" },
    memory: { usedMb: 0, totalMb: 0, percentage: 0 },
    uptime: process.uptime(),
  };

  // Database check
  try {
    const dbStart = Date.now();
    const { prisma } = await import("../db");
    await prisma.$queryRaw`SELECT 1`;
    checks.database = { status: "up", latencyMs: Date.now() - dbStart };
  } catch (e) {
    checks.database = { status: "down", error: e instanceof Error ? e.message : "Unknown error" };
  }

  // Storage check
  try {
    const storageStart = Date.now();
    const storageRoot = process.env.STORAGE_ROOT ?? "./backend/storage";
    const { validateStorageAccess } = await import("./production-config");
    await validateStorageAccess(storageRoot);
    checks.storage = { status: "up", latencyMs: Date.now() - storageStart };
  } catch (e) {
    checks.storage = { status: "down", error: e instanceof Error ? e.message : "Unknown error" };
  }

  // Memory check
  const mem = process.memoryUsage();
  checks.memory = {
    usedMb: Math.round(mem.heapUsed / 1024 / 1024),
    totalMb: Math.round(mem.heapTotal / 1024 / 1024),
    percentage: Math.round((mem.heapUsed / mem.heapTotal) * 100),
  };

  const overallStatus = checks.database.status === "up" && checks.storage.status === "up"
    ? "healthy"
    : checks.database.status === "down" || checks.storage.status === "down"
      ? "unhealthy"
      : "degraded";

  return {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    checks,
  };
}