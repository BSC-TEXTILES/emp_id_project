import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { applyRouteSpecificHeaders } from "@bsc/backend/lib/security/headers";
import { adaptiveRateLimiter } from "@bsc/backend/lib/security/rate-limiter";

/**
 * Next.js 16 Proxy for Security Headers & Adaptive API Rate Limiting
 */
export async function proxy(request: NextRequest) {
  const rateLimitResp = await adaptiveRateLimiter(request);
  if (rateLimitResp && rateLimitResp.status === 429) {
    return applyRouteSpecificHeaders(rateLimitResp, request);
  }

  const response = rateLimitResp ?? NextResponse.next();

  // Apply route-specific security headers
  return applyRouteSpecificHeaders(response, request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|public/|\\.well-known).*)",
  ],
};
