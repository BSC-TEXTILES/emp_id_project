"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Bell, CheckCheck, Download, FileSpreadsheet, FileText, MapPin, ScanLine, Search, Settings2, UserCog } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import {
  NOTIFICATION_TYPE_LABEL,
  REPORT_LABEL,
  REPORT_TYPES,
  WORKING_STATUSES,
  WORKING_STATUS_SHORT,
  SETTABLE_STATUS_CODES,
  type AttendanceReportType,
  type AttendanceSettings,
  type RangePreset,
  type WorkingStatus,
} from "@bsc/backend/lib/attendance/constants";
import { Button, buttonClass } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  CountCard,
  EmployeeAvatar,
  ErrorBanner,
  Notice,
  Pagination,
  RangeFilter,
  ResultBadge,
  Skeleton,
  StoreSelect,
  TableSkeleton,
  WorkingBadge,
  apiGet,
  apiSend,
  buildQuery,
  dateTimeSec,
  day,
  download,
  rangeQuery,
  rangeValid,
  selectClass,
  time,
  useLiveData,
  type AttendanceMeta,
  type Counts,
  type RangeState,
  type ScanRow,
  type Store,
  type TrackingRow,
} from "./shared";

const TABS = [
  ["overview", "Overview"],
  ["employees", "Employees"],
  ["scans", "Scan log"],
  ["alerts", "Alerts"],
  ["reports", "Reports"],
  ["settings", "Settings"],
] as const;
type Tab = (typeof TABS)[number][0];

type Summary = {
  range: { preset: RangePreset; from: string; to: string };
  today: string;
  totals: Counts;
  stores: (Store & { counts: Counts })[];
  unassigned: Counts | null;
  series: { date: string; checkedIn: number; checkedOut: number; notCheckedIn: number; invalidScans: number }[];
};

