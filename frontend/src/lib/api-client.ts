/**
 * Same-origin JSON client for the HRMS API: sends the CSRF header every
 * handler() expects and turns error bodies into readable messages.
 */
export class ApiRequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public body?: unknown,
  ) {
    super(message);
  }
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export async function api<T>(url: string, opts: { method?: Method; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const isForm = typeof FormData !== "undefined" && opts.body instanceof FormData;
  const headers: Record<string, string> = { "x-requested-with": "bsc-hrms" };
  if (opts.body !== undefined && !isForm) headers["content-type"] = "application/json";
  const res = await fetch(url, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
    cache: "no-store",
    signal: opts.signal,
  });
  const body = (await res.json().catch(() => null)) as { error?: string; fieldErrors?: Record<string, string> } | null;
  if (!res.ok) {
    const field = body?.fieldErrors ? Object.values(body.fieldErrors)[0] : null;
    throw new ApiRequestError([body?.error ?? `Request failed (${res.status})`, field].filter(Boolean).join(": "), res.status, body);
  }
  return body as T;
}

export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "" && v !== false) sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** Saves a blob response as a file. */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function fileNameFrom(res: Response, fallback: string) {
  const m = (res.headers.get("content-disposition") ?? "").match(/filename="?([^";]+)"?/);
  return m?.[1] ?? fallback;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDateTime(value: string | Date | null | undefined) {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function formatDuration(seconds: number) {
  if (!seconds) return "0s";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h ? `${h}h` : "", m ? `${m}m` : "", !h && s ? `${s}s` : ""].filter(Boolean).join(" ");
}
