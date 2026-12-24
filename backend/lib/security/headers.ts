/**
 * Enterprise Security Headers Middleware
 * Implements comprehensive security headers per OWASP recommendations.
 */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export interface SecurityHeadersConfig {
  /** Content Security Policy directives */
  csp?: {
    defaultSrc?: string[];
    scriptSrc?: string[];
    styleSrc?: string[];
    imgSrc?: string[];
    fontSrc?: string[];
    connectSrc?: string[];
    frameSrc?: string[];
    objectSrc?: string[];
    baseUri?: string[];
    formAction?: string[];
    frameAncestors?: string[];
    upgradeInsecureRequests?: boolean;
    blockAllMixedContent?: boolean;
  };
  /** HTTP Strict Transport Security */
  hsts?: {
    maxAge?: number;
    includeSubDomains?: boolean;
    preload?: boolean;
  };
  /** X-Frame-Options */
  frameOptions?: "DENY" | "SAMEORIGIN" | "ALLOW-FROM";
  /** X-Content-Type-Options */
  contentTypeOptions?: boolean;
  /** Referrer-Policy */
  referrerPolicy?: string;
  /** Permissions-Policy (Feature-Policy) */
  permissionsPolicy?: Record<string, string[]>;
  /** Cross-Origin-Embedder-Policy */
  crossOriginEmbedderPolicy?: "require-corp" | "credentialless" | "unsafe-none";
  /** Cross-Origin-Opener-Policy */
  crossOriginOpenerPolicy?: "same-origin" | "same-origin-allow-popups" | "unsafe-none";
  /** Cross-Origin-Resource-Policy */
  crossOriginResourcePolicy?: "same-origin" | "same-site" | "cross-origin";
  /** X-XSS-Protection (legacy but still useful) */
  xssProtection?: boolean;
  /** Custom headers */
  customHeaders?: Record<string, string>;
}

const DEFAULT_CONFIG: Required<SecurityHeadersConfig> = {
  csp: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", "data:", "blob:"],
    fontSrc: ["'self'", "data:"],
    connectSrc: ["'self'"],
    frameSrc: ["'none'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    upgradeInsecureRequests: true,
    blockAllMixedContent: true,
  },
  hsts: {
    maxAge: 31536000, // 1 year
    includeSubDomains: true,
    preload: true,
  },
  frameOptions: "DENY",
  contentTypeOptions: true,
  referrerPolicy: "strict-origin-when-cross-origin",
  permissionsPolicy: {
    accelerometer: [],
    camera: ["self"],
    geolocation: ["self"],
    gyroscope: [],
    magnetometer: [],
    microphone: [],
    payment: [],
    usb: [],
    "fullscreen": ["self"],
    "picture-in-picture": [],
  },
  crossOriginEmbedderPolicy: "require-corp",
  crossOriginOpenerPolicy: "same-origin",
  crossOriginResourcePolicy: "same-origin",
  xssProtection: true,
  customHeaders: {},
};

/**
 * Builds the Content-Security-Policy header value from config.
 */
function buildCSPHeader(csp: SecurityHeadersConfig["csp"]): string {
  const directives: string[] = [];

  const addDirective = (name: string, values: string[]) => {
    if (values.length > 0) {
      directives.push(`${name} ${values.join(" ")}`);
    }
  };

  if (csp?.defaultSrc?.length) addDirective("default-src", csp.defaultSrc);
  if (csp?.scriptSrc?.length) addDirective("script-src", csp.scriptSrc);
  if (csp?.styleSrc?.length) addDirective("style-src", csp.styleSrc);
  if (csp?.imgSrc?.length) addDirective("img-src", csp.imgSrc);
  if (csp?.fontSrc?.length) addDirective("font-src", csp.fontSrc);
  if (csp?.connectSrc?.length) addDirective("connect-src", csp.connectSrc);
  if (csp?.frameSrc?.length) addDirective("frame-src", csp.frameSrc);
  if (csp?.objectSrc?.length) addDirective("object-src", csp.objectSrc);
  if (csp?.baseUri?.length) addDirective("base-uri", csp.baseUri);
  if (csp?.formAction?.length) addDirective("form-action", csp.formAction);
  if (csp?.frameAncestors?.length) addDirective("frame-ancestors", csp.frameAncestors);
  if (csp?.upgradeInsecureRequests) directives.push("upgrade-insecure-requests");
  if (csp?.blockAllMixedContent) directives.push("block-all-mixed-content");

  return directives.join("; ");
}

