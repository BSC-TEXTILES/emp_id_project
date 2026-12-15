"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertOctagon,
  ArrowDownUp,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  FileDown,
  FileUp,
  Filter,
  Fingerprint,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AnimatedNumber } from "@/components/ui/animated-metrics";
import { Input, Select } from "@/components/ui/input";
import { cn } from "@bsc/backend/lib/utils";
import { auditedDownload, formatIst } from "@/lib/audit-client";
import { EventDrawer } from "./event-drawer";
import { ResultBadge } from "./result-badge";
import { useLiveAudit } from "./use-live-audit";

type Summary = Record<string, number | string | undefined>;
type Row = {
  id: number;
  transactionId: string;
  occurredAt: string;
  category: string;
  eventType: string;
  description: string;
  result: string;
  actorName: string | null;
  actorRole: string | null;
  employeeId: number | null;
  employeeCode: string | null;
  employeeName: string | null;
  registrationId: number | null;
  locationCode: string | null;
  ip: string | null;
  locationCaptureStatus: string;
};
type ListResult = { rows: Row[]; page: number; pageSize: number; total: number; totalPages: number };
type Options = { eventTypes: { eventType: string; category: string }[]; roles: string[]; locations: { id: number; code: string; name: string }[] };

export const AUDIT_VIEWS = [
  { key: "activity", label: "All activity", params: {} },
  { key: "users", label: "User activity", params: { categories: "AUTH,SECURITY,ADMIN,SEARCH" } },
  { key: "employees", label: "Employee audit logs", params: { subjectOnly: "1" } },
  { key: "hr", label: "HR & management approvals", params: { categories: "HR_VERIFICATION,MANAGEMENT_APPROVAL" } },
  { key: "imports", label: "Import history", params: { category: "IMPORT" } },
  { key: "exports", label: "Export history", params: { category: "EXPORT" } },
  { key: "location", label: "Location audit", params: { locationOnly: "1" } },
  { key: "security", label: "Security events", params: { category: "SECURITY" } },
  { key: "reports", label: "Audit reports", params: {} },
] as const;
type ViewKey = (typeof AUDIT_VIEWS)[number]["key"];

const REPORTS = [
  ["registration-history", "A", "Employee Registration History"],
  ["hr-approval-history", "B", "HR Approval History"],
  ["management-approval-history", "C", "Management Approval History"],
  ["id-card-history", "D", "ID Card Generation History"],
  ["employee-activity", "E", "Employee Activity History"],
  ["user-activity", "F", "User Activity History"],
  ["import-history", "G", "Excel Import History"],
  ["export-history", "H", "Excel Export History"],
  ["location-audit", "I", "Location Audit History"],
  ["lifecycle", "J", "Complete Employee Lifecycle Report"],
] as const;

type FilterKey = "employeeCode" | "employeeName" | "username" | "role" | "locationId" | "eventType" | "result" | "from" | "to" | "at" | "ip" | "transactionId" | "q";
type Filters = Partial<Record<FilterKey, string>>;

const CARDS: { key: string; label: string; icon: typeof Activity; tone: string; hint?: string }[] = [
  { key: "totalActivities", label: "Total activities", icon: Activity, tone: "text-brand-700 bg-brand-50" },
  { key: "todaysActivities", label: "Today's activities", icon: CalendarClock, tone: "text-brand-700 bg-brand-50", hint: "Since 00:00 IST" },
  { key: "employeeRegistrations", label: "Employee registrations", icon: UserPlus, tone: "text-sky-700 bg-sky-50", hint: "Submitted (tracked)" },
  { key: "pendingHrApprovals", label: "Pending HR approvals", icon: ClipboardCheck, tone: "text-amber-700 bg-amber-50", hint: "Live queue" },
  { key: "completedApprovals", label: "Completed approvals", icon: CheckCircle2, tone: "text-emerald-700 bg-emerald-50", hint: "Approved (tracked)" },
  { key: "rejectedRegistrations", label: "Rejected registrations", icon: XCircle, tone: "text-red-700 bg-red-50", hint: "Rejected (tracked)" },
  { key: "idCardsGenerated", label: "ID cards generated", icon: CreditCard, tone: "text-violet-700 bg-violet-50" },
  { key: "idCardsDownloaded", label: "ID cards downloaded", icon: Download, tone: "text-violet-700 bg-violet-50", hint: "Delivered to browser" },
  { key: "excelImports", label: "Excel imports", icon: FileUp, tone: "text-teal-700 bg-teal-50" },
  { key: "exports", label: "Exports", icon: FileDown, tone: "text-teal-700 bg-teal-50", hint: "Files generated" },
  { key: "failedOperations", label: "Failed operations", icon: AlertOctagon, tone: "text-red-700 bg-red-50" },
  { key: "securityAlerts", label: "Security alerts", icon: ShieldAlert, tone: "text-red-700 bg-red-50" },
];

