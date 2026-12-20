"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@bsc/backend/lib/utils";
import { formatDisplayDate, isValidIsoDate, timeIst, todayIst } from "@bsc/backend/lib/date";
import {
  RANGE_PRESETS,
  RANGE_PRESET_LABEL,
  SCAN_RESULT_LABEL,
  SCAN_RESULT_TONE,
  WORKING_STATUS_SHORT,
  WORKING_STATUS_TONE,
  type AttendanceSettings,
  type RangePreset,
  type ScanResult,
  type WorkingStatus,
} from "@bsc/backend/lib/attendance/constants";
import { Badge } from "@/components/ui/badge";
import { apiGet, selectClass } from "@/components/loan-management/shared";

export {
  apiGet,
  apiSend,
  buildQuery,
  download,
  EmployeeAvatar,
  ErrorBanner,
  Notice,
  Pagination,
  selectClass,
  Skeleton,
  TableSkeleton,
} from "@/components/loan-management/shared";

// ---------------------------------------------------------------------------
// Types shared with /api/attendance
// ---------------------------------------------------------------------------

export type Store = { id: number; code: string; name: string; isActive: boolean };

export type AttendanceMeta = {
  stores: Store[];
  statuses: { code: string; name: string }[];
  settings: AttendanceSettings;
  defaultStoreId: number | null;
  allStores: boolean;
  permissions: { view: boolean; scan: boolean; status: boolean; export: boolean; settings: boolean; manualEntry: boolean };
};

export type Counts = {
  totalRegistered: number;
  active: number;
  checkedIn: number;
  totalCheckIns: number;
  checkedOut: number;
  currentlyWorking: number;
  notCheckedIn: number;
  onLeave: number;
  inactive: number;
  disabled: number;
  unassigned: number;
  invalidScans: number;
};

export type TrackingRow = {
  id: number;
  employeeCode: string;
  fullName: string;
  statusCode: string;
  statusName: string | null;
  locationId: number | null;
  storeCode: string | null;
  storeName: string | null;
  department: string | null;
  section: string | null;
  designation: string | null;
  hasPhoto: boolean;
  workingStatus: WorkingStatus;
  today: { status: string; checkInAt: string | null; checkOutAt: string | null } | null;
  lastScan: { scannedAt: string | null; result: string; storeCode: string | null } | null;
  lastAttendance: { date: string; status: string; checkInAt: string | null; checkOutAt: string | null } | null;
  qrActive: boolean;
};

export type ScanRow = {
  id: number;
  scannedAt: string | null;
  scanDate: string;
  method: string;
  employeeId: number | null;
  employeeCode: string | null;
  employeeName: string | null;
  action: string;
  result: string;
  message: string | null;
  employeeStatusCode: string | null;
  scannedBy: string | null;
  device: string | null;
  scanStoreCode: string | null;
  scanStoreName: string | null;
  assignedStoreCode: string | null;
  gps: { latitude: number; longitude: number; accuracyM: number | null } | null;
};

export type RangeState = { preset: RangePreset; from: string; to: string };

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export const time = (v: string | null | undefined) => (v ? timeIst(new Date(v)) : "—");
export const day = (v: string | null | undefined) => (v ? formatDisplayDate(v) : "—");
export const dateTimeSec = (v: string | null | undefined) => (v ? `${formatDisplayDate(new Date(v))} ${timeIst(new Date(v))}` : "—");
export function minutesLabel(m: number | null | undefined) {
  if (m == null) return "—";
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

export function rangeQuery(r: RangeState): Record<string, string> {
  return r.preset === "custom" ? { preset: "custom", from: r.from, to: r.to } : { preset: r.preset };
}

export function rangeValid(r: RangeState) {
  return r.preset !== "custom" || (isValidIsoDate(r.from) && isValidIsoDate(r.to) && r.from <= r.to);
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------

export function WorkingBadge({ status, className }: { status: WorkingStatus | null | undefined; className?: string }) {
  if (!status) return null;
  return (
    <Badge tone={WORKING_STATUS_TONE[status]} className={className}>
      {WORKING_STATUS_SHORT[status]}
    </Badge>
  );
}

export function ResultBadge({ result }: { result: string }) {
  const r = result as ScanResult;
  return <Badge tone={SCAN_RESULT_TONE[r] ?? "slate"}>{SCAN_RESULT_LABEL[r] ?? result}</Badge>;
}

// ---------------------------------------------------------------------------
// Range filter
// ---------------------------------------------------------------------------

export function RangeFilter({ value, onChange }: { value: RangeState; onChange: (r: RangeState) => void }) {
  const today = todayIst();
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date range">
      {RANGE_PRESETS.map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={value.preset === p}
          onClick={() => onChange({ preset: p, from: value.from || today, to: value.to || today })}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors",
            value.preset === p ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
          )}
        >
          {RANGE_PRESET_LABEL[p]}
        </button>
      ))}
      {value.preset === "custom" ? (
        <span className="flex items-center gap-1.5">
          <input
            type="date"
            aria-label="From date"
            className={cn(selectClass, "h-8 w-auto py-0 text-xs")}
            value={value.from}
            max={today}
            onChange={(e) => onChange({ ...value, from: e.target.value })}
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            aria-label="To date"
            className={cn(selectClass, "h-8 w-auto py-0 text-xs")}
            value={value.to}
            max={today}
            onChange={(e) => onChange({ ...value, to: e.target.value })}
          />
        </span>
      ) : null}
    </div>
  );
}

