"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Filter, RotateCcw } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import {
  DATE_PRESETS,
  DATE_PRESET_LABEL,
  MONTH_NAMES,
  RECORD_STATUSES,
  RECORD_STATUS_LABEL,
  type CustomField,
  type LunchSettings,
  type RecordStatus,
} from "@bsc/backend/lib/lunch/constants";
import { apiGet, buildQuery, selectClass } from "@/components/loan-management/shared";

export {
  apiGet,
  apiSend,
  ApiError,
  buildQuery,
  dateTime,
  download,
  EmployeeAvatar,
  ErrorBanner,
  money,
  moneyCompact,
  Notice,
  PageHeader,
  Pagination,
  selectClass,
  shortDate,
  Skeleton,
  StateBadge,
  TableSkeleton,
} from "@/components/loan-management/shared";

// ---------------------------------------------------------------------------
// Types shared with /api/lunch
// ---------------------------------------------------------------------------

export type LunchMeta = {
  locations: { id: number; code: string; name: string }[];
  departments: { id: number; name: string }[];
  years: number[];
  settings: LunchSettings;
  permissions: { view: boolean; create: boolean; edit: boolean; import: boolean; export: boolean; delete: boolean; settings: boolean };
};

export type LunchRecord = {
  id: number;
  employeeId: number;
  employeeCode: string;
  fullName: string;
  employeeStatus: string;
  hasPhoto: boolean;
  departmentId: number | null;
  departmentName: string | null;
  designationName: string | null;
  locationId: number | null;
  locationCode: string | null;
  locationName: string | null;
  periodYear: number;
  periodMonth: number;
  periodLabel: string;
  recordDate: string;
  lunchAmount: number;
  eligibleDays: number | null;
  amountPaid: number | null;
  remainingAmount: number | null;
  remarks: string | null;
  status: RecordStatus;
  extraData: Record<string, string | number> | null;
  source: "MANUAL" | "IMPORT";
  importId: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdByName: string | null;
  updatedByName: string | null;
};

export type Totals = { records: number; employees: number; lunchAmount: number; amountPaid: number; remainingAmount: number; eligibleDays: number };

export const STATUS_COLOUR: Record<RecordStatus, "green" | "amber" | "orange" | "grey"> = {
  PAID: "green",
  PARTIAL: "amber",
  PENDING: "orange",
  ON_HOLD: "grey",
};

export { RECORD_STATUS_LABEL, MONTH_NAMES, type CustomField };

// ---------------------------------------------------------------------------
// Data loading: reloads on URL change and on LUNCH_UPDATED realtime events
// ---------------------------------------------------------------------------

export function useLunchData<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(url));
  const [tick, setTick] = useState(0);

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
    function onEvent(e: Event) {
      if ((e as CustomEvent<{ type?: string }>).detail?.type !== "LUNCH_UPDATED") return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setTick((t) => t + 1), 400);
    }
    window.addEventListener("bsc:realtime", onEvent);
    return () => {
      window.removeEventListener("bsc:realtime", onEvent);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload, setData };
}

export function useLunchMeta() {
  return useLunchData<LunchMeta>("/api/lunch/meta");
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

export { EMPTY_FILTERS, filtersFromSearchParams, type LunchFilterState } from "./filters";
import { EMPTY_FILTERS, type LunchFilterState } from "./filters";

/** Query string for the API; an incomplete custom range is left out until both dates are chosen. */
export function filterQuery(f: LunchFilterState, extra: Record<string, string | number | null | undefined | false> = {}): string {
  const custom = f.preset === "custom";
  const complete = !custom || (f.from && f.to && f.from <= f.to);
  return buildQuery({
    q: f.q,
    locationId: f.locationId,
    departmentId: f.departmentId,
    employeeId: f.employeeId,
    year: f.year,
    month: f.month,
    preset: complete ? f.preset : "",
    from: custom && complete ? f.from : "",
    to: custom && complete ? f.to : "",
    status: f.status,
    ...extra,
  });
}

export function activeFilterCount(f: LunchFilterState): number {
  return (Object.keys(EMPTY_FILTERS) as (keyof LunchFilterState)[]).filter((k) => k !== "from" && k !== "to" && f[k]).length;
}

/** Filters kept in the URL so a refresh or a shared link shows the same view. */
export function useUrlFilters(initial: Partial<LunchFilterState> = {}) {
  const [filters, setFilters] = useState<LunchFilterState>(() => ({ ...EMPTY_FILTERS, ...initial }));
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    for (const k of Object.keys(EMPTY_FILTERS) as (keyof LunchFilterState)[]) {
      if (filters[k]) sp.set(k, filters[k]);
      else sp.delete(k);
    }
    const qs = sp.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [filters]);
  const patch = useCallback((p: Partial<LunchFilterState>) => setFilters((f) => ({ ...f, ...p })), []);
  const reset = useCallback(() => setFilters({ ...EMPTY_FILTERS }), []);
  return { filters, patch, reset };
}

export function yearOptions(meta: LunchMeta | null): number[] {
  const now = new Date().getFullYear();
  return [...new Set([now, now - 1, ...(meta?.years ?? [])])].sort((a, b) => b - a);
}

