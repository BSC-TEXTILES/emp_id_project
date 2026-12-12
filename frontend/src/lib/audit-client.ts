"use client";

/**
 * Browser helpers for the audit trail.
 *
 * The server is the source of truth for every audit event; the browser only
 * (1) sends a transaction ID so related events group together, and
 * (2) for sensitive actions, asks the user (with an explanation) whether to
 *     share their location once, and reports the outcome, including a refusal.
 * Nothing is collected in the background and nothing is retried silently.
 */

const DECLINE_KEY = "bsc.audit.location.declined";

export function newTransactionId(prefix = "TX"): string {
  const rand = crypto.getRandomValues(new Uint8Array(5));
  const hex = Array.from(rand, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${hex}`;
}

type LocationOutcome =
  | { status: "GRANTED"; latitude: number; longitude: number; accuracy: number; capturedAt: string }
  | { status: "PERMISSION_DENIED" | "UNAVAILABLE" | "TIMEOUT" | "UNSUPPORTED" };

/** Shows a plain-DOM explanation dialog (works outside any React tree). */
function explain(purpose: string): Promise<"allow" | "skip" | "never"> {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", "bsc-loc-title");
    wrap.className = "fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 p-4";
    wrap.innerHTML = `
      <div class="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
        <h2 id="bsc-loc-title" class="text-base font-semibold text-slate-900">Share your location for this action?</h2>
        <p class="mt-2 text-sm text-slate-600"></p>
        <ul class="mt-3 list-disc space-y-1 pl-5 text-xs text-slate-500">
          <li>Used once, for this action only. Your location is never tracked in the background.</li>
          <li>Only authorised administrators can see the precise position.</li>
          <li>If you choose not to share, the action still goes ahead and the audit log records that location was not shared.</li>
        </ul>
        <div class="mt-5 flex flex-wrap justify-end gap-2">
          <button data-c="never" class="h-9 rounded-lg px-3 text-xs font-medium text-slate-500 hover:bg-slate-100">Don't ask on this device</button>
          <button data-c="skip" class="h-9 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">Not now</button>
          <button data-c="allow" class="h-9 rounded-lg bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800">Share location</button>
        </div>
      </div>`;
    wrap.querySelector("p")!.textContent = `BSC Textiles records where sensitive actions are performed. This action: ${purpose}.`;
    const done = (choice: "allow" | "skip" | "never") => {
      wrap.remove();
      document.removeEventListener("keydown", onKey);
      resolve(choice);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") done("skip");
    };
    wrap.addEventListener("click", (e) => {
      const c = (e.target as HTMLElement).closest("button")?.getAttribute("data-c");
      if (c === "allow" || c === "skip" || c === "never") done(c);
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(wrap);
    (wrap.querySelector('[data-c="allow"]') as HTMLButtonElement).focus();
  });
}

function geolocate(): Promise<LocationOutcome> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve({ status: "UNSUPPORTED" });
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
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

/**
 * Asks (with an explanation) for the user's location for one sensitive action
 * and reports the outcome to the server under `transactionId`.
 */
export async function captureLocation(transactionId: string, purpose: string): Promise<void> {
  let outcome: LocationOutcome;
  if (localStorage.getItem(DECLINE_KEY) === "1") {
    outcome = { status: "PERMISSION_DENIED" };
  } else {
    const choice = await explain(purpose);
    if (choice === "never") localStorage.setItem(DECLINE_KEY, "1");
    outcome = choice === "allow" ? await geolocate() : { status: "PERMISSION_DENIED" };
  }
  await fetch("/api/audit/location", {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
    body: JSON.stringify({ transactionId, purpose, ...outcome }),
  }).catch(() => undefined);
}

/** Lets the user undo "Don't ask on this device". */
export function resetLocationChoice() {
  localStorage.removeItem(DECLINE_KEY);
}

/**
 * fetch() for an audited action: tags the request with a transaction ID and,
 * for sensitive actions, first asks for location consent.
 */
export async function auditedFetch(
  url: string,
  init: RequestInit = {},
  opts: { purpose?: string; sensitive?: boolean; transactionId?: string } = {},
): Promise<Response> {
  const tx = opts.transactionId ?? newTransactionId();
  if (opts.sensitive && opts.purpose) await captureLocation(tx, opts.purpose);
  const headers = new Headers(init.headers);
  headers.set("x-transaction-id", tx);
  if (!headers.has("x-requested-with")) headers.set("x-requested-with", "bsc-hrms");
  return fetch(url, { ...init, headers });
}

/** Navigates to a download URL after the location prompt, keeping the same transaction ID. */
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