export function StoreSelect({
  stores,
  value,
  onChange,
  allLabel = "All stores",
  allowAll = true,
  className,
}: {
  stores: Store[];
  value: number | null;
  onChange: (id: number | null) => void;
  allLabel?: string;
  allowAll?: boolean;
  className?: string;
}) {
  return (
    <select
      aria-label="Store"
      className={cn(selectClass, "h-9 w-auto min-w-[10rem]", className)}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      {allowAll ? <option value="">{allLabel}</option> : null}
      {stores.map((s) => (
        <option key={s.id} value={s.id} disabled={!s.isActive}>
          {s.code} – {s.name}
          {s.isActive ? "" : " (disabled)"}
        </option>
      ))}
    </select>
  );
}

// ---------------------------------------------------------------------------
// Live data: re-fetches when attendance events arrive over the realtime stream
// ---------------------------------------------------------------------------

const LIVE_TYPES = new Set(["ATTENDANCE_SCAN", "ATTENDANCE_STATUS", "ATTENDANCE_ALERT", "EMPLOYEE_UPDATED", "EMPLOYEE_CREATED"]);

export function useLiveData<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(
    async (quiet = false) => {
      if (!url) return;
      controller.current?.abort();
      const ac = new AbortController();
      controller.current = ac;
      if (!quiet) setLoading(true);
      try {
        const next = await apiGet<T>(url, ac.signal);
        setData(next);
        setError(null);
      } catch (e) {
        if ((e as { name?: string }).name === "AbortError") return;
        setError(e instanceof Error ? e.message : "Could not load data");
      } finally {
        if (controller.current === ac) setLoading(false);
      }
    },
    [url],
  );

  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  useEffect(() => {
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void load(true), 500);
    };
    const onEvent = (e: Event) => {
      const type = (e as CustomEvent<{ type?: string }>).detail?.type;
      if (type && LIVE_TYPES.has(type)) schedule();
    };
    window.addEventListener("bsc:realtime", onEvent);
    window.addEventListener("bsc:realtime-reconnected", schedule);
    // Safety net when the live stream is blocked by a proxy: refresh every minute.
    const interval = setInterval(() => {
      if (!document.hidden) void load(true);
    }, 60_000);
    return () => {
      window.removeEventListener("bsc:realtime", onEvent);
      window.removeEventListener("bsc:realtime-reconnected", schedule);
      clearInterval(interval);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);

  return { data, error, loading, reload: () => load(true) };
}

export function CountCard({
  label,
  value,
  hint,
  tone = "slate",
  onClick,
  active,
}: {
  label: string;
  value: number | string;
  hint?: string;
  tone?: "slate" | "green" | "blue" | "amber" | "red";
  onClick?: () => void;
  active?: boolean;
}) {
  const ring = { slate: "bg-slate-400", green: "bg-emerald-500", blue: "bg-brand-500", amber: "bg-amber-500", red: "bg-red-500" }[tone];
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "card relative overflow-hidden px-4 py-3 text-left",
        onClick && "transition-shadow hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600",
        active && "ring-2 ring-brand-600",
      )}
    >
      <span className={cn("absolute inset-y-0 left-0 w-1", ring)} aria-hidden />
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint ? <p className="mt-0.5 text-[11px] text-slate-400">{hint}</p> : null}
    </Comp>
  );
}
