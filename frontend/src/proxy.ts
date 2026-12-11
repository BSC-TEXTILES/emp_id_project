import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { applyRouteSpecificHeaders } from "@bsc/backend/lib/security/headers";
import { adaptiveRateLimiter } from "@bsc/backend/lib/security/rate-limiter";

/**
 * Next.js Middleware for Security Headers & Adaptive API Rate Limiting
 */
export async function middleware(request: NextRequest) {
  const rateLimitResp = await adaptiveRateLimiter(request);
  if (rateLimitResp && rateLimitResp.status === 429) {
    return applyRouteSpecificHeaders(rateLimitResp, request);
  }

  const response = rateLimitResp ?? NextResponse.next();

  // Apply route-specific security headers
  return applyRouteSpecificHeaders(response, request);
}

/**
 * Configure which routes the middleware runs on.
 * We apply to all routes except static assets and Next.js internals.
 */
export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     * - .well-known (ACME challenges, etc.)
     */
    "/((?!_next/static|_next/image|favicon.ico|public/|\\.well-known).*)",
  ],
};