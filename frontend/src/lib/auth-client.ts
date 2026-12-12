"use client";

// Mutex lock to prevent multiple simultaneous refresh requests
let refreshPromise: Promise<boolean> | null = null;
let lastActivityTime = Date.now();
const INACTIVITY_LIMIT_MS = 28 * 60 * 1000; // 28 minutes (under 30 min server timeout)
const REFRESH_INTERVAL_MS = 14 * 60 * 1000; // 14 minutes (under 15 min JWT expiry)

/**
 * Updates last seen activity timestamp when user interacts with the application.
 */
function recordActivity() {
  lastActivityTime = Date.now();
}

const PUBLIC_PATH_PREFIXES = ["/login", "/register", "/apply", "/employee/verify", "/employee/profile"];

function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  return PUBLIC_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Performs a singleton, thread-safe token refresh request.
 */
export async function refreshAuthToken(): Promise<boolean> {
  if (typeof window !== "undefined" && isPublicPath(window.location.pathname)) {
    return false;
  }

  // If a refresh is already in progress, wait for it instead of sending another request
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const res = await fetch("/api/auth/refresh", {
        method: "POST",
        headers: {
          "x-requested-with": "bsc-hrms",
        },
      });

      if (!res.ok) {
        return false;
      }

      const data = await res.json().catch(() => ({}));
      return Boolean(data.ok);
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

/**
 * Initializes the client-side 15-minute automatic JWT refresh and 401 retry interceptor.
 */
export function initAuthRefreshInterceptor() {
  if (typeof window === "undefined") return;

  // Track user activity across events
  const events = ["mousedown", "keydown", "scroll", "touchstart"];
  events.forEach((evt) => window.addEventListener(evt, recordActivity, { passive: true }));

  // 1. Automatic background timer (Every 14 minutes)
  const timer = setInterval(async () => {
    if (isPublicPath(window.location.pathname)) {
      return;
    }
    const idleTime = Date.now() - lastActivityTime;
    if (idleTime > INACTIVITY_LIMIT_MS) {
      // User inactive for over 28 minutes, do not refresh and let session expire naturally
      return;
    }

    // User is active, refresh the 15-minute token smoothly in the background
    const ok = await refreshAuthToken();
    // Session hit its 1-hour limit or was revoked: send the user to log in again.
    if (!ok && !isPublicPath(window.location.pathname)) {
      window.location.href = `/login?reason=session_expired`;
    }
  }, REFRESH_INTERVAL_MS);

  // 2. Wrap window.fetch to automatically catch 401s and retry after refresh
  const originalFetch = window.fetch;
  window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    // Do not intercept auth endpoints, public APIs, or error-reporting endpoints
    if (
      urlStr.includes("/api/auth/refresh") ||
      urlStr.includes("/api/auth/login") ||
      urlStr.includes("/api/public/") ||
      urlStr.includes("/api/error-tracking/report") ||
      isPublicPath(window.location.pathname)
    ) {
      return originalFetch(input, init);
    }

    const response = await originalFetch(input, init);

    // If API rejected with 401 Unauthorized (e.g. token expired)
    if (response.status === 401) {
      const refreshed = await refreshAuthToken();
      if (refreshed) {
        // Retry the original request with refreshed cookies/credentials
        return originalFetch(input, init);
      } else if (!isPublicPath(window.location.pathname)) {
        // If refresh failed (session revoked or inactive), redirect to login
        window.location.href = `/login?reason=session_expired`;
      }
    }

    return response;
  };

  return () => {
    clearInterval(timer);
    events.forEach((evt) => window.removeEventListener(evt, recordActivity));
    window.fetch = originalFetch;
  };
}