function qs(obj: Record<string, string | number | undefined | null>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  return sp.toString();
}

export function AuditDashboard({
  initialView = "activity",
  canExport,
  canManage,
}: {
  initialView?: string;
  canExport: boolean;
  canManage: boolean;
}) {
  const [view, setView] = useState<ViewKey>((AUDIT_VIEWS.find((v) => v.key === initialView)?.key ?? "activity") as ViewKey);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [list, setList] = useState<ListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [options, setOptions] = useState<Options | null>(null);
  const [draft, setDraft] = useState<Filters>({});
  const [filters, setFilters] = useState<Filters>({});
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ col: string; dir: "asc" | "desc" }>({ col: "occurredAt", dir: "desc" });
  const [openId, setOpenId] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [liveCount, setLiveCount] = useState(0);
  const [verifying, setVerifying] = useState(false);

  const viewParams = useMemo(() => AUDIT_VIEWS.find((v) => v.key === view)?.params ?? {}, [view]);

  const loadSummary = useCallback(() => {
    fetch("/api/audit/summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => s && setSummary(s))
      .catch(() => undefined);
  }, []);

  const loadList = useCallback(() => {
    if (view === "reports") return;
    setLoading(true);
    fetch(`/api/audit/events?${qs({ ...viewParams, ...filters, page, pageSize: 25, sort: sort.col, dir: sort.dir })}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? "Could not load activity");
        setList(body);
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setLoading(false));
  }, [view, viewParams, filters, page, sort]);

  useEffect(() => {
    loadSummary();
    fetch("/api/audit/events?options=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((o) => o && setOptions(o))
      .catch(() => undefined);
  }, [loadSummary]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useLiveAudit(() => {
    setLiveCount((n) => n + 1);
    loadSummary();
    // Only refresh the table automatically when viewing the newest page in date order.
    if (page === 1 && sort.col === "occurredAt" && sort.dir === "desc") loadList();
  });

  const applyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setFilters(Object.fromEntries(Object.entries(draft).filter(([, v]) => v)) as Filters);
  };
  const resetFilters = () => {
    setDraft({});
    setFilters({});
    setPage(1);
  };
  const toggleSort = (col: string) =>
    setSort((s) => (s.col === col ? { col, dir: s.dir === "asc" ? "desc" : "asc" } : { col, dir: col === "occurredAt" ? "desc" : "asc" }));

  const verify = async () => {
    setVerifying(true);
    try {
      const r = await fetch("/api/audit/integrity");
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? "Verification failed");
      if (body.ok) toast.success(`Audit chain intact: ${body.checked} record(s) verified`);
      else toast.error(`Integrity problems found: ${body.problems.length}. First at event #${body.problems[0]?.eventId}: ${body.problems[0]?.issue}`, { duration: 12000 });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setVerifying(false);
    }
  };

  const set = (k: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Audit &amp; Activity Tracking</h1>
          <p className="page-subtitle">
            Tamper-evident record of every tracked action. Times are shown in IST (Asia/Kolkata) with seconds; stored in UTC.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700" title="New events appear automatically">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" /> Live{liveCount ? ` · ${liveCount} new` : ""}
          </span>
          {canManage ? (
            <Button variant="outline" size="sm" onClick={verify} loading={verifying}>
              <ShieldCheck className="h-4 w-4" /> Verify integrity
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              loadSummary();
              loadList();
            }}
            aria-label="Refresh"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {CARDS.map((c) => (
          <div key={c.key} className="card animate-card-in flex items-start gap-3 p-3.5 transition hover:-translate-y-0.5 hover:shadow-sm">
            <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", c.tone)}>
              <c.icon className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs text-slate-500">{c.label}</p>
              {summary ? (
                <p className="text-xl font-semibold text-slate-900">
                  <AnimatedNumber value={Number(summary[c.key] ?? 0)} />
                </p>
              ) : (
                <div className="mt-1 h-6 w-14 animate-pulse rounded bg-slate-100" />
              )}
              {c.hint ? <p className="truncate text-[10px] text-slate-400">{c.hint}</p> : null}
            </div>
          </div>
        ))}
      </section>
      {summary && Number(summary.pendingRetry ?? 0) > 0 ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {String(summary.pendingRetry)} audit event(s) are waiting in the retry queue (the database was unavailable when they occurred). Run “Verify integrity” to retry now.
        </p>
      ) : null}

      <nav aria-label="Audit views" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {AUDIT_VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            onClick={() => {
              setView(v.key);
              setPage(1);
            }}
            className={cn(
              "whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition",
              view === v.key ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100",
            )}
            aria-current={view === v.key ? "page" : undefined}
          >
            {v.label}
          </button>
        ))}
      </nav>

      <form onSubmit={applyFilters} className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input value={draft.q ?? ""} onChange={set("q")} placeholder="Search description, employee, user, transaction…" className="min-w-[220px] flex-1" />
          <Input type="date" value={draft.from ?? ""} onChange={set("from")} aria-label="From date" className="w-40" />
          <Input type="date" value={draft.to ?? ""} onChange={set("to")} aria-label="To date" className="w-40" />
          <Button type="button" variant="outline" size="md" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
            <Filter className="h-4 w-4" /> Advanced{activeFilterCount ? ` (${activeFilterCount})` : ""}
          </Button>
          <Button type="submit">Apply</Button>
          {activeFilterCount ? (
            <Button type="button" variant="ghost" onClick={resetFilters}>
              Clear
            </Button>
          ) : null}
        </div>
        {showFilters ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Input value={draft.employeeCode ?? ""} onChange={set("employeeCode")} placeholder="Employee ID" />
            <Input value={draft.employeeName ?? ""} onChange={set("employeeName")} placeholder="Employee name" />
            <Input value={draft.username ?? ""} onChange={set("username")} placeholder="Username" />
            <Select value={draft.role ?? ""} onChange={set("role")} aria-label="Role">
              <option value="">All roles</option>
              {options?.roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
            <Select value={draft.locationId ?? ""} onChange={set("locationId")} aria-label="Location">
              <option value="">All locations</option>
              {options?.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} – {l.name}
                </option>
              ))}
            </Select>
            <Select value={draft.eventType ?? ""} onChange={set("eventType")} aria-label="Activity type">
              <option value="">All activity types</option>
              {options?.eventTypes.map((t) => (
                <option key={t.eventType} value={t.eventType}>
                  {t.eventType}
                </option>
              ))}
            </Select>
            <Select value={draft.result ?? ""} onChange={set("result")} aria-label="Status">
              <option value="">Any status</option>
              {["SUCCESS", "FAILED", "DENIED", "PARTIAL"].map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
            <Input
              type="datetime-local"
              step={1}
              value={draft.at ?? ""}
              onChange={set("at")}
              aria-label="Exact time (IST)"
              title="Exact time (IST): matches that minute, or that second if seconds are set"
            />
            <Input value={draft.ip ?? ""} onChange={set("ip")} placeholder="IP address" />
            <Input value={draft.transactionId ?? ""} onChange={set("transactionId")} placeholder="Transaction ID" className="sm:col-span-2" />
          </div>
        ) : null}
      </form>

      {view === "reports" ? (
        <ReportsPanel filters={filters} canExport={canExport} />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="table-head">
                <tr>
                  {[
                    ["occurredAt", "Date & time (IST)"],
                    ["eventType", "Activity"],
                    ["actorName", "Performed by"],
                    ["employeeCode", "Employee"],
                    ["locationCode", "Location"],
                    ["result", "Status"],
                  ].map(([col, label]) => (
                    <th key={col} className="px-4 py-3">
                      <button type="button" onClick={() => toggleSort(col)} className="inline-flex items-center gap-1 uppercase hover:text-slate-800">
                        {label}
                        <ArrowDownUp className={cn("h-3 w-3", sort.col === col ? "text-brand-700" : "text-slate-300")} aria-hidden />
                        <span className="sr-only">{sort.col === col ? `sorted ${sort.dir}` : "sort"}</span>
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3">IP</th>
                  <th className="px-4 py-3">Transaction</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && !list
                  ? Array.from({ length: 8 }).map((_, i) => (
                      <tr key={i}>
                        {Array.from({ length: 8 }).map((__, j) => (
                          <td key={j} className="px-4 py-3">
                            <div className="h-4 animate-pulse rounded bg-slate-100" />
                          </td>
                        ))}
                      </tr>
                    ))
                  : null}
                {list?.rows.map((row) => (
                  <tr key={row.id} className={cn("cursor-pointer hover:bg-slate-50/80", loading && "opacity-60")} onClick={() => setOpenId(row.id)}>
                    <td className="table-cell font-mono text-xs tabular-nums">{formatIst(row.occurredAt)}</td>
                    <td className="table-cell max-w-[340px] whitespace-normal">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">{row.eventType}</span>
                      <span className="mt-0.5 line-clamp-1 block text-xs text-slate-500" title={row.description}>
                        {row.description}
                      </span>
                    </td>
                    <td className="table-cell text-xs">
                      {row.actorName ?? <span className="text-slate-400">System / public</span>}
                      {row.actorRole ? <span className="block text-[11px] text-slate-400">{row.actorRole}</span> : null}
                    </td>
                    <td className="table-cell text-xs">
                      {row.employeeId ? (
                        <Link href={`/dashboard/lifecycle/e-${row.employeeId}`} onClick={(e) => e.stopPropagation()} className="font-mono text-brand-700 hover:underline">
                          {row.employeeCode ?? `#${row.employeeId}`}
                        </Link>
                      ) : row.registrationId ? (
                        <Link href={`/dashboard/lifecycle/r-${row.registrationId}`} onClick={(e) => e.stopPropagation()} className="text-brand-700 hover:underline">
                          Reg #{row.registrationId}
                        </Link>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      {row.employeeName ? <span className="block max-w-[160px] truncate text-[11px] text-slate-500">{row.employeeName}</span> : null}
                    </td>
                    <td className="table-cell text-xs">{row.locationCode ?? "—"}</td>
                    <td className="table-cell">
                      <ResultBadge result={row.result} />
                    </td>
                    <td className="table-cell font-mono text-[11px]">{row.ip ?? "—"}</td>
                    <td className="table-cell font-mono text-[10px] text-slate-500">{row.transactionId}</td>
                  </tr>
                ))}
                {list && !list.rows.length ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                      No recorded activity matches these filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          {list ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-sm">
              <span className="text-slate-500">
                {list.total.toLocaleString("en-IN")} event(s) · page {list.page} of {list.totalPages}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button variant="outline" size="sm" disabled={page >= list.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <EventDrawer eventId={openId} onClose={() => setOpenId(null)} onOpenEvent={setOpenId} />
    </div>
  );
}

function ReportsPanel({ filters, canExport }: { filters: Filters; canExport: boolean }) {
  if (!canExport) {
    return (
      <div className="card p-6 text-sm text-slate-600">
        <Fingerprint className="mb-2 h-5 w-5 text-slate-400" />
        Exporting audit reports needs the <strong>Audit &amp; Activity Tracking → Export</strong> permission.
      </div>
    );
  }
  const query = qs(filters as Record<string, string>);
  const download = (key: string, title: string, format: string) =>
    auditedDownload(`/api/audit/reports?${qs({ report: key, format })}${query ? `&${query}` : ""}`, `export audit report “${title}” (${format.toUpperCase()})`);
  return (
    <div className="card divide-y divide-slate-100">
      <p className="px-4 py-3 text-xs text-slate-500">
        Reports use the filters above (date range, employee, user, location…). Every export is itself recorded in the export history with its filters and record count.
      </p>
      {REPORTS.map(([key, code, title]) => (
        <div key={key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-sm font-bold text-brand-700">{code}</span>
            <span className="text-sm font-medium text-slate-800">{title}</span>
          </div>
          <div className="flex gap-2">
            {(["xlsx", "pdf", "csv"] as const).map((f) => (
              <Button key={f} variant="outline" size="sm" onClick={() => download(key, title, f)}>
                <FileDown className="h-3.5 w-3.5" /> {f === "xlsx" ? "Excel" : f.toUpperCase()}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
