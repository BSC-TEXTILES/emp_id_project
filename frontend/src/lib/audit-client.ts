"use client";

/**
 * Browser helpers for the audit trail.
 *
 * The server is the source of truth for every audit event; the browser only
 * (1) sends a transaction ID so related events group together, and
 * (2) captures browser location once at login time (if permitted) without
 *     interrupting in-app actions like approvals or exports.
 */

const LOGIN_LOCATION_KEY = "bsc.audit.location.session";

export function newTransactionId(prefix = "TX"): string {
  const rand = crypto.getRandomValues(new Uint8Array(5));
  const hex = Array.from(rand, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${hex}`;
}

type LocationOutcome =
  | { status: "GRANTED"; latitude: number; longitude: number; accuracy: number; capturedAt: string }
  | { status: "PERMISSION_DENIED" | "UNAVAILABLE" | "TIMEOUT" | "UNSUPPORTED" };

async function geolocate(): Promise<LocationOutcome> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return { status: "UNSUPPORTED" };
  // Respect document Permissions-Policy before invoking navigator.geolocation so browsers
  // do not log a "[Violation] Permissions policy violation" warning when a reverse proxy disables it.
  if (typeof document !== "undefined") {
    const docPolicy = document as unknown as {
      permissionsPolicy?: { allowsFeature?: (f: string) => boolean };
      featurePolicy?: { allowsFeature?: (f: string) => boolean };
    };
    const allowed =
      docPolicy.permissionsPolicy?.allowsFeature?.("geolocation") ??
      docPolicy.featurePolicy?.allowsFeature?.("geolocation") ??
      true;
    if (!allowed) return { status: "PERMISSION_DENIED" };
  }
  if (navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: "geolocation" });
      if (perm.state === "denied") return { status: "PERMISSION_DENIED" };
    } catch {
      // ignore unsupported permissions query
    }
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          status: "GRANTED",
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          capturedAt: new Date(pos.timestamp).toISOString(),
        }),
      (err) =>
        resolve({
          status: err.code === err.PERMISSION_DENIED ? "PERMISSION_DENIED" : err.code === err.TIMEOUT ? "TIMEOUT" : "UNAVAILABLE",
        }),
      { enableHighAccuracy: false, timeout: 4_000, maximumAge: 300_000 },
    );
  });
}

function readSessionLocation(): LocationOutcome | null {
  try {
    const raw = sessionStorage.getItem(LOGIN_LOCATION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LocationOutcome;
  } catch {
    return null;
  }
}

/**
 * Requests browser location once at login time and records it for the login
 * session. Subsequent sensitive actions reuse this outcome silently.
 */
export async function captureLoginLocation(transactionId = newTransactionId("LOGIN")): Promise<void> {
  const outcome = await geolocate();
  try {
    sessionStorage.setItem(LOGIN_LOCATION_KEY, JSON.stringify(outcome));
  } catch {
    // ignore storage errors
  }
  await fetch("/api/audit/location", {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
    body: JSON.stringify({ transactionId, purpose: "User login", ...outcome }),
  }).catch(() => undefined);
}

/**
 * Reports the login-captured location outcome for an in-app sensitive action
 * without showing any modal or prompting the user again.
 */
export async function captureLocation(transactionId: string, purpose: string): Promise<void> {
  const outcome = readSessionLocation();
  if (!outcome) return;
  await fetch("/api/audit/location", {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
    body: JSON.stringify({ transactionId, purpose, ...outcome }),
  }).catch(() => undefined);
}

/** Clears cached session location state. */
export function resetLocationChoice() {
  try {
    sessionStorage.removeItem(LOGIN_LOCATION_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * fetch() for an audited action: tags the request with a transaction ID and,
 * for sensitive actions, attaches the login-captured location outcome silently.
 */
export async function auditedFetch(
  url: string,
  init: RequestInit = {},
  opts: { purpose?: string; sensitive?: boolean; transactionId?: string } = {},
): Promise<Response> {
  const tx = opts.transactionId ?? newTransactionId();
  if (opts.sensitive && opts.purpose) void captureLocation(tx, opts.purpose);
  const headers = new Headers(init.headers);
  headers.set("x-transaction-id", tx);
  if (!headers.has("x-requested-with")) headers.set("x-requested-with", "bsc-hrms");
  return fetch(url, { ...init, headers });
}

/** Navigates to a download URL with a transaction ID (no blocking location popup). */
export async function auditedDownload(url: string, purpose: string) {
  const tx = newTransactionId("EXP");
  await captureLocation(tx, purpose);
  const sep = url.includes("?") ? "&" : "?";
  window.location.href = `${url}${sep}atx=${encodeURIComponent(tx)}`;
}

/** Reports a UI moment the server cannot observe (whitelisted on the server). */
export function reportClientEvent(
  eventType: "REGISTRATION_FORM_OPENED" | "ID_CARD_PREVIEWED" | "FILTER_APPLIED",
  opts: { transactionId?: string; employeeId?: number; details?: string } = {},
) {
  const headers: Record<string, string> = { "content-type": "application/json", "x-requested-with": "bsc-hrms" };
  if (opts.transactionId) headers["x-transaction-id"] = opts.transactionId;
  return fetch("/api/audit/client-event", {
    method: "POST",
    headers,
    body: JSON.stringify({ eventType, employeeId: opts.employeeId, details: opts.details }),
  }).catch(() => undefined);
}

/** IST display with seconds, matching the server reports. */
export function formatIst(value: string | Date | null | undefined, withMillis = false): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const ms = withMillis ? `.${String(d.getUTCMilliseconds()).padStart(3, "0")}` : "";
  return `${get("day")}-${get("month")}-${get("year")} ${get("hour")}:${get("minute")}:${get("second")}${ms}`;
}
