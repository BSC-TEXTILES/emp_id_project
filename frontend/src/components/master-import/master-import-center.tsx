"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  FileSpreadsheet,
  History,
  Landmark,
  Loader2,
  Pencil,
  RotateCcw,
  Search,
  ShieldCheck,
  SkipForward,
  Trash2,
  UploadCloud,
  UserPlus,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { AnimatedNumber } from "@/components/ui/animated-metrics";
import { SectionIdCardExportButton } from "@/components/masters/section-id-card-export";
import { api, fileNameFrom, formatDateTime, qs, saveBlob } from "@/lib/api-client";

type Change = { field: string; label: string; current: string; next: string; requiresApproval: boolean };
type Issue = { field: string; severity: "error" | "warning"; message: string };
type Row = {
  id: number;
  rowNumber: number;
  employeeCode: string | null;
  employeeId: number | null;
  category: "MATCHED" | "UNCHANGED" | "NEW" | "MISSING_ID" | "DUPLICATE" | "INVALID";
  missingBank: boolean;
  missingPf: boolean;
  missingEsi: boolean;
  needsApproval: boolean;
  values: Record<string, string>;
  overridden: string[];
  changes: Change[];
  issues: Issue[];
  decision: "PENDING" | "APPROVED" | "SKIPPED";
  applied: boolean;
  applyError: string | null;
  rolledBack: boolean;
  createdRegistrationId: number | null;
};
type Summary = Record<
  "totalRows" | "matchedRows" | "unchangedRows" | "newRows" | "missingIdRows" | "duplicateRows" | "missingBankRows" | "missingPfRows" | "missingEsiRows" | "invalidRows" | "approvalRows" | "appliedRows" | "failedRows",
  number
>;
type Detail = {
  import: {
    uid: string;
    fileName: string;
    status: "PREVIEW" | "COMMITTED" | "PARTIAL" | "ROLLED_BACK" | "DISCARDED" | "FAILED";
    createdAt: string;
    committedAt: string | null;
    rolledBackAt: string | null;
    rollbackReason: string | null;
    uploadedBy: string | null;
    committedBy: string | null;
    rolledBackBy: string | null;
    columnMap: { mapped: Record<string, string>; unmapped: string[] };
    summary: Summary;
  };
  tab: string;
  tabCounts: Record<string, number>;
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  fields: { key: string; label: string; group: string }[];
};
type HistoryRow = { uid: string; fileName: string; status: Detail["import"]["status"]; totalRows: number; matchedRows: number; newRows: number; invalidRows: number; duplicateRows: number; appliedRows: number; failedRows: number; createdAt: string; committedAt: string | null; rolledBackAt: string | null; uploadedBy: string | null; committedBy: string | null };

const TABS = [
  { key: "all", label: "All records" },
  { key: "matched", label: "Successfully matched" },
  { key: "missing", label: "Missing information" },
  { key: "duplicate", label: "Duplicate records" },
  { key: "invalid", label: "Invalid information" },
  { key: "new", label: "New employees" },
  { key: "approval", label: "Requires approval" },
] as const;

const CATEGORY: Record<Row["category"], { label: string; tone: "green" | "blue" | "amber" | "red" | "slate" }> = {
  MATCHED: { label: "Matched · changes", tone: "blue" },
  UNCHANGED: { label: "Matched · no change", tone: "green" },
  NEW: { label: "New employee", tone: "amber" },
  MISSING_ID: { label: "Missing Employee ID", tone: "red" },
  DUPLICATE: { label: "Duplicate", tone: "red" },
  INVALID: { label: "Invalid data", tone: "red" },
};

const STATUS_TONE: Record<Detail["import"]["status"], "green" | "amber" | "red" | "slate" | "blue"> = {
  PREVIEW: "blue",
  COMMITTED: "green",
  PARTIAL: "amber",
  ROLLED_BACK: "slate",
  DISCARDED: "slate",
  FAILED: "red",
};

type Perms = { canUpload: boolean; canCommit: boolean; canRollback: boolean };

