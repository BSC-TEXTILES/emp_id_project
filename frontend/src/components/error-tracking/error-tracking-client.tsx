"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Bug,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  FlaskConical,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { AnimatedNumber } from "@/components/ui/animated-metrics";
import { cn } from "@/lib/utils";

type ErrorRow = {
  id: number;
  errorCode: string;
  title: string;
  description: string | null;
  message: string;
  category: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  moduleName: string;
  routePath: string | null;
  apiEndpoint: string | null;
  fileName: string | null;
  lineNumber: number | null;
  locationName: string | null;
  browserInfo: string | null;
  correlationId: string | null;
  stackTrace: string | null;
  occurrences: number;
  affectedUsersCount: number;
  firstOccurrenceAt: string;
  lastOccurrenceAt: string;
  status: string;
  assignedToId: number | null;
  assignedToName: string | null;
  investigationNotes: string | null;
  resolutionDetails: string | null;
  aiSuggestion: string | null;
  events?: Array<{
    id: number;
    actorName: string | null;
    action: string;
    fromStatus: string | null;
    toStatus: string | null;
    note: string | null;
    createdAt: string;
  }>;
};

type Summary = {
  total: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  resolved: number;
  pending: number;
  repeated: number;
};

type Assignee = { id: number; name: string; email: string };

const fmtDt = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
};

const SEV_STYLE: Record<string, string> = {
  CRITICAL: "bg-rose-100 text-rose-800 border-rose-200",
  HIGH: "bg-orange-100 text-orange-800 border-orange-200",
  MEDIUM: "bg-amber-100 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
};

const STATUS_STYLE: Record<string, string> = {
  NEW: "bg-rose-100 text-rose-800",
  INVESTIGATING: "bg-blue-100 text-blue-800",
  IN_PROGRESS: "bg-indigo-100 text-indigo-800",
  FIXED: "bg-emerald-100 text-emerald-800",
  VERIFIED: "bg-teal-100 text-teal-800",
  CLOSED: "bg-slate-200 text-slate-700",
  REOPENED: "bg-amber-100 text-amber-800",
};