export function LunchFilterBar({
  meta,
  filters,
  onChange,
  onReset,
  show = { status: true, department: true },
  children,
}: {
  meta: LunchMeta | null;
  filters: LunchFilterState;
  onChange: (patch: Partial<LunchFilterState>) => void;
  onReset: () => void;
  show?: { status?: boolean; department?: boolean };
  children?: React.ReactNode;
}) {
  const [text, setText] = useState(filters.q);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => onChange({ q: text.trim() }), 350);
    return () => clearTimeout(t);
    // Only the typed text should trigger a search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  useEffect(() => {
    if (!filters.q) setText("");
  }, [filters.q]);

  const years = useMemo(() => yearOptions(meta), [meta]);
  const rangeError = filters.preset === "custom" && filters.from && filters.to && filters.from > filters.to ? "The start date must be on or before the end date" : null;
  const count = activeFilterCount(filters);

  return (
    <div className="card space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Filter className="h-4 w-4 text-slate-400" aria-hidden />
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search employee name, ID or location"
          aria-label="Search by employee name, employee ID or location"
          className={cn(selectClass, "w-full sm:w-72")}
        />
        <select aria-label="Location" className={selectClass} value={filters.locationId} onChange={(e) => onChange({ locationId: e.target.value })}>
          <option value="">All locations</option>
          {meta?.locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.code} · {l.name}
            </option>
          ))}
        </select>
        {show.department !== false ? (
          <select aria-label="Department" className={cn(selectClass, "max-w-[13rem]")} value={filters.departmentId} onChange={(e) => onChange({ departmentId: e.target.value })}>
            <option value="">All departments</option>
            {meta?.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        ) : null}
        <select aria-label="Year" className={selectClass} value={filters.year} onChange={(e) => onChange({ year: e.target.value })}>
          <option value="">All years</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select aria-label="Month" className={selectClass} value={filters.month} onChange={(e) => onChange({ month: e.target.value })}>
          <option value="">All months</option>
          {MONTH_NAMES.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </select>
        {show.status !== false ? (
          <select aria-label="Record status" className={selectClass} value={filters.status} onChange={(e) => onChange({ status: e.target.value })}>
            <option value="">All statuses</option>
            {RECORD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {RECORD_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        ) : null}
        {count ? (
          <button type="button" onClick={onReset} className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-sm font-medium text-brand-700 hover:bg-brand-50">
            <RotateCcw className="h-3.5 w-3.5" /> Clear {count}
          </button>
        ) : null}
        {children ? <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div> : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date filter">
        <span className="mr-1 text-xs font-medium text-slate-500" title="Today, yesterday, last 7/30 days and custom ranges use the record date. Current and previous month use the lunch month.">
          Date:
        </span>
        <PresetChip active={!filters.preset} onClick={() => onChange({ preset: "", from: "", to: "" })}>
          Any
        </PresetChip>
        {DATE_PRESETS.map((p) => (
          <PresetChip key={p} active={filters.preset === p} onClick={() => onChange({ preset: p, ...(p === "custom" ? {} : { from: "", to: "" }) })}>
            {DATE_PRESET_LABEL[p]}
          </PresetChip>
        ))}
        {filters.preset === "custom" ? (
          <span className="flex flex-wrap items-center gap-1.5">
            <input type="date" aria-label="Start date" className={selectClass} value={filters.from} max={filters.to || undefined} onChange={(e) => onChange({ from: e.target.value })} />
            <span className="text-xs text-slate-500">to</span>
            <input type="date" aria-label="End date" className={selectClass} value={filters.to} min={filters.from || undefined} onChange={(e) => onChange({ to: e.target.value })} />
            {rangeError ? <span className="text-xs text-red-600">{rangeError}</span> : !filters.from || !filters.to ? <span className="text-xs text-slate-500">Choose both dates</span> : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function PresetChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors",
        active ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
      )}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Table pieces
// ---------------------------------------------------------------------------

export function SortHeader({
  label,
  field,
  sort,
  dir,
  onSort,
  align = "left",
  title,
}: {
  label: string;
  field: string;
  sort: string;
  dir: "asc" | "desc";
  onSort: (field: string) => void;
  align?: "left" | "right";
  title?: string;
}) {
  const active = sort === field;
  const Icon = active ? (dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th className={cn("px-3 py-2.5", align === "right" && "text-right")} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"} title={title}>
      <button type="button" onClick={() => onSort(field)} className={cn("inline-flex items-center gap-1 font-semibold hover:text-slate-900", align === "right" && "flex-row-reverse")}>
        {label}
        <Icon className={cn("h-3 w-3", active ? "text-brand-700" : "text-slate-300")} aria-hidden />
      </button>
    </th>
  );
}

export function useSort(initial: string, initialDir: "asc" | "desc" = "desc") {
  const [sort, setSort] = useState(initial);
  const [dir, setDir] = useState<"asc" | "desc">(initialDir);
  const onSort = useCallback(
    (field: string) => {
      if (field === sort) setDir((d) => (d === "asc" ? "desc" : "asc"));
      else {
        setSort(field);
        setDir(field === "employee" || field === "code" || field === "location" || field === "department" ? "asc" : "desc");
      }
    },
    [sort],
  );
  return { sort, dir, onSort };
}

/** Paise → rupee number for form inputs. */
export const toRupees = (paise: number | null | undefined) => (paise === null || paise === undefined ? "" : String(paise / 100));

export function KpiCard({ label, value, hint, icon: Icon, tone = "brand", tooltip }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon: React.ElementType; tone?: "brand" | "emerald" | "amber" | "slate"; tooltip?: string }) {
  const tones = {
    brand: "bg-brand-50 text-brand-700",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    slate: "bg-slate-100 text-slate-600",
  };
  return (
    <div className="card flex items-start gap-3 px-4 py-4" title={tooltip}>
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", tones[tone])}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="mt-0.5 truncate text-xl font-semibold tabular-nums text-slate-900">{value}</p>
        {hint ? <p className="mt-0.5 text-xs text-slate-500">{hint}</p> : null}
      </div>
    </div>
  );
}