export function MasterImportCenter(perms: Perms) {
  const [current, setCurrent] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      setHistory((await api<{ rows: HistoryRow[] }>("/api/master-import?pageSize=30")).rows);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, []);
  useEffect(() => void loadHistory(), [loadHistory]);

  async function downloadTemplate() {
    const res = await fetch("/api/master-import?template=1", { headers: { "x-requested-with": "bsc-hrms" } });
    if (!res.ok) return toast.error("Template could not be downloaded");
    saveBlob(await res.blob(), fileNameFrom(res, "employee-master-import-template.xlsx"));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Employee Master Data Import</h1>
          <p className="page-subtitle">Upload employee, bank, PF, ESI and salary details. Every row is matched by Employee ID and compared with the database before anything changes.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SectionIdCardExportButton size="md" variant="outline" />
          <Button variant="outline" onClick={() => void downloadTemplate()}><Download className="h-4 w-4" /> Excel template</Button>
        </div>
      </div>

      {current ? (
        <ImportReview uid={current} perms={perms} onBack={() => { setCurrent(null); void loadHistory(); }} />
      ) : (
        <>
          {perms.canUpload ? <UploadPanel onUploaded={(uid) => setCurrent(uid)} /> : null}
          <Card>
            <CardHeader title="Import history" description="Every uploaded file, who committed it and whether it was rolled back." />
            {!history ? <div className="space-y-2 p-4">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}</div> : null}
            {history && history.length === 0 ? <EmptyState icon={<History className="h-10 w-10" />} title="No imports yet" /> : null}
            {history && history.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {history.map((h) => (
                  <li key={h.uid}>
                    <button onClick={() => setCurrent(h.uid)} className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left text-sm hover:bg-slate-50">
                      <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-900">{h.fileName}</p>
                        <p className="text-xs text-slate-500">
                          {formatDateTime(h.createdAt)} by {h.uploadedBy ?? "—"} · {h.totalRows} rows · {h.matchedRows} matched · {h.newRows} new · {h.invalidRows + h.duplicateRows} with problems
                          {h.committedAt ? ` · ${h.appliedRows} applied by ${h.committedBy ?? "—"}` : ""}
                        </p>
                      </div>
                      <Badge tone={STATUS_TONE[h.status]}>{h.status.replace("_", " ").toLowerCase()}</Badge>
                      <ArrowRight className="h-4 w-4 text-slate-400" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- upload

function UploadPanel({ onUploaded }: { onUploaded: (uid: string) => void }) {
  const [stage, setStage] = useState<"idle" | "uploading" | "comparing">("idle");
  const [progress, setProgress] = useState(0);
  const [fileName, setFileName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setFileName(file.name);
    const form = new FormData();
    form.set("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/master-import");
    xhr.setRequestHeader("x-requested-with", "bsc-hrms");
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.upload.onload = () => setStage("comparing");
    xhr.onload = () => {
      let body: { import?: { uid: string }; error?: string } | null = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.import) onUploaded(body.import.uid);
      else {
        setError(body?.error ?? `Upload failed (${xhr.status})`);
        setStage("idle");
      }
    };
    xhr.onerror = () => {
      setError("Network error during upload");
      setStage("idle");
    };
    setStage("uploading");
    setProgress(0);
    xhr.send(form);
  }

  const steps = [
    { key: "uploading", label: "Uploading file" },
    { key: "comparing", label: "Matching Employee IDs and comparing with the database" },
  ];
  const at = steps.findIndex((s) => s.key === stage);

  return (
    <Card>
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (stage === "idle") upload(e.dataTransfer.files[0]); }}
        className={cn("m-4 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors", dragging ? "border-brand-500 bg-brand-50" : "border-slate-300")}
      >
        {stage === "idle" ? (
          <>
            <UploadCloud className={cn("h-10 w-10 text-slate-400 transition-transform duration-300", dragging && "-translate-y-1.5 text-brand-600")} />
            <p className="mt-3 text-sm font-medium text-slate-800">Drop an Excel (.xlsx) or CSV file here</p>
            <p className="mt-1 max-w-lg text-xs text-slate-500">Employee ID is required on every row. Blank cells never overwrite existing data. Nothing is saved until you review and commit.</p>
            <Button className="mt-4" onClick={() => inputRef.current?.click()}>Choose file</Button>
            <input ref={inputRef} type="file" hidden accept=".xlsx,.csv" onChange={(e) => upload(e.target.files?.[0])} />
          </>
        ) : (
          <div className="w-full max-w-md text-left">
            <p className="mb-4 truncate text-center text-sm font-medium text-slate-800">{fileName}</p>
            <ol className="space-y-3">
              {steps.map((s, i) => (
                <li key={s.key} className="flex items-center gap-3 text-sm">
                  {i < at ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : i === at ? <Loader2 className="h-5 w-5 animate-spin text-brand-700" /> : <span className="h-5 w-5 rounded-full border-2 border-slate-300" />}
                  <span className={cn(i <= at ? "text-slate-800" : "text-slate-400")}>{s.label}</span>
                </li>
              ))}
            </ol>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className={cn("h-full rounded-full bg-brand-600 transition-[width] duration-300", stage === "comparing" && "animate-pulse")} style={{ width: `${stage === "uploading" ? progress / 2 : 75}%` }} />
            </div>
          </div>
        )}
        {error ? <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      </div>
    </Card>
  );
}

// --------------------------------------------------------------------------- review

function ImportReview({ uid, perms, onBack }: { uid: string; perms: Perms; onBack: () => void }) {
  const [tab, setTab] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<Row | null>(null);
  const [confirm, setConfirm] = useState<"commit" | "rollback" | "discard" | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ kind: "commit" | "rollback"; text: string; conflicts?: string[] } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Detail>(`/api/master-import/${uid}${qs({ tab, page, pageSize: 50, search: search.trim() })}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [uid, tab, page, search]);
  useEffect(() => {
    const t = setTimeout(() => void load(), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  async function act(body: Record<string, unknown>, success?: string) {
    setBusy(true);
    try {
      const res = await api<Record<string, unknown>>(`/api/master-import/${uid}`, { body });
      if (success) toast.success(success);
      await load();
      return res;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function decide(ids: number[], decision: "APPROVED" | "SKIPPED" | "PENDING") {
    const res = await act({ action: "decide", rowIds: ids, decision }, decision === "APPROVED" ? `${ids.length} row(s) approved` : decision === "SKIPPED" ? `${ids.length} row(s) skipped` : undefined);
    if (res) setSelected(new Set());
  }

  async function commit() {
    const res = (await act({ action: "commit", confirm: true })) as { status: string; applied: number; failed: number } | null;
    setConfirm(null);
    if (res) setOutcome({ kind: "commit", text: `${res.applied} row(s) applied${res.failed ? `, ${res.failed} failed (see the rows marked “failed”)` : ""}.` });
  }

  async function rollback() {
    const res = (await act({ action: "rollback", reason })) as { restored: number; conflicts: string[] } | null;
    setConfirm(null);
    setReason("");
    if (res) setOutcome({ kind: "rollback", text: `${res.restored} row(s) restored to their previous values.`, conflicts: res.conflicts });
  }

  if (error && !data) return <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-slate-100" />;

  const imp = data.import;
  const s = imp.summary;
  const editable = imp.status === "PREVIEW";
  const approvedPending = s.approvalRows;

  const verification: { label: string; value: number; tone?: "red" | "amber" | "green"; tab?: string; icon?: React.ElementType }[] = [
    { label: "Total uploaded records", value: s.totalRows, tab: "all" },
    { label: "Successfully matched", value: s.matchedRows + s.unchangedRows, tone: "green", tab: "matched", icon: ShieldCheck },
    { label: "New employees", value: s.newRows, tone: "amber", tab: "new", icon: UserPlus },
    { label: "Missing Employee IDs", value: s.missingIdRows, tone: "red", tab: "missing" },
    { label: "Duplicate records", value: s.duplicateRows, tone: "red", tab: "duplicate", icon: Copy },
    { label: "Missing bank details", value: s.missingBankRows, tone: "amber", tab: "missing", icon: Landmark },
    { label: "Missing PF details", value: s.missingPfRows, tone: "amber", tab: "missing" },
    { label: "Missing ESI details", value: s.missingEsiRows, tone: "amber", tab: "missing" },
    { label: "Incorrect data", value: s.invalidRows, tone: "red", tab: "invalid", icon: XCircle },
  ];

  const allIds = data.rows.filter((r) => !r.applied).map((r) => r.id);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>← All imports</Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{imp.fileName}</p>
          <p className="text-xs text-slate-500">
            Uploaded {formatDateTime(imp.createdAt)} by {imp.uploadedBy ?? "—"}
            {imp.committedAt ? ` · committed ${formatDateTime(imp.committedAt)} by ${imp.committedBy ?? "—"}` : ""}
            {imp.rolledBackAt ? ` · rolled back ${formatDateTime(imp.rolledBackAt)} by ${imp.rolledBackBy ?? "—"} (${imp.rollbackReason})` : ""}
          </p>
        </div>
        <Badge tone={STATUS_TONE[imp.status]}>{imp.status.replace("_", " ").toLowerCase()}</Badge>
      </div>

      <Pipeline status={imp.status} pending={approvedPending} />

      {outcome ? (
        <div className={cn("animate-card-in rounded-xl border p-4 text-sm", outcome.kind === "commit" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-slate-200 bg-slate-50 text-slate-800")}>
          <p className="font-medium">{outcome.kind === "commit" ? "Import committed" : "Import rolled back"}</p>
          <p>{outcome.text}</p>
          {outcome.conflicts?.length ? (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-amber-800">
              {outcome.conflicts.slice(0, 20).map((c) => <li key={c}>{c}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}

      <section aria-label="Verification summary" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 sm:grid-cols-3 lg:grid-cols-5">
          {verification.map((v, i) => (
            <button
              key={v.label}
              onClick={() => { if (v.tab) { setTab(v.tab); setPage(1); } }}
              className="animate-card-in p-4 text-left transition-colors hover:bg-slate-50"
              style={{ animationDelay: `${i * 35}ms` }}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{v.label}</p>
              <p className={cn("mt-1 text-2xl font-bold", v.value && v.tone === "red" ? "text-red-700" : v.value && v.tone === "amber" ? "text-amber-700" : v.tone === "green" ? "text-emerald-700" : "text-slate-900")}>
                <AnimatedNumber value={v.value} />
              </p>
              {s.totalRows ? (
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={cn("h-full rounded-full transition-[width] duration-700 ease-out", v.tone === "red" ? "bg-red-500" : v.tone === "amber" ? "bg-amber-500" : v.tone === "green" ? "bg-emerald-500" : "bg-brand-500")}
                    style={{ width: `${(v.value / s.totalRows) * 100}%` }}
                  />
                </div>
              ) : null}
            </button>
          ))}
        </div>
        {imp.columnMap.unmapped.length ? (
          <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5 text-amber-600" />
            Columns not recognised and ignored: {imp.columnMap.unmapped.join(", ")}
          </p>
        ) : null}
      </section>

      <Card>
        <div className="flex gap-1 overflow-x-auto border-b border-slate-200 px-2" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => { setTab(t.key); setPage(1); setSelected(new Set()); }}
              className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors", tab === t.key ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800")}
            >
              {t.label} <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-xs text-slate-600">{data.tabCounts[t.key] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search Employee ID or name" className="pl-9" aria-label="Search rows" />
          </div>
          {editable && selected.size ? (
            <>
              <span className="text-xs text-slate-500">{selected.size} selected</span>
              {perms.canCommit ? <Button size="sm" variant="success" disabled={busy} onClick={() => void decide([...selected], "APPROVED")}><CheckCircle2 className="h-4 w-4" /> Approve</Button> : null}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void decide([...selected], "SKIPPED")}><SkipForward className="h-4 w-4" /> Skip</Button>
            </>
          ) : null}
        </div>

        {data.rows.length === 0 ? <EmptyState title="No rows in this tab" /> : null}
        <ul className="divide-y divide-slate-100">
          {editable && data.rows.length ? (
            <li className="flex items-center gap-3 bg-slate-50 px-4 py-2 text-xs text-slate-500">
              <input type="checkbox" aria-label="Select all rows on this page" checked={allIds.length > 0 && allIds.every((id) => selected.has(id))} onChange={(e) => setSelected(e.target.checked ? new Set(allIds) : new Set())} />
              Select all on this page
            </li>
          ) : null}
          {data.rows.map((r) => {
            const open = expanded.has(r.id);
            const cat = CATEGORY[r.category];
            return (
              <li key={r.id} className={cn("text-sm", r.applyError && "bg-red-50/40")}>
                <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                  {editable ? <input type="checkbox" aria-label={`Select row ${r.rowNumber}`} checked={selected.has(r.id)} onChange={(e) => setSelected((prev) => { const n = new Set(prev); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /> : null}
                  <button onClick={() => setExpanded((prev) => { const n = new Set(prev); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open}>
                    <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
                    <span className="w-10 shrink-0 text-xs tabular-nums text-slate-400">#{r.rowNumber}</span>
                    <span className="min-w-0">
                      <span className="font-medium text-slate-900">{r.employeeCode ?? "No Employee ID"}</span>
                      <span className="ml-2 text-slate-600">{r.values.fullName ?? ""}</span>
                      <span className="block text-xs text-slate-500">
                        {r.changes.length ? `${r.changes.length} change(s)` : r.category === "UNCHANGED" ? "Matches the database" : ""}
                        {r.issues.length ? ` · ${r.issues.filter((i) => i.severity === "error").length} error(s), ${r.issues.filter((i) => i.severity === "warning").length} warning(s)` : ""}
                      </span>
                    </span>
                  </button>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {r.missingBank ? <Badge tone="amber">No bank</Badge> : null}
                    {r.missingPf ? <Badge tone="amber">No PF</Badge> : null}
                    {r.missingEsi ? <Badge tone="amber">No ESI</Badge> : null}
                    <Badge tone={cat.tone}>{cat.label}</Badge>
                    {r.applied ? <Badge tone={r.rolledBack ? "slate" : "green"}>{r.rolledBack ? "rolled back" : r.createdRegistrationId ? "registration created" : "applied"}</Badge> : r.applyError ? <Badge tone="red">failed</Badge> : r.decision === "APPROVED" ? <Badge tone="green">approved</Badge> : r.decision === "SKIPPED" ? <Badge tone="slate">skipped</Badge> : r.needsApproval ? <Badge tone="amber">needs approval</Badge> : null}
                  </div>
                  {editable ? (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(r)} title="Correct fields"><Pencil className="h-4 w-4" /></Button>
                      {perms.canCommit && r.decision !== "APPROVED" && ["MATCHED", "NEW", "DUPLICATE"].includes(r.category) ? <Button size="sm" variant="ghost" className="text-emerald-700" disabled={busy} onClick={() => void decide([r.id], "APPROVED")} title="Approve"><CheckCircle2 className="h-4 w-4" /></Button> : null}
                      {r.decision !== "SKIPPED" ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void decide([r.id], "SKIPPED")} title="Skip"><SkipForward className="h-4 w-4" /></Button> : null}
                    </div>
                  ) : null}
                </div>
                {open ? (
                  <div className="animate-card-in space-y-3 px-4 pb-4 pl-14">
                    {r.applyError ? <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">Not applied: {r.applyError}</p> : null}
                    {r.issues.length ? (
                      <ul className="space-y-1">
                        {r.issues.map((i, k) => (
                          <li key={k} className={cn("flex items-start gap-2 text-xs", i.severity === "error" ? "text-red-700" : "text-amber-700")}>
                            {i.severity === "error" ? <XCircle className="mt-0.5 h-3.5 w-3.5" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5" />} {i.message}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {r.changes.length ? (
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="min-w-full text-xs">
                          <thead className="bg-slate-50 text-left text-slate-500">
                            <tr><th className="px-3 py-2">Field</th><th className="px-3 py-2">Current value (database)</th><th className="px-3 py-2">New value (file)</th></tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {r.changes.map((c) => (
                              <tr key={c.field}>
                                <td className="px-3 py-2 font-medium text-slate-700">{c.label}{c.requiresApproval ? <span className="ml-1 text-amber-600" title="Needs approval">●</span> : null}{r.overridden.includes(c.field) ? <span className="ml-1 text-brand-700">(corrected)</span> : null}</td>
                                <td className="px-3 py-2 text-slate-500 line-through decoration-red-300">{c.current}</td>
                                <td className="px-3 py-2 font-medium text-emerald-700">{c.next}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    {r.category === "NEW" ? <p className="text-xs text-slate-600">On commit, a pending registration is created with Employee ID {r.employeeCode}. It then follows the normal HR approval and ID card process.</p> : null}
                    {r.category === "MISSING_ID" ? <p className="text-xs text-slate-600">Rows are only matched by Employee ID, never by name. Use “Correct” to add the Employee ID after checking it manually.</p> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        {data.total > data.pageSize ? (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            <span>{(page - 1) * data.pageSize + 1}–{Math.min(page * data.pageSize, data.total)} of {data.total}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page * data.pageSize >= data.total} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        ) : null}
      </Card>

      {/* Commit / rollback bar */}
      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-overlay backdrop-blur">
        {editable ? (
          <>
            <p className="flex-1 text-sm text-slate-700">
              {approvedPending ? <span className="text-amber-700">{approvedPending} row(s) still need a decision. </span> : null}
              Only <strong>approved</strong> rows are applied. Everything else is left untouched.
            </p>
            <Button variant="ghost" onClick={() => setConfirm("discard")}><Trash2 className="h-4 w-4" /> Discard</Button>
            {perms.canCommit ? <Button onClick={() => setConfirm("commit")} disabled={busy}><ShieldCheck className="h-4 w-4" /> Commit approved rows</Button> : <span className="text-xs text-slate-500">An approver must commit this import.</span>}
          </>
        ) : (
          <>
            <p className="flex-1 text-sm text-slate-700">{s.appliedRows} row(s) applied{s.failedRows ? `, ${s.failedRows} failed` : ""}.</p>
            {perms.canRollback && (imp.status === "COMMITTED" || imp.status === "PARTIAL") ? <Button variant="danger" onClick={() => setConfirm("rollback")}><RotateCcw className="h-4 w-4" /> Roll back</Button> : null}
          </>
        )}
      </div>

      <ConfirmDialog open={confirm === "commit"} onOpenChange={(o) => !o && setConfirm(null)} tone="primary" title="Commit approved rows?" description="Approved changes are written to employee, bank, PF, ESI and salary records. Previous values are kept so this import can be rolled back." confirmLabel="Commit" loading={busy} onConfirm={() => void commit()} />
      <ConfirmDialog open={confirm === "discard"} onOpenChange={(o) => !o && setConfirm(null)} title="Discard this import?" description="Nothing has been written to employee records. The file stays in the history as discarded." confirmLabel="Discard" loading={busy} onConfirm={() => void act({ action: "discard" }, "Import discarded").then(() => setConfirm(null))} />
      <ConfirmDialog open={confirm === "rollback"} onOpenChange={(o) => !o && setConfirm(null)} title="Roll back this import?" description="Restores every value this import changed. Values someone edited after the import are kept and listed as conflicts. Registrations still pending are withdrawn." confirmLabel="Roll back" loading={busy} onConfirm={() => reason.trim() ? void rollback() : toast.error("Enter a reason")}>
        <div className="mt-3"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required, kept in the audit log)" maxLength={255} /></div>
      </ConfirmDialog>

      {editing ? <CorrectDialog row={editing} fields={data.fields} onClose={() => setEditing(null)} onSave={async (values) => { const res = await act({ action: "correct", rowId: editing.id, values }, "Row re-checked"); if (res) setEditing(null); }} busy={busy} /> : null}
    </div>
  );
}

function Pipeline({ status, pending }: { status: Detail["import"]["status"]; pending: number }) {
  const steps = ["Uploaded", "Compared", "Reviewed", "Committed"];
  const reached = status === "PREVIEW" ? (pending ? 2 : 3) : status === "DISCARDED" ? 2 : 4;
  return (
    <ol className="flex items-center gap-2 overflow-x-auto text-xs" aria-label="Import progress">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span className={cn("flex h-6 items-center gap-1.5 rounded-full px-2.5 font-medium transition-colors duration-500", i < reached ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500")}>
            {i < reached ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
            {i === 3 && status === "ROLLED_BACK" ? "Rolled back" : i === 3 && status === "DISCARDED" ? "Discarded" : s}
          </span>
          {i < steps.length - 1 ? <span className={cn("h-px w-6 transition-colors duration-500", i < reached - 1 ? "bg-emerald-400" : "bg-slate-200")} /> : null}
        </li>
      ))}
    </ol>
  );
}

function CorrectDialog({ row, fields, onClose, onSave, busy }: { row: Row; fields: Detail["fields"]; onClose: () => void; onSave: (v: Record<string, string>) => Promise<void>; busy: boolean }) {
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...row.values }));
  const errors = new Map(row.issues.map((i) => [i.field, i]));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const changed: Record<string, string> = {};
    for (const f of fields) if ((values[f.key] ?? "") !== (row.values[f.key] ?? "")) changed[f.key] = values[f.key] ?? "";
    if (!Object.keys(changed).length) return onClose();
    void onSave(changed);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Correct row ${row.rowNumber}`} description="Corrected values are re-validated and compared with the database again. The original file is not changed." className="max-w-3xl">
        <form onSubmit={submit} className="space-y-4">
          {["personal", "job", "bank", "pf", "esi", "salary"].map((group) => (
            <fieldset key={group}>
              <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{{ personal: "Personal", job: "Job", bank: "Bank", pf: "PF", esi: "ESI", salary: "Salary" }[group]}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {fields.filter((f) => f.group === group).map((f) => (
                  <Field key={f.key} label={f.label} error={errors.get(f.key)?.severity === "error" ? errors.get(f.key)?.message : undefined} hint={f.key === "bankAccountNumber" && values[f.key]?.includes("•") ? "Masked; type the full number to replace it" : undefined}>
                    <Input value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
                  </Field>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={busy}>Re-check row</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