export function AttendanceDashboard({ defaultTab = "overview" }: { defaultTab?: Tab } = {}) {
  const router = useRouter();
  const sp = useSearchParams();
  const [meta, setMeta] = useState<AttendanceMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const initialTab = (TABS.some(([t]) => t === sp.get("tab")) ? sp.get("tab") : defaultTab) as Tab;
  const [tab, setTab] = useState<Tab>(initialTab);
  const [storeId, setStoreId] = useState<number | null>(sp.get("locationId") ? Number(sp.get("locationId")) : null);

  useEffect(() => {
    apiGet<AttendanceMeta>("/api/attendance/meta")
      .then((m) => {
        setMeta(m);
        if (m.defaultStoreId) setStoreId(m.defaultStoreId);
      })
      .catch((e) => setMetaError(e instanceof Error ? e.message : "Could not load"));
  }, []);

  function selectTab(next: Tab) {
    setTab(next);
    const params = new URLSearchParams(sp.toString());
    params.set("tab", next);
    router.replace(`?${params.toString()}`, { scroll: false });
  }

  const alertCountUrl = meta ? `/api/attendance/alerts${buildQuery({ unread: "1", locationId: storeId, limit: 1 })}` : null;
  const { data: alertSummary } = useLiveData<{ unreadCount: number }>(alertCountUrl);
  const unreadAlerts = alertSummary?.unreadCount ?? 0;

  if (metaError) return <ErrorBanner message={metaError} />;
  if (!meta) return <Skeleton className="h-96 w-full" />;
  const tabs = TABS.filter(([t]) => (t === "settings" ? meta.permissions.settings : t === "reports" ? meta.permissions.export : true));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Attendance sections">
          {tabs.map(([t, label]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => selectTab(t)}
              className={cn("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium", tab === t ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}
            >
              {label}
              {t === "alerts" && unreadAlerts > 0 ? (
                <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white tabular-nums">
                  {unreadAlerts}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {meta.allStores || meta.stores.length > 1 ? (
            <StoreSelect stores={meta.stores} value={storeId} onChange={setStoreId} allLabel="All locations" />
          ) : meta.stores[0] ? (
            <Badge tone="blue" dot={false}>
              {meta.stores[0].code} – {meta.stores[0].name}
            </Badge>
          ) : null}
          {meta.permissions.scan ? (
            <Link href="/dashboard/attendance/scan" className={buttonClass({ size: "sm" })}>
              <ScanLine className="h-3.5 w-3.5" /> Scan & Check-In
            </Link>
          ) : null}
        </div>
      </div>

      {tab === "overview" ? <Overview storeId={storeId} onDrill={(ws) => { selectTab("employees"); window.dispatchEvent(new CustomEvent("bsc:attendance-filter", { detail: ws })); }} /> : null}
      {tab === "employees" ? <EmployeesTab meta={meta} storeId={storeId} initialStatus={(sp.get("workingStatus") as WorkingStatus) || null} /> : null}
      {tab === "scans" ? <ScansTab storeId={storeId} initialGroup={(sp.get("result") as "all" | "accepted" | "rejected") || "all"} /> : null}
      {tab === "alerts" ? <AlertsTab storeId={storeId} /> : null}
      {tab === "reports" && meta.permissions.export ? <ReportsTab storeId={storeId} /> : null}
      {tab === "settings" && meta.permissions.settings ? <SettingsTab /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

function Overview({ storeId, onDrill }: { storeId: number | null; onDrill: (ws: WorkingStatus | null) => void }) {
  const [range, setRange] = useState<RangeState>({ preset: "today", from: "", to: "" });
  const url = rangeValid(range) ? `/api/attendance/summary${buildQuery({ ...rangeQuery(range), locationId: storeId })}` : null;
  const { data, error, loading } = useLiveData<Summary>(url);
  const single = data && data.range.from === data.range.to;
  const rangeLabel = data ? (single ? day(data.range.from) : `${day(data.range.from)} – ${day(data.range.to)}`) : "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <RangeFilter value={range} onChange={setRange} />
        {data ? <span className="text-xs text-slate-500">Showing {rangeLabel} · updates live</span> : null}
      </div>
      {error ? <ErrorBanner message={error} /> : null}
      {!data && loading ? <Skeleton className="h-40 w-full" /> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <CountCard label="Total registered" value={data.totals.totalRegistered} hint={data.totals.unassigned ? `${data.totals.unassigned} without a store` : undefined} />
            <CountCard label="Active employees" value={data.totals.active} tone="blue" />
            <CountCard label={single ? "Checked in" : "Checked in (any day)"} value={data.totals.checkedIn} hint={single ? undefined : `${data.totals.totalCheckIns} check-ins in total`} tone="green" />
            <CountCard label="Working now" value={data.totals.currentlyWorking} hint="Checked in today, not out" tone="green" onClick={() => onDrill("WORKING")} />
            <CountCard label={single ? "Not checked in" : "No check-in in range"} value={data.totals.notCheckedIn} hint="Active employees" tone="amber" onClick={() => onDrill("NOT_WORKING")} />
            <CountCard label="On leave" value={data.totals.onLeave} tone="amber" onClick={() => onDrill("ON_LEAVE")} />
            <CountCard label="Inactive" value={data.totals.inactive} hint="Inactive, resigned, terminated" tone="red" onClick={() => onDrill("INACTIVE")} />
            <CountCard label="Disabled / transferred" value={data.totals.disabled} hint="Employment or store disabled" tone="red" onClick={() => onDrill("DISABLED")} />
            <CountCard label="Checked out" value={data.totals.checkedOut} tone="blue" />
            <CountCard label="Refused / invalid scans" value={data.totals.invalidScans} tone="red" />
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Store-wise</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    {["Store", "Registered", "Active", "Checked in", "Working now", "Not checked in", "On leave", "Inactive", "Disabled", "Refused scans"].map((h) => (
                      <th key={h} className="px-3 py-2 text-left font-medium first:pl-4">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {data.stores.map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2 pl-4 font-medium text-slate-900">
                        {s.code} – {s.name} {!s.isActive ? <Badge tone="red">Disabled</Badge> : null}
                      </td>
                      <td className="px-3 py-2">{s.counts.totalRegistered}</td>
                      <td className="px-3 py-2">{s.counts.active}</td>
                      <td className="px-3 py-2">{s.counts.checkedIn}</td>
                      <td className="px-3 py-2 font-semibold text-emerald-700">{s.counts.currentlyWorking}</td>
                      <td className="px-3 py-2 text-amber-700">{s.counts.notCheckedIn}</td>
                      <td className="px-3 py-2">{s.counts.onLeave}</td>
                      <td className="px-3 py-2">{s.counts.inactive}</td>
                      <td className="px-3 py-2">{s.counts.disabled}</td>
                      <td className="px-3 py-2">{s.counts.invalidScans}</td>
                    </tr>
                  ))}
                  {data.unassigned && !storeId ? (
                    <tr className="text-slate-500">
                      <td className="px-3 py-2 pl-4">No store assigned</td>
                      <td className="px-3 py-2">{data.unassigned.totalRegistered}</td>
                      <td className="px-3 py-2">{data.unassigned.active}</td>
                      <td className="px-3 py-2">{data.unassigned.checkedIn}</td>
                      <td className="px-3 py-2">{data.unassigned.currentlyWorking}</td>
                      <td className="px-3 py-2">{data.unassigned.notCheckedIn}</td>
                      <td className="px-3 py-2">{data.unassigned.onLeave}</td>
                      <td className="px-3 py-2">{data.unassigned.inactive}</td>
                      <td className="px-3 py-2">{data.unassigned.disabled}</td>
                      <td className="px-3 py-2">{data.unassigned.invalidScans}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>

          {data.series.length > 1 ? (
            <div className="card overflow-hidden">
              <div className="border-b border-slate-100 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Daily employee count</h2>
                <p className="text-xs text-slate-500">&ldquo;Not checked in&rdquo; compares each day with today&apos;s number of active employees.</p>
              </div>
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">Date</th>
                      <th className="px-3 py-2 text-left font-medium">Checked in</th>
                      <th className="px-3 py-2 text-left font-medium">Checked out</th>
                      <th className="px-3 py-2 text-left font-medium">Not checked in</th>
                      <th className="px-3 py-2 text-left font-medium">Refused scans</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {[...data.series].reverse().map((d) => {
                      const pct = data.totals.active ? Math.min(100, Math.round((d.checkedIn / data.totals.active) * 100)) : 0;
                      return (
                        <tr key={d.date}>
                          <td className="px-4 py-2">{day(d.date)}</td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <span className="w-8">{d.checkedIn}</span>
                              <span className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                                <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2">{d.checkedOut}</td>
                          <td className="px-3 py-2">{d.notCheckedIn}</td>
                          <td className="px-3 py-2">{d.invalidScans}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Employees (live tracking)
// ---------------------------------------------------------------------------

type TrackingPage = { total: number; page: number; pageSize: number; rows: TrackingRow[] };

function EmployeesTab({ meta, storeId, initialStatus }: { meta: AttendanceMeta; storeId: number | null; initialStatus: WorkingStatus | null }) {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [ws, setWs] = useState<WorkingStatus | null>(initialStatus);
  const [statusCode, setStatusCode] = useState<string>("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<TrackingRow | null>(null);

  useEffect(() => {
    const onFilter = (e: Event) => {
      setWs((e as CustomEvent<WorkingStatus | null>).detail ?? null);
      setPage(1);
    };
    window.addEventListener("bsc:attendance-filter", onFilter);
    return () => window.removeEventListener("bsc:attendance-filter", onFilter);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [storeId]);

  const url = `/api/attendance/employees${buildQuery({ q: search || null, locationId: storeId, workingStatus: ws, statusCode: statusCode || null, page, pageSize: 25 })}`;
  const { data, error, loading, reload } = useLiveData<TrackingPage>(url);

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input aria-label="Search employees" placeholder="Name or employee ID" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 pl-8" />
        </div>
        <select aria-label="Working status" className={cn(selectClass, "h-9 w-auto")} value={ws ?? ""} onChange={(e) => { setWs((e.target.value as WorkingStatus) || null); setPage(1); }}>
          <option value="">All working statuses</option>
          {WORKING_STATUSES.map((s) => (
            <option key={s} value={s}>
              {WORKING_STATUS_SHORT[s]}
            </option>
          ))}
        </select>
        <select aria-label="Employment status" className={cn(selectClass, "h-9 w-auto")} value={statusCode} onChange={(e) => { setStatusCode(e.target.value); setPage(1); }}>
          <option value="">All employment statuses</option>
          {meta.statuses.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name}
            </option>
          ))}
        </select>
        <span className="ml-auto text-xs text-slate-500">{data ? `${data.total} employee(s)` : ""}</span>
      </div>
      {error ? <div className="p-4"><ErrorBanner message={error} onRetry={reload} /></div> : null}
      {!data && loading ? <TableSkeleton rows={8} cols={7} /> : null}
      {data ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Employee</th>
                  <th className="px-3 py-2 text-left font-medium">Designation / section</th>
                  <th className="px-3 py-2 text-left font-medium">Store</th>
                  <th className="px-3 py-2 text-left font-medium">Working status</th>
                  <th className="px-3 py-2 text-left font-medium">Today in / out</th>
                  <th className="px-3 py-2 text-left font-medium">Last scan</th>
                  <th className="px-3 py-2 text-left font-medium">Verification</th>
                  {meta.permissions.status ? <th className="px-3 py-2" /> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2">
                      <Link href={`/dashboard/attendance/employees/${r.id}`} className="flex items-center gap-3">
                        <EmployeeAvatar employee={r} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-900 hover:text-brand-700">{r.fullName}</span>
                          <span className="block font-mono text-xs text-slate-500">{r.employeeCode}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      <span className="block text-slate-800">{r.designation ?? "—"}</span>
                      {[r.department, r.section].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="px-3 py-2">{r.storeCode ?? <span className="text-slate-400">None</span>}</td>
                    <td className="px-3 py-2">
                      <WorkingBadge status={r.workingStatus} />
                      {r.statusCode !== "ACTIVE" ? <span className="mt-0.5 block text-[11px] text-slate-500">{r.statusName ?? r.statusCode}</span> : null}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs tabular-nums">
                      {r.today ? `${time(r.today.checkInAt)} / ${time(r.today.checkOutAt)}` : r.lastAttendance ? <span className="text-slate-400">Last: {day(r.lastAttendance.date)}</span> : "—"}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {r.lastScan ? (
                        <>
                          <span className="block font-mono tabular-nums">{dateTimeSec(r.lastScan.scannedAt)}</span>
                          <span className="text-slate-500">{r.lastScan.storeCode}</span>
                        </>
                      ) : (
                        <span className="text-slate-400">Never</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {r.lastScan ? <ResultBadge result={r.lastScan.result} /> : null}
                      {!r.qrActive ? <span className="mt-0.5 block text-[11px] text-amber-700">No active ID QR</span> : null}
                    </td>
                    {meta.permissions.status ? (
                      <td className="px-3 py-2 text-right">
                        <Button variant="ghost" size="sm" onClick={() => setEditing(r)} aria-label={`Change status of ${r.fullName}`}>
                          <UserCog className="h-3.5 w-3.5" /> Status
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                ))}
                {!data.rows.length ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                      No employees match these filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      ) : null}
      {editing ? <StatusDialog employee={editing} onClose={() => setEditing(null)} onDone={reload} /> : null}
    </div>
  );
}

export function StatusDialog({
  employee,
  onClose,
  onDone,
}: {
  employee: { id: number; fullName: string; employeeCode: string; statusCode: string };
  onClose: () => void;
  onDone: () => void;
}) {
  const [status, setStatus] = useState(employee.statusCode);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const blocking = status !== "ACTIVE";
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent title="Change working status" description={`${employee.fullName} (${employee.employeeCode})`}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              await apiSend(`/api/attendance/employees/${employee.id}/status`, "POST", { statusCode: status, reason: reason.trim() || null });
              toast.success(`Status changed to ${status}`);
              onDone();
              onClose();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not change the status");
            } finally {
              setSaving(false);
            }
          }}
        >
          <label className="block">
            <span className="field-label">New status</span>
            <select className={cn(selectClass, "h-10 w-full")} value={status} onChange={(e) => setStatus(e.target.value)}>
              {SETTABLE_STATUS_CODES.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="field-label">Reason{blocking ? " (required)" : ""}</span>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} required={blocking} />
          </label>
          {blocking ? (
            <Notice tone="warning">
              New check-ins will be refused and today&apos;s open check-in is closed. Attendance history is kept. HR and Admin are notified.
            </Notice>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={status === employee.statusCode}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Scan log
// ---------------------------------------------------------------------------

export function ScanTable({ rows }: { rows: ScanRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-2 text-left font-medium">Date &amp; time</th>
            <th className="px-3 py-2 text-left font-medium">Employee</th>
            <th className="px-3 py-2 text-left font-medium">Scanned at / assigned</th>
            <th className="px-3 py-2 text-left font-medium">Result</th>
            <th className="px-3 py-2 text-left font-medium">Details</th>
            <th className="px-3 py-2 text-left font-medium">By / device</th>
            <th className="px-3 py-2 text-left font-medium">Device GPS</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((s) => (
            <tr key={s.id} className="align-top">
              <td className="whitespace-nowrap px-4 py-2 font-mono text-xs tabular-nums">{dateTimeSec(s.scannedAt)}</td>
              <td className="px-3 py-2">
                {s.employeeId ? (
                  <Link href={`/dashboard/attendance/employees/${s.employeeId}`} className="font-medium text-slate-900 hover:text-brand-700">
                    {s.employeeName}
                  </Link>
                ) : (
                  <span className="text-slate-500">{s.employeeName ?? "Unknown card"}</span>
                )}
                <span className="block font-mono text-xs text-slate-500">{s.employeeCode ?? ""}</span>
              </td>
              <td className="px-3 py-2 text-xs">
                <span className="font-medium">{s.scanStoreCode ?? "—"}</span>
                {s.assignedStoreCode && s.assignedStoreCode !== s.scanStoreCode ? <span className="text-red-600"> / {s.assignedStoreCode}</span> : null}
              </td>
              <td className="px-3 py-2">
                <ResultBadge result={s.result} />
                {s.method !== "QR" ? <span className="mt-0.5 block text-[11px] text-slate-500">{s.method === "ADMIN" ? "Admin correction" : "Manual ID entry"}</span> : null}
              </td>
              <td className="max-w-xs px-3 py-2 text-xs text-slate-600">{s.message}</td>
              <td className="px-3 py-2 text-xs text-slate-600">
                {s.scannedBy}
                <span className="block text-slate-400">{s.device}</span>
              </td>
              <td className="px-3 py-2 text-xs">
                {s.gps ? (
                  <a
                    href={`https://www.google.com/maps?q=${s.gps.latitude},${s.gps.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-brand-700 hover:underline"
                    title="Position of the scanning device, not proof of the employee's presence at a store"
                  >
                    <MapPin className="h-3 w-3" /> ±{s.gps.accuracyM ?? "?"} m
                  </a>
                ) : (
                  <span className="text-slate-400">Not recorded</span>
                )}
              </td>
            </tr>
          ))}
          {!rows.length ? (
            <tr>
              <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                No scans in this period.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function ScansTab({ storeId, initialGroup }: { storeId: number | null; initialGroup: "all" | "accepted" | "rejected" }) {
  const [range, setRange] = useState<RangeState>({ preset: "today", from: "", to: "" });
  const [group, setGroup] = useState(initialGroup);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  const url = rangeValid(range) ? `/api/attendance/scans${buildQuery({ ...rangeQuery(range), locationId: storeId, result: group, q: search || null, page, pageSize: 50 })}` : null;
  const { data, error, loading, reload } = useLiveData<{ total: number; page: number; pageSize: number; rows: ScanRow[] }>(url);
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <RangeFilter value={range} onChange={(r) => { setRange(r); setPage(1); }} />
        <select aria-label="Result" className={cn(selectClass, "h-9 w-auto")} value={group} onChange={(e) => { setGroup(e.target.value as typeof group); setPage(1); }}>
          <option value="all">All results</option>
          <option value="accepted">Check-ins &amp; check-outs</option>
          <option value="rejected">Refused &amp; invalid only</option>
        </select>
        <Input aria-label="Search scans" placeholder="Name or ID" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-full sm:w-48" />
        <span className="ml-auto text-xs text-slate-500">{data ? `${data.total} scan(s)` : ""}</span>
      </div>
      {error ? <div className="p-4"><ErrorBanner message={error} onRetry={reload} /></div> : null}
      {!data && loading ? <TableSkeleton rows={8} cols={7} /> : null}
      {data ? (
        <>
          <ScanTable rows={data.rows} />
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------

type AlertRow = { id: number; type: string; title: string; message: string | null; link: string | null; isRead: boolean; createdAt: string | null; severity: string; employeeId: number | null; storeCode: string | null };

function AlertsTab({ storeId }: { storeId: number | null }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const url = `/api/attendance/alerts${buildQuery({ unread: unreadOnly ? "1" : null, locationId: storeId, limit: 200 })}`;
  const { data, error, loading, reload } = useLiveData<{ unreadCount: number; alerts: AlertRow[] }>(url);
  async function markRead(ids: number[]) {
    if (!ids.length) return;
    try {
      await apiSend("/api/notifications", "POST", { ids });
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update");
    }
  }
  const unreadIds = useMemo(() => (data?.alerts ?? []).filter((a) => !a.isRead).map((a) => a.id), [data]);
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
        <Bell className="h-4 w-4 text-slate-400" />
        <span className="text-sm font-semibold text-slate-900">Attendance alerts</span>
        {data ? <Badge tone={data.unreadCount ? "red" : "slate"}>{data.unreadCount} unread</Badge> : null}
        <label className="ml-auto flex items-center gap-2 text-xs text-slate-600">
          <Switch checked={unreadOnly} onChange={setUnreadOnly} /> Unread only
        </label>
        <Button variant="outline" size="sm" onClick={() => markRead(unreadIds)} disabled={!unreadIds.length}>
          <CheckCheck className="h-3.5 w-3.5" /> Mark shown as read
        </Button>
      </div>
      {error ? <div className="p-4"><ErrorBanner message={error} onRetry={reload} /></div> : null}
      {!data && loading ? <TableSkeleton rows={6} cols={3} /> : null}
      {data ? (
        <ul className="divide-y divide-slate-100">
          {data.alerts.map((a) => (
            <li key={a.id} className={cn("flex gap-3 px-4 py-3", !a.isRead && "bg-brand-50/40")}>
              <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", a.severity === "CRITICAL" ? "bg-red-500" : a.severity === "WARNING" ? "bg-amber-500" : "bg-brand-500")} aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("text-sm text-slate-900", !a.isRead && "font-semibold")}>{a.title}</span>
                  <span className="text-[11px] text-slate-500">{NOTIFICATION_TYPE_LABEL[a.type] ?? a.type}</span>
                  {a.storeCode ? <Badge tone="slate" dot={false}>{a.storeCode}</Badge> : null}
                </div>
                {a.message ? <p className="mt-0.5 text-xs text-slate-600">{a.message}</p> : null}
                <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-500">
                  <span className="font-mono tabular-nums">{dateTimeSec(a.createdAt)}</span>
                  {a.link ? (
                    <Link href={a.link} className="text-brand-700 hover:underline" onClick={() => (!a.isRead ? void markRead([a.id]) : undefined)}>
                      Open
                    </Link>
                  ) : null}
                  {!a.isRead ? (
                    <button type="button" className="text-slate-600 hover:underline" onClick={() => markRead([a.id])}>
                      Mark read
                    </button>
                  ) : (
                    <span>Read</span>
                  )}
                </div>
              </div>
            </li>
          ))}
          {!data.alerts.length ? <li className="px-4 py-10 text-center text-sm text-slate-500">No attendance alerts.</li> : null}
        </ul>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

const REPORT_HINT: Record<AttendanceReportType, string> = {
  daily: "One row per employee per day: check-in, check-out, hours. With photographs.",
  employee: "Every scan with exact time, store, result, device and GPS (if recorded). Enter an employee ID to limit it to one person.",
  store: "Counts per store for the period: registered, active, checked in, working, not checked in, refused scans.",
  working: "Every employee's working status right now, with today's check-in and check-out. With photographs.",
  inactive: "Inactive, resigned, terminated, disabled and transferred employees, with the last status change. With photographs.",
  invalid: "Invalid QR codes and refused scans (inactive, disabled, wrong store…) for the period.",
  status: "Status changes and store transfers made by authorised users.",
};

function ReportsTab({ storeId }: { storeId: number | null }) {
  const [type, setType] = useState<AttendanceReportType>("daily");
  const [range, setRange] = useState<RangeState>({ preset: "today", from: "", to: "" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"xlsx" | "pdf" | null>(null);

  async function run(format: "xlsx" | "pdf") {
    if (!rangeValid(range)) {
      toast.error("Choose a valid date range");
      return;
    }
    setBusy(format);
    try {
      let employeeId: number | null = null;
      if (code.trim()) {
        const found = await apiGet<{ rows: TrackingRow[] }>(`/api/attendance/employees${buildQuery({ q: code.trim(), pageSize: 5 })}`);
        const match = found.rows.find((r) => r.employeeCode.toUpperCase() === code.trim().toUpperCase());
        if (!match) throw new Error(`No employee with ID ${code.trim()} in your access`);
        employeeId = match.id;
      }
      await download(`/api/attendance/reports${buildQuery({ type, format, ...rangeQuery(range), locationId: storeId, employeeId })}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The report could not be generated");
    } finally {
      setBusy(null);
    }
  }

  const usesRange = type !== "working" && type !== "inactive";
  return (
    <div className="card space-y-4 p-4">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {REPORT_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setType(t)}
            aria-pressed={type === t}
            className={cn("rounded-lg border px-3 py-2 text-left", type === t ? "border-brand-600 bg-brand-50" : "border-slate-200 hover:bg-slate-50")}
          >
            <span className="block text-sm font-medium text-slate-900">{REPORT_LABEL[t]}</span>
            <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{REPORT_HINT[t]}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {usesRange ? <RangeFilter value={range} onChange={setRange} /> : <span className="text-xs text-slate-500">This report shows the current state.</span>}
        {type === "employee" || type === "daily" || type === "status" || type === "invalid" ? (
          <Input aria-label="Employee ID (optional)" placeholder="Employee ID (optional)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="h-9 w-48 font-mono" />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => run("xlsx")} loading={busy === "xlsx"} disabled={busy !== null}>
          <FileSpreadsheet className="h-4 w-4" /> Download Excel
        </Button>
        <Button variant="outline" onClick={() => run("pdf")} loading={busy === "pdf"} disabled={busy !== null}>
          <FileText className="h-4 w-4" /> Download PDF
        </Button>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-slate-500">
        <Download className="h-3.5 w-3.5" /> Reports contain only employees and stores within your access. Every download is recorded in the audit trail.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

type DashboardSettings = AttendanceSettings & { duplicateScanIntervalSeconds?: number };

function SettingsTab() {
  const [s, setS] = useState<DashboardSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    apiGet<DashboardSettings>("/api/attendance/settings").then(setS).catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  if (error) return <ErrorBanner message={error} />;
  if (!s) return <Skeleton className="h-60 w-full" />;
  return (
    <form
      className="card max-w-2xl space-y-5 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          setS(await apiSend<DashboardSettings>("/api/attendance/settings", "PUT", s));
          toast.success("Attendance & security settings saved");
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not save");
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="flex items-center gap-2">
        <Settings2 className="h-4 w-4 text-slate-400" />
        <h2 className="text-sm font-semibold text-slate-900">Attendance &amp; scan rules</h2>
      </div>
      <label className="block">
        <span className="field-label">Check-in deadline (IST, 24-hour)</span>
        <Input type="time" value={s.checkInDeadline} onChange={(e) => setS({ ...s, checkInDeadline: e.target.value })} className="w-40" required />
        <span className="mt-1 block text-xs text-slate-500">After this time, each store raises one alert listing active employees who have not checked in.</span>
      </label>
      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-sm font-medium text-slate-900">Missed check-in alerts</span>
          <span className="block text-xs text-slate-500">Only for stores that already use the scanner.</span>
        </span>
        <Switch checked={s.missedCheckInAlerts} onChange={(v) => setS({ ...s, missedCheckInAlerts: v })} />
      </label>
      <label className="block">
        <span className="field-label">Minimum minutes between check-in and check-out</span>
        <Input type="number" min={0} max={240} value={s.minMinutesBeforeCheckOut} onChange={(e) => setS({ ...s, minMinutesBeforeCheckOut: Number(e.target.value) })} className="w-32" />
        <span className="mt-1 block text-xs text-slate-500">A second scan sooner than this is treated as a duplicate, not a check-out.</span>
      </label>
      <label className="block">
        <span className="field-label">Duplicate-scan prevention interval (seconds)</span>
        <Input
          type="number"
          min={0}
          max={86400}
          value={s.duplicateScanIntervalSeconds ?? 120}
          onChange={(e) => setS({ ...s, duplicateScanIntervalSeconds: Number(e.target.value) })}
          className="w-32"
        />
        <span className="mt-1 block text-xs text-slate-500">Prevents accidental double entry/exit scans for the same employee within this many seconds.</span>
      </label>
      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-sm font-medium text-slate-900">Only the assigned store</span>
          <span className="block text-xs text-slate-500">Refuse check-in at a store other than the employee&apos;s assigned store, and alert HR.</span>
        </span>
        <Switch checked={s.enforceStoreMatch} onChange={(v) => setS({ ...s, enforceStoreMatch: v })} />
      </label>
      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-sm font-medium text-slate-900">Offer device location on the scan screen</span>
          <span className="block text-xs text-slate-500">The browser asks the operator first. GPS shows where the scanner is, not proof of attendance at a store.</span>
        </span>
        <Switch checked={s.captureLocation === "optional"} onChange={(v) => setS({ ...s, captureLocation: v ? "optional" : "off" })} />
      </label>
      <div className="flex justify-end">
        <Button type="submit" loading={saving}>
          Save settings
        </Button>
      </div>
    </form>
  );
}