/**
 * Builds the Permissions-Policy header value from config.
 */
function buildPermissionsPolicyHeader(policy: Record<string, string[]>): string {
  return Object.entries(policy)
    .map(([feature, allowlist]) => {
      if (allowlist.length === 0) return `${feature}=()`;
      return `${feature}=(${allowlist.join(" ")})`;
    })
    .join(", ");
}

/**
 * Applies security headers to a NextResponse.
 */
export function applySecurityHeaders(
  response: NextResponse,
  config: SecurityHeadersConfig = {},
): NextResponse {
  const finalConfig = { ...DEFAULT_CONFIG, ...config };

  // Content Security Policy
  const cspHeader = buildCSPHeader(finalConfig.csp);
  if (cspHeader) {
    response.headers.set("Content-Security-Policy", cspHeader);
  }

  // HTTP Strict Transport Security
  if (finalConfig.hsts) {
    const hstsParts = [`max-age=${finalConfig.hsts.maxAge}`];
    if (finalConfig.hsts.includeSubDomains) hstsParts.push("includeSubDomains");
    if (finalConfig.hsts.preload) hstsParts.push("preload");
    response.headers.set("Strict-Transport-Security", hstsParts.join("; "));
  }

  // X-Frame-Options
  if (finalConfig.frameOptions) {
    response.headers.set("X-Frame-Options", finalConfig.frameOptions);
  }

  // X-Content-Type-Options
  if (finalConfig.contentTypeOptions) {
    response.headers.set("X-Content-Type-Options", "nosniff");
  }

  // Referrer-Policy
  if (finalConfig.referrerPolicy) {
    response.headers.set("Referrer-Policy", finalConfig.referrerPolicy);
  }

  // Permissions-Policy
  if (finalConfig.permissionsPolicy) {
    const permissionsHeader = buildPermissionsPolicyHeader(finalConfig.permissionsPolicy);
    response.headers.set("Permissions-Policy", permissionsHeader);
  }

  // Cross-Origin-Embedder-Policy
  if (finalConfig.crossOriginEmbedderPolicy) {
    response.headers.set("Cross-Origin-Embedder-Policy", finalConfig.crossOriginEmbedderPolicy);
  }

  // Cross-Origin-Opener-Policy
  if (finalConfig.crossOriginOpenerPolicy) {
    response.headers.set("Cross-Origin-Opener-Policy", finalConfig.crossOriginOpenerPolicy);
  }

  // Cross-Origin-Resource-Policy
  if (finalConfig.crossOriginResourcePolicy) {
    response.headers.set("Cross-Origin-Resource-Policy", finalConfig.crossOriginResourcePolicy);
  }

  // X-XSS-Protection (legacy)
  if (finalConfig.xssProtection) {
    response.headers.set("X-XSS-Protection", "1; mode=block");
  }

  // Custom headers
  if (finalConfig.customHeaders) {
    for (const [key, value] of Object.entries(finalConfig.customHeaders)) {
      response.headers.set(key, value);
    }
  }

  return response;
}

/**
 * Creates a middleware function that applies security headers to all responses.
 */
export function createSecurityHeadersMiddleware(config: SecurityHeadersConfig = {}) {
  return async function securityHeadersMiddleware(request: NextRequest) {
    // Allow the request to proceed
    const response = NextResponse.next();

    // Apply security headers
    return applySecurityHeaders(response, config);
  };
}

/**
 * Configuration for API routes (more restrictive CSP)
 */