export function ErrorTrackingClient({ canManage }: { canManage: boolean }) {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<Summary>({
    total: 0,
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    resolved: 0,
    pending: 0,
    repeated: 0,
  });
  const [byModule, setByModule] = useState<Array<{ moduleName: string; count: number }>>([]);
  const [byLocation, setByLocation] = useState<Array<{ locationName: string; count: number }>>([]);
  const [performance, setPerformance] = useState<Array<{ moduleName: string; samples: number; avgMs: number; maxMs: number }>>([]);
  const [errors, setErrors] = useState<ErrorRow[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);

  // Filters
  const [q, setQ] = useState("");
  const [severity, setSeverity] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [moduleFilter, setModuleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  // Detail Modal
  const [selected, setSelected] = useState<ErrorRow | null>(null);
  const [editStatus, setEditStatus] = useState("");
  const [editSeverity, setEditSeverity] = useState("");
  const [editAssignee, setEditAssignee] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editResolution, setEditResolution] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (severity !== "ALL") sp.set("severity", severity);
      if (category !== "ALL") sp.set("category", category);
      if (moduleFilter !== "ALL") sp.set("module", moduleFilter);
      if (statusFilter !== "ALL") sp.set("status", statusFilter);
      if (from) sp.set("from", from);
      if (to) sp.set("to", to);

      const res = await fetch(`/api/error-tracking?${sp.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load error tracking");
      setSummary(data.summary);
      setByModule(data.byModule ?? []);
      setByLocation(data.byLocation ?? []);
      setPerformance(data.performance ?? []);
      setErrors(data.errors ?? []);
      setAssignees(data.assignees ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load errors");
    } finally {
      setLoading(false);
    }
  }, [q, severity, category, moduleFilter, statusFilter, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  async function openDetail(row: ErrorRow) {
    setSelected(row);
    setEditStatus(row.status);
    setEditSeverity(row.severity);
    setEditAssignee(row.assignedToId ? String(row.assignedToId) : "");
    setEditNotes(row.investigationNotes ?? "");
    setEditResolution(row.resolutionDetails ?? "");
    try {
      const res = await fetch(`/api/error-tracking?id=${row.id}`);
      const data = await res.json();
      if (res.ok && data.error) setSelected(data.error);
    } catch {
      // ignore
    }
  }

  async function saveUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      const res = await fetch("/api/error-tracking", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({
          id: selected.id,
          status: editStatus,
          severity: editSeverity,
          assignedToId: editAssignee ? Number(editAssignee) : null,
          investigationNotes: editNotes,
          resolutionDetails: editResolution,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      toast.success(`Updated ${selected.errorCode}`);
      setSelected(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  async function generateTestError() {
    try {
      const res = await fetch("/api/error-tracking", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({ action: "generate_test" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate test error");
      toast.success(`Test error logged: ${data.recorded?.errorCode ?? "OK"} (${data.recorded?.occurrences ?? 1}x)`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Test error failed");
    }
  }

  return (
    <div className="space-y-5">
      {/* 8 Summary KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        {[
          { label: "Total Errors", value: summary.total, icon: Bug, tone: "bg-slate-50 border-slate-200 text-slate-900" },
          { label: "Critical", value: summary.critical, icon: AlertOctagon, tone: "bg-rose-50 border-rose-200 text-rose-800" },
          { label: "High", value: summary.high, icon: ShieldAlert, tone: "bg-orange-50 border-orange-200 text-orange-800" },
          { label: "Medium", value: summary.medium, icon: AlertTriangle, tone: "bg-amber-50 border-amber-200 text-amber-800" },
          { label: "Low", value: summary.low, icon: Activity, tone: "bg-slate-50 border-slate-200 text-slate-700" },
          { label: "Resolved", value: summary.resolved, icon: CheckCircle2, tone: "bg-emerald-50 border-emerald-200 text-emerald-800" },
          { label: "Pending", value: summary.pending, icon: Clock, tone: "bg-blue-50 border-blue-200 text-blue-800" },
          { label: "Repeated", value: summary.repeated, icon: RefreshCw, tone: "bg-indigo-50 border-indigo-200 text-indigo-800" },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className={cn("animate-card-in rounded-xl border p-3.5 shadow-2xs transition hover:-translate-y-0.5 hover:shadow-sm", kpi.tone)}>
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span>{kpi.label}</span>
                <Icon className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1.5 text-xl font-bold">
                {loading ? "—" : <AnimatedNumber value={kpi.value} />}
              </div>
            </div>
          );
        })}
      </div>

      {/* Breakdown & Performance Panels */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">Errors by Module</h3>
          {byModule.length === 0 ? (
            <p className="text-xs text-slate-400">No errors recorded.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {byModule.slice(0, 6).map((m) => (
                <div key={m.moduleName} className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5">
                  <span className="font-medium text-slate-800">{m.moduleName}</span>
                  <span className="font-mono font-bold text-slate-900">{m.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-4 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">Errors by Location</h3>
          {byLocation.length === 0 ? (
            <p className="text-xs text-slate-400">No location-scoped errors.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {byLocation.slice(0, 6).map((l) => (
                <div key={l.locationName} className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5">
                  <span className="font-medium text-slate-800">{l.locationName}</span>
                  <span className="font-mono font-bold text-slate-900">{l.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-4 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">Slow Modules (&gt;800ms API / &gt;3s Page)</h3>
          {performance.length === 0 ? (
            <p className="text-xs text-slate-400">All measured modules are fast.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {performance.slice(0, 6).map((p) => (
                <div key={p.moduleName} className="flex items-center justify-between rounded bg-amber-50/70 px-2.5 py-1.5">
                  <span className="font-medium text-slate-800">{p.moduleName} ({p.samples})</span>
                  <span className="font-mono font-bold text-amber-800">avg {p.avgMs}ms · max {p.maxMs}ms</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Filters & Export Toolbar */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search Error ID, title, route..."
                className="h-9 w-56 pl-8 text-xs"
              />
            </div>
            <Select value={severity} onChange={(e) => setSeverity(e.target.value)} className="h-9 w-32 text-xs">
              <option value="ALL">All Severity</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </Select>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 w-36 text-xs">
              <option value="ALL">All Categories</option>
              <option value="API">API</option>
              <option value="DATABASE">DATABASE</option>
              <option value="FRONTEND">FRONTEND</option>
              <option value="REACT">REACT</option>
              <option value="IMAGE">IMAGE</option>
              <option value="AUTH">AUTH</option>
              <option value="SYNC">SYNC</option>
              <option value="UPLOAD">UPLOAD</option>
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 w-36 text-xs">
              <option value="ALL">All Statuses</option>
              <option value="NEW">NEW</option>
              <option value="INVESTIGATING">INVESTIGATING</option>
              <option value="IN_PROGRESS">IN_PROGRESS</option>
              <option value="FIXED">FIXED</option>
              <option value="VERIFIED">VERIFIED</option>
              <option value="CLOSED">CLOSED</option>
              <option value="REOPENED">REOPENED</option>
            </Select>
            <Select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className="h-9 w-36 text-xs">
              <option value="ALL">All Modules</option>
              {byModule.map((m) => (
                <option key={m.moduleName} value={m.moduleName}>{m.moduleName}</option>
              ))}
            </Select>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-36 text-xs" />
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-36 text-xs" />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <Button size="sm" variant="outline" onClick={() => void generateTestError()}>
                <FlaskConical className="mr-1.5 h-3.5 w-3.5" /> Test Error Detection
              </Button>
            )}
            <a
              href="/api/error-tracking/export?format=xlsx"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </a>
            <a
              href="/api/error-tracking/export?format=pdf"
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              <FileText className="h-3.5 w-3.5" /> PDF
            </a>
          </div>
        </div>

        {/* Error Table */}
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Error ID</th>
                <th className="px-3 py-2.5">Severity</th>
                <th className="px-3 py-2.5">Category</th>
                <th className="px-3 py-2.5">Module</th>
                <th className="px-3 py-2.5">Title &amp; Endpoint</th>
                <th className="px-3 py-2.5 text-center">Hits</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Last Seen</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-brand-600" /> Loading error logs...
                  </td>
                </tr>
              ) : errors.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No errors matching the selected filters.
                  </td>
                </tr>
              ) : (
                errors.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-mono font-bold text-brand-700">{row.errorCode}</td>
                    <td className="px-3 py-2.5">
                      <span className={cn("rounded border px-2 py-0.5 text-[10px] font-bold", SEV_STYLE[row.severity])}>
                        {row.severity}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-medium">{row.category}</td>
                    <td className="px-3 py-2.5">{row.moduleName}</td>
                    <td className="px-3 py-2.5 max-w-xs">
                      <div className="truncate font-semibold text-slate-900">{row.title}</div>
                      <div className="truncate text-[11px] text-slate-500">{row.apiEndpoint || row.routePath || "—"}</div>
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono font-bold">{row.occurrences}</td>
                    <td className="px-3 py-2.5">
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", STATUS_STYLE[row.status] ?? "bg-slate-100")}>
                        {row.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">{fmtDt(row.lastOccurrenceAt)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <Button size="sm" variant="outline" onClick={() => void openDetail(row)}>
                        <Eye className="mr-1 h-3.5 w-3.5" /> Inspect
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Error Detail & Resolution Modal */}
      <Dialog open={Boolean(selected)} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          {selected && (
            <form onSubmit={saveUpdate} className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <span className="font-mono text-sm font-bold text-brand-700">{selected.errorCode}</span>
                  <h3 className="text-base font-bold text-slate-900">{selected.title}</h3>
                </div>
                <span className={cn("rounded border px-2.5 py-1 text-xs font-bold", SEV_STYLE[selected.severity])}>
                  {selected.severity} · {selected.occurrences}x
                </span>
              </div>

              <div className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
                <div><span className="text-slate-500">Module:</span> <b>{selected.moduleName}</b></div>
                <div><span className="text-slate-500">Category:</span> <b>{selected.category}</b></div>
                <div><span className="text-slate-500">Endpoint / Route:</span> <span className="font-mono">{selected.apiEndpoint || selected.routePath || "—"}</span></div>
                <div><span className="text-slate-500">Correlation ID:</span> <span className="font-mono">{selected.correlationId || "—"}</span></div>
                <div><span className="text-slate-500">First Seen:</span> {fmtDt(selected.firstOccurrenceAt)}</div>
                <div><span className="text-slate-500">Last Seen:</span> {fmtDt(selected.lastOccurrenceAt)}</div>
              </div>

              <div>
                <p className="font-semibold text-slate-700">Sanitized Error Message</p>
                <pre className="mt-1 whitespace-pre-wrap rounded-lg border border-slate-200 bg-raw-slate-900 p-3 font-mono text-[11px] text-raw-rose-200">
                  {selected.message}
                </pre>
              </div>

              {selected.stackTrace && (
                <div>
                  <p className="font-semibold text-slate-700">Stack Trace</p>
                  <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-raw-slate-950 p-3 font-mono text-[11px] text-raw-slate-300">
                    {selected.stackTrace}
                  </pre>
                </div>
              )}

              {selected.aiSuggestion && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3">
                  <p className="font-bold text-blue-900">Automated Resolution Assistance</p>
                  <pre className="mt-1 whitespace-pre-wrap font-sans text-xs text-blue-900">{selected.aiSuggestion}</pre>
                </div>
              )}

              {canManage && (
                <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-3">
                  <div>
                    <label className="font-semibold">Status</label>
                    <Select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} className="mt-1 h-9 text-xs">
                      <option value="NEW">NEW</option>
                      <option value="INVESTIGATING">INVESTIGATING</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="FIXED">FIXED</option>
                      <option value="VERIFIED">VERIFIED</option>
                      <option value="CLOSED">CLOSED</option>
                      <option value="REOPENED">REOPENED</option>
                    </Select>
                  </div>
                  <div>
                    <label className="font-semibold">Severity</label>
                    <Select value={editSeverity} onChange={(e) => setEditSeverity(e.target.value)} className="mt-1 h-9 text-xs">
                      <option value="CRITICAL">CRITICAL</option>
                      <option value="HIGH">HIGH</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="LOW">LOW</option>
                    </Select>
                  </div>
                  <div>
                    <label className="font-semibold">Assign To</label>
                    <Select value={editAssignee} onChange={(e) => setEditAssignee(e.target.value)} className="mt-1 h-9 text-xs">
                      <option value="">Unassigned</option>
                      {assignees.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </Select>
                  </div>
                </div>
              )}

              {canManage && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="font-semibold">Investigation Notes</label>
                    <textarea
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      rows={2}
                      className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-semibold">Resolution Details</label>
                    <textarea
                      value={editResolution}
                      onChange={(e) => setEditResolution(e.target.value)}
                      rows={2}
                      className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
                    />
                  </div>
                </div>
              )}

              {selected.events && selected.events.length > 0 && (
                <div>
                  <p className="font-semibold text-slate-700">History Timeline</p>
                  <div className="mt-1 max-h-32 divide-y divide-slate-100 overflow-y-auto rounded border border-slate-200">
                    {selected.events.map((ev) => (
                      <div key={ev.id} className="flex justify-between px-3 py-1.5 text-[11px]">
                        <span><b>{ev.actorName || "System"}</b> · {ev.action} {ev.toStatus ? `→ ${ev.toStatus}` : ""} {ev.note ? `(${ev.note})` : ""}</span>
                        <span className="text-slate-400">{fmtDt(ev.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setSelected(null)}>Close</Button>
                {canManage && (
                  <Button type="submit" size="sm" disabled={saving}>{saving ? "Saving..." : "Save Resolution"}</Button>
                )}
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
