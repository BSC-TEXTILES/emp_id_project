/**
 * Enterprise Rate Limiting Middleware
 * Configurable per-route rate limiting with multiple strategies.
 */

import { NextRequest, NextResponse } from "next/server";
import { resolveClientIp } from "./client-ip";
import { rateLimit, rateLimitKey } from "../rate-limit";
import { HttpError } from "../http";

export interface RateLimitConfig {
  /** Maximum requests allowed in the window */
  limit: number;
  /** Time window in milliseconds */
  windowMs: number;
  /** Custom key generator (defaults to IP + path) */
  keyGenerator?: (request: NextRequest) => string;
  /** Message when rate limited */
  message?: string;
  /** HTTP status code for rate limit */
  statusCode?: number;
  /** Skip successful requests from count */
  skipSuccessfulRequests?: boolean;
  /** Skip failed requests from count */
  skipFailedRequests?: boolean;
  /** Custom handler when rate limited */
  handler?: (request: NextRequest, retryAfter: number) => NextResponse;
}

/**
 * Predefined rate limit configs for different endpoint types
 */
export const RATE_LIMIT_CONFIGS = {
  /** Strict: 20 req/min - for destructive operations */
  strict: {
    limit: 20,
    windowMs: 60_000,
    message: "Too many delete requests. Please wait and try again.",
    statusCode: 429,
  } as RateLimitConfig,

  /** Standard: 100 req/min - for general API access */
  standard: {
    limit: 100,
    windowMs: 60_000,
    message: "Too many requests. Please slow down.",
    statusCode: 429,
  } as RateLimitConfig,

  /** Generous: 120 req/min - for places autocomplete */
  generous: {
    limit: 120,
    windowMs: 60_000,
    message: "Too many requests. Please wait before continuing.",
    statusCode: 429,
  } as RateLimitConfig,

  /** Login: 5 req/15min - for authentication endpoints */
  auth: {
    limit: 5,
    windowMs: 15 * 60_000,
    message: "Too many login attempts. Please try again later.",
    statusCode: 429,
  } as RateLimitConfig,

  /** File upload: 10 req/5min */
  upload: {
    limit: 10,
    windowMs: 5 * 60_000,
    message: "Too many uploads. Please wait before uploading more files.",
    statusCode: 429,
  } as RateLimitConfig,

  /** Export: 20 req/min - bounds heavy PDF/XLSX generation without blocking normal use */
  export: {
    limit: 20,
    windowMs: 60_000,
    message: "Too many export requests. Please wait before generating another report.",
    statusCode: 429,
  } as RateLimitConfig,
};

/**
 * Creates a rate limiter middleware for API routes
 */
export function createRateLimiter(config: RateLimitConfig) {
  const {
    limit,
    windowMs,
    keyGenerator = defaultKeyGenerator,
    message = "Too many requests. Please try again later.",
    statusCode = 429,
    skipSuccessfulRequests = false,
    skipFailedRequests = false,
    handler = defaultRateLimitHandler,
  } = config;

  return async function rateLimiterMiddleware(request: NextRequest) {
    const key = keyGenerator(request);
    const limited = rateLimit(key, limit, windowMs);

    // Add rate limit headers to all responses
    const response = NextResponse.next();
    response.headers.set("X-RateLimit-Limit", String(limit));
    response.headers.set("X-RateLimit-Remaining", String(Math.max(0, limit - (limited.ok ? 1 : 0))));
    response.headers.set("X-RateLimit-Reset", String(Math.ceil((Date.now() + windowMs) / 1000)));

    if (!limited.ok) {
      response.headers.set("Retry-After", String(limited.retryAfter));
      return handler(request, limited.retryAfter, message, statusCode);
    }

    // Store rate limit info on request for downstream use
    (request as any).rateLimit = {
      limit,
      remaining: limited.ok ? limit - 1 : 0,
      resetAt: Date.now() + windowMs,
    };

    return response;
  };
}

/**
 * Default key generator: IP + path
 */
function defaultKeyGenerator(request: NextRequest): string {
  const ip = resolveClientIp(request);
  const path = request.nextUrl.pathname;
  return rateLimitKey("api", ip, path);
}

/**
 * Default rate limit handler
 */
function defaultRateLimitHandler(
  request: NextRequest,
  retryAfter: number,
  message: string,
  statusCode: number,
): NextResponse {
  return NextResponse.json(
    { error: message, retryAfter },
    {
      status: statusCode,
      headers: {
        "Retry-After": String(retryAfter),
        "X-RateLimit-Limit": String(0),
        "X-RateLimit-Remaining": String(0),
        "X-RateLimit-Reset": String(Math.ceil((Date.now() + retryAfter * 1000) / 1000)),
      },
    },
  );
}

/**
 * Middleware that applies different rate limits based on route
 */
/**
 * The Loan Reports screen re-queries its JSON on every filter change, so viewing
 * it uses the standard limit; only Excel/PDF downloads count as exports.
 */
function isLoanReportView(request: NextRequest): boolean {
  const { pathname, searchParams } = request.nextUrl;
  if (pathname === "/dashboard/loan-management/reports") return true;
  if (pathname !== "/api/loan-recovery/reports") return false;
  const format = searchParams.get("format");
  return format !== "xlsx" && format !== "pdf";
}

export async function adaptiveRateLimiter(request: NextRequest): Promise<NextResponse | null> {
  const pathname = request.nextUrl.pathname;

  // Determine which config to use based on route
  let config: RateLimitConfig | null = null;

  if (
    pathname === "/api/auth/login" ||
    pathname === "/api/auth/employee-login" ||
    pathname === "/api/auth/change-password" ||
    pathname === "/api/auth/forgot-password" ||
    pathname === "/api/auth/reset-password"
  ) {
    config = RATE_LIMIT_CONFIGS.auth;
  } else if (pathname.startsWith("/api/auth/")) {
    config = RATE_LIMIT_CONFIGS.standard;
  } else if (pathname.includes("/photo") && request.method === "POST") {
    config = RATE_LIMIT_CONFIGS.upload;
  } else if ((pathname.includes("/export") || pathname.includes("/reports")) && !isLoanReportView(request)) {
    // Downloads get their own counter so on-screen report views never use up the export allowance.
    config = { ...RATE_LIMIT_CONFIGS.export, keyGenerator: (req) => `${defaultKeyGenerator(req)}|export` };
  } else if (["DELETE", "POST", "PUT", "PATCH"].includes(request.method) && pathname.includes("/api/")) {
    config = RATE_LIMIT_CONFIGS.strict;
  } else if (pathname.startsWith("/api/")) {
    config = RATE_LIMIT_CONFIGS.standard;
  }

  if (!config) return null; // No rate limiting for non-API routes

  const middleware = createRateLimiter(config);
  return middleware(request);
}

/**
 * Checks if a request should be rate limited based on user role
 * Admins and super admins get higher limits
 */
export function getRateLimitForRole(roleCode: string): { limit: number; windowMs: number } {
  const multipliers: Record<string, number> = {
    SUPER_ADMIN: 10,
    ADMIN: 5,
    HR_ADMIN: 3,
    HR_EXECUTIVE: 2,
    LOCATION_MANAGER: 2,
    DEPARTMENT_MANAGER: 2,
    TEAM_MANAGER: 1.5,
    EMPLOYEE: 1,
  };

  const multiplier = multipliers[roleCode] ?? 1;
  return {
    limit: Math.floor(100 * multiplier),
    windowMs: 60_000,
  };
}