export const API_CSP_CONFIG: SecurityHeadersConfig = {
  csp: {
    defaultSrc: ["'none'"],
    scriptSrc: ["'none'"],
    styleSrc: ["'none'"],
    imgSrc: ["'none'"],
    fontSrc: ["'none'"],
    connectSrc: ["'self'"],
    frameSrc: ["'none'"],
    objectSrc: ["'none'"],
    baseUri: ["'none'"],
    formAction: ["'none'"],
    frameAncestors: ["'none'"],
    upgradeInsecureRequests: true,
    blockAllMixedContent: true,
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true,
  },
  frameOptions: "DENY",
  contentTypeOptions: true,
  referrerPolicy: "strict-origin-when-cross-origin",
  permissionsPolicy: {
    accelerometer: [],
    camera: [],
    geolocation: [],
    gyroscope: [],
    magnetometer: [],
    microphone: [],
    payment: [],
    usb: [],
  },
  crossOriginEmbedderPolicy: "require-corp",
  crossOriginOpenerPolicy: "same-origin",
  crossOriginResourcePolicy: "same-origin",
  xssProtection: true,
};

/**
 * Configuration for document/image serving routes (allows inline images)
 */
export const DOCUMENT_CSP_CONFIG: SecurityHeadersConfig = {
  csp: {
    defaultSrc: ["'none'"],
    scriptSrc: ["'none'"],
    styleSrc: ["'none'"],
    imgSrc: ["'self'", "data:", "blob:"],
    fontSrc: ["'none'"],
    connectSrc: ["'self'"],
    frameSrc: ["'none'"],
    objectSrc: ["'none'"],
    baseUri: ["'none'"],
    formAction: ["'none'"],
    frameAncestors: ["'none'"],
    upgradeInsecureRequests: true,
    blockAllMixedContent: true,
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true,
  },
  frameOptions: "DENY",
  contentTypeOptions: true,
  referrerPolicy: "strict-origin-when-cross-origin",
  permissionsPolicy: {
    accelerometer: [],
    camera: [],
    geolocation: [],
    gyroscope: [],
    magnetometer: [],
    microphone: [],
    payment: [],
    usb: [],
  },
  crossOriginEmbedderPolicy: "require-corp",
  crossOriginOpenerPolicy: "same-origin",
  crossOriginResourcePolicy: "cross-origin", // Allow images to be loaded cross-origin
  xssProtection: true,
};

/**
 * Configuration for login/public pages (minimal CSP)
 */
export const PUBLIC_CSP_CONFIG: SecurityHeadersConfig = {
  csp: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", "'unsafe-inline'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", "data:", "blob:"],
    fontSrc: ["'self'", "data:"],
    connectSrc: ["'self'"],
    frameSrc: ["'none'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    upgradeInsecureRequests: true,
    blockAllMixedContent: true,
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true,
  },
  frameOptions: "DENY",
  contentTypeOptions: true,
  referrerPolicy: "strict-origin-when-cross-origin",
  permissionsPolicy: {
    accelerometer: [],
    camera: [],
    geolocation: ["self"],
    gyroscope: [],
    magnetometer: [],
    microphone: [],
    payment: [],
    usb: [],
  },
  crossOriginEmbedderPolicy: "require-corp",
  crossOriginOpenerPolicy: "same-origin",
  crossOriginResourcePolicy: "same-origin",
  xssProtection: true,
};

/**
 * Helper to apply headers conditionally based on route
 */
export function applyRouteSpecificHeaders(
  response: NextResponse,
  request: NextRequest,
): NextResponse {
  const pathname = request.nextUrl.pathname;

  // Match document and image-serving API endpoints before the generic /api/ catch-all
  // so inline media preview headers (DOCUMENT_CSP_CONFIG) are actually applied.
  if (
    (pathname.startsWith("/api/employees/") && pathname.includes("/photo")) ||
    (pathname.startsWith("/api/registrations/") && pathname.includes("/photo")) ||
    (pathname.startsWith("/api/public/profile/") && pathname.includes("/photo")) ||
    (pathname.startsWith("/api/attendance/scans/") && pathname.includes("/photo")) ||
    (pathname.startsWith("/api/documents/") && pathname.includes("/file")) ||
    pathname.startsWith("/api/loan-documents/")
  ) {
    return applySecurityHeaders(response, DOCUMENT_CSP_CONFIG);
  }

  if (pathname.startsWith("/api/")) {
    return applySecurityHeaders(response, API_CSP_CONFIG);
  }

  if (pathname.startsWith("/login") || pathname.startsWith("/register") || pathname === "/") {
    return applySecurityHeaders(response, PUBLIC_CSP_CONFIG);
  }

  // Default for dashboard and other pages
  return applySecurityHeaders(response, DEFAULT_CONFIG);
}