"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock, Info, MinusCircle, XCircle } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { initials } from "@/lib/format";

// ---------------------------------------------------------------------------
// Types shared with the /api/loan-recovery endpoints
// ---------------------------------------------------------------------------

export type EmployeeInfo = {
  id: number;
  employeeCode: string;
  fullName: string;
  mobile: string;
  locationId: number | null;
  locationCode: string | null;
  locationName: string | null;
  departmentId: number | null;
  departmentName: string | null;
  designationName: string | null;
  statusCode: string;
  hasPhoto: boolean;
};

export type DueState = "OVERDUE" | "PARTIAL" | "DUE_TODAY" | "DUE_SOON" | "UPCOMING" | "NOT_STARTED" | "CLOSED";
export type Colour = "green" | "blue" | "orange" | "red" | "grey" | "amber";

export type Meta = {
  locations: { id: number; code: string; name: string }[];
  departments: { id: number; name: string }[];
  permissions: { import: boolean; record: boolean; reverse: boolean; export: boolean; settings: boolean; notifications: boolean };
};

// ---------------------------------------------------------------------------
// Fetch helpers (same-origin, CSRF header, JSON errors surfaced as messages)
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?: unknown,
  ) {
    super(message);
  }
}

async function parse<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as
    | { error?: string; message?: string; details?: unknown; fieldErrors?: Record<string, string[] | string> }
    | null;
  if (!res.ok) {
    const fieldError = body?.fieldErrors ? Object.values(body.fieldErrors).flat()[0] : null;
    const message = [body?.error ?? body?.message ?? `Request failed (${res.status})`, fieldError].filter(Boolean).join(": ");
    throw new ApiError(message, res.status, body?.details);
  }
  return body as T;
}

export async function apiGet<T>(url: string, signal?: AbortSignal): Promise<T> {
  return parse<T>(await fetch(url, { headers: { "x-requested-with": "bsc-hrms" }, cache: "no-store", signal }));
}

export async function apiSend<T>(url: string, method: "POST" | "PUT", body: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  return parse<T>(
    await fetch(url, {
      method,
      headers: isForm ? { "x-requested-with": "bsc-hrms" } : { "x-requested-with": "bsc-hrms", "content-type": "application/json" },
      body: isForm ? body : JSON.stringify(body),
    }),
  );
}

export function buildQuery(params: Record<string, string | number | null | undefined | false>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "" && v !== false) sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/**
 * Loads a URL and reloads it when the URL changes or a loan event arrives over
 * the realtime channel. Keeps the previous data while refreshing.
 */
export function useLoanData<T>(url: string | null, events: string[] = ["LOAN_UPDATED", "METRICS_UPDATED"]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(url));
  const [tick, setTick] = useState(0);
  const eventsKey = events.join(",");

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setLoading(true);
    apiGet<T>(url, controller.signal)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setError((e as Error).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [url, tick]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const wanted = new Set(eventsKey.split(","));
    function onEvent(e: Event) {
      const type = (e as CustomEvent<{ type?: string }>).detail?.type;
      if (!type || !wanted.has(type)) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setTick((t) => t + 1), 400);
    }
    window.addEventListener("bsc:realtime", onEvent);
    return () => {
      window.removeEventListener("bsc:realtime", onEvent);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [eventsKey]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}

export function useMeta() {
  return useLoanData<Meta>("/api/loan-recovery/meta", []);
}

// ---------------------------------------------------------------------------
// Formatting (all amounts arrive in paise)
// ---------------------------------------------------------------------------

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const inrCompact = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 });

export function money(paise: number | null | undefined): string {
  if (paise === null || paise === undefined || Number.isNaN(paise)) return "—";
  return inr.format(paise / 100);
}

export function moneyCompact(paise: number): string {
  return Math.abs(paise) < 100_000_00 ? money(paise) : inrCompact.format(paise / 100);
}

export function shortDate(value: string | null | undefined): string {
  if (!value) return "—";
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function dateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value.endsWith("Z") ? value : `${value}Z`);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(d);
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function monthName(year: number, month: number): string {
  return `${MONTHS[month - 1]} ${year}`;
}

// ---------------------------------------------------------------------------
// Status presentation: colour + icon + words, never colour alone
// ---------------------------------------------------------------------------

const TONE: Record<Colour, string> = {
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  blue: "bg-brand-50 text-brand-800 ring-brand-200",
  orange: "bg-orange-50 text-orange-800 ring-orange-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  grey: "bg-slate-100 text-slate-600 ring-slate-200",
};

export const STATE_LABEL: Record<string, string> = {
  OVERDUE: "Overdue",
  PARTIAL: "Partially paid",
  DUE_TODAY: "Due today",
  DUE_SOON: "Due soon",
  UPCOMING: "Upcoming",
  NOT_STARTED: "Not started",
  CLOSED: "Closed",
  ACTIVE: "Active",
  PAID: "Paid",
  ADVANCE: "Advance paid",
  MISSED: "Missed",
  NO_DUE: "Nothing due",
  DUE: "Due",
  FULLY_RECOVERED: "Fully recovered",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const STATE_COLOUR: Record<string, Colour> = {
  OVERDUE: "red",
  MISSED: "red",
  PARTIAL: "amber",
  DUE_TODAY: "orange",
  DUE_SOON: "orange",
  DUE: "orange",
  UPCOMING: "blue",
  NOT_STARTED: "blue",
  ACTIVE: "blue",
  CLOSED: "grey",
  COMPLETED: "grey",
  CANCELLED: "grey",
  NO_DUE: "grey",
  PAID: "green",
  ADVANCE: "green",
  FULLY_RECOVERED: "green",
};

function stateIcon(colour: Colour) {
  switch (colour) {
    case "green":
      return CheckCircle2;
    case "red":
      return XCircle;
    case "orange":
    case "amber":
      return AlertTriangle;
    case "grey":
      return MinusCircle;
    default:
      return Clock;
  }
}

export function StateBadge({ state, colour, label, className }: { state: string; colour?: Colour; label?: string; className?: string }) {
  const c = colour ?? STATE_COLOUR[state] ?? "grey";
  const Icon = stateIcon(c);
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", TONE[c], className)}>
      <Icon className="h-3 w-3" aria-hidden />
      {label ?? STATE_LABEL[state] ?? state.replace(/_/g, " ").toLowerCase()}
    </span>
  );
}

export const RAIL: Record<Colour, string> = {
  green: "border-l-emerald-500",
  blue: "border-l-brand-500",
  orange: "border-l-orange-500",
  amber: "border-l-amber-500",
  red: "border-l-red-600",
  grey: "border-l-slate-300",
};

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

export function EmployeeAvatar({ employee, size = "md" }: { employee: Pick<EmployeeInfo, "id" | "fullName" | "hasPhoto">; size?: "sm" | "md" | "lg" }) {
  const dims = size === "lg" ? "h-20 w-16" : size === "sm" ? "h-9 w-8" : "h-12 w-10";
  if (!employee.hasPhoto) {
    return (
      <div className={cn(dims, "flex shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-500 ring-1 ring-slate-200")}>
        {initials(employee.fullName)}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/employees/${employee.id}/photo`}
      alt=""
      loading="lazy"
      decoding="async"
      className={cn(dims, "shrink-0 rounded-lg object-cover ring-1 ring-slate-200")}
    />
  );
}

export function EmployeeCell({ employee, href }: { employee: EmployeeInfo; href?: string }) {
  const body = (
    <div className="flex min-w-0 items-center gap-3">
      <EmployeeAvatar employee={employee} size="sm" />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-slate-900">{employee.fullName}</p>
        <p className="truncate text-xs text-slate-500">
          {employee.employeeCode}
          {employee.locationCode ? ` · ${employee.locationCode}` : ""}
          {employee.mobile ? ` · ${employee.mobile}` : ""}
        </p>
      </div>
    </div>
  );
  return href ? (
    <Link href={href} prefetch={false} className="block rounded-md hover:bg-slate-50">
      {body}
    </Link>
  ) : (
    body
  );
}

export function profileHref(employeeId: number) {
  return `/dashboard/loan-management/employees/${employeeId}`;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-slate-200/70", className)} />;
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-4">
          <Skeleton className="h-9 w-8" />
          {Array.from({ length: cols - 1 }, (_, c) => (
            <Skeleton key={c} className={cn("h-4", c === 0 ? "w-40" : "flex-1")} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <XCircle className="h-4 w-4 shrink-0" />
      <span className="flex-1">{message}</span>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="font-medium underline underline-offset-2">
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function Notice({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "warning" }) {
  return (
    <div
      className={cn(
        "flex gap-2 rounded-lg border px-3 py-2 text-sm",
        tone === "warning" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-brand-200 bg-brand-50 text-brand-900",
      )}
    >
      {tone === "warning" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <Info className="mt-0.5 h-4 w-4 shrink-0" />}
      <div>{children}</div>
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-40"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="px-2 tabular-nums">
          {page} / {pages}
        </span>
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-40"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

const control =
  "h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

export function FilterBar({
  meta,
  q,
  locationId,
  departmentId,
  onChange,
  children,
}: {
  meta: Meta | null;
  q?: string;
  locationId: string;
  departmentId: string;
  onChange: (patch: { q?: string; locationId?: string; departmentId?: string }) => void;
  children?: React.ReactNode;
}) {
  const [text, setText] = useState(q ?? "");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => onChange({ q: text.trim() }), 350);
    return () => clearTimeout(t);
    // onChange is recreated by parents; only the text should re-trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {q !== undefined ? (
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search employee ID, name or mobile"
          aria-label="Search employees"
          className={cn(control, "w-full sm:w-72")}
        />
      ) : null}
      <select aria-label="Location" className={control} value={locationId} onChange={(e) => onChange({ locationId: e.target.value })}>
        <option value="">All locations</option>
        {meta?.locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.code} · {l.name}
          </option>
        ))}
      </select>
      <select aria-label="Department" className={cn(control, "max-w-[14rem]")} value={departmentId} onChange={(e) => onChange({ departmentId: e.target.value })}>
        <option value="">All departments</option>
        {meta?.departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      {children}
    </div>
  );
}

export function MonthPicker({ year, month, onChange, maxToday = true }: { year: number; month: number; onChange: (y: number, m: number) => void; maxToday?: boolean }) {
  const now = new Date();
  const max = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return (
    <input
      type="month"
      aria-label="Month"
      className={control}
      value={`${year}-${String(month).padStart(2, "0")}`}
      max={maxToday ? max : undefined}
      onChange={(e) => {
        const [y, m] = e.target.value.split("-").map(Number);
        if (y && m) onChange(y, m);
      }}
    />
  );
}

export const selectClass = control;

export function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "red" | "green" | "orange" }) {
  return (
    <div className="card px-4 py-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p
        className={cn(
          "mt-1 text-xl font-semibold text-slate-900",
          tone === "red" && "text-red-700",
          tone === "green" && "text-emerald-700",
          tone === "orange" && "text-orange-700",
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Starts a browser download for an authenticated GET endpoint. */
export async function download(url: string): Promise<void> {
  const res = await fetch(url, { headers: { "x-requested-with": "bsc-hrms" }, cache: "no-store" });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get("content-disposition") ?? "";
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? "download";
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
