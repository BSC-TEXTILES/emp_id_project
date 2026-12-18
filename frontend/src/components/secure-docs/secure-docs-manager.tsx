"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  Mail,
  MailWarning,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  ShieldOff,
  Upload,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, EmptyState } from "@/components/ui/card";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { AnimatedNumber, ProgressRing } from "@/components/ui/animated-metrics";
import { EmployeePicker, type PickedEmployee } from "@/components/employees/employee-picker";
import { api, formatBytes, formatDateTime, formatDuration, qs } from "@/lib/api-client";
import { SecureViewer } from "./secure-viewer";
import { ACCESS_OPTIONS, ACTION_LABEL, CATEGORY_LABEL } from "./labels";

type DocRow = {
  uid: string;
  title: string;
  category: string;
  periodLabel: string | null;
  kind: "PDF" | "SHEET" | "IMAGE";
  size: number;
  fileName: string;
  createdAt: string;
  archivedAt: string | null;
  uploadedByName: string | null;
  shareCount: number;
  activeShares: number;
  views: number;
};

type ListResponse = {
  rows: DocRow[];
  total: number;
  page: number;
  pageSize: number;
  stats: { documents: number; shares: number; activeShares: number; viewedShares: number; views: number; deniedLast30Days: number | null };
};

type ShareRow = {
  uid: string;
  accessLevel: "VIEW_ONLY" | "VIEW_DOWNLOAD" | "VIEW_DOWNLOAD_PRINT";
  message: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  sharedAt: string;
  viewCount: number;
  totalViewSeconds: number;
  firstViewedAt: string | null;
  lastViewedAt: string | null;
  employeeId: number;
  employeeCode: string;
  fullName: string;
  sharedByName: string | null;
  revokedByName: string | null;
  emailStatus: string | null;
  emailError: string | null;
};

type LogRow = { id: number; action: string; result: "SUCCESS" | "DENIED"; detail: string | null; durationSeconds: number | null; createdAt: string; ip?: string; userName: string | null; employeeCode: string | null; employeeName: string | null; documentTitle?: string };

type Detail = { document: DocRow & { description: string | null; uploadedByName: string | null }; shares: ShareRow[]; logs: LogRow[] };

type Perms = { canUpload: boolean; canShare: boolean; canArchive: boolean; canManage: boolean; canDownload: boolean; canPrint: boolean };

export function SecureDocsManager(perms: Perms) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [detailUid, setDetailUid] = useState<string | null>(null);
  const [viewUid, setViewUid] = useState<string | null>(null);
  const [tab, setTab] = useState<"documents" | "log">("documents");

  const url = useMemo(() => `/api/secure-docs${qs({ search: search.trim(), category, page, pageSize: 20 })}`, [search, category, page]);
  const load = useCallback(async () => {
    try {
      setData(await api<ListResponse>(url));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [url]);

  useEffect(() => {
    const t = setTimeout(() => void load(), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const s = data?.stats;
  const viewedPct = s && s.shares ? (s.viewedShares / s.shares) * 100 : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Secure Document Sharing</h1>
          <p className="page-subtitle">Share payslips and confidential documents with individual employees. Each recipient sees only their own documents.</p>
        </div>
        {perms.canUpload ? (
          <Button onClick={() => setUploadOpen(true)}>
            <Upload className="h-4 w-4" /> Upload &amp; share
          </Button>
        ) : null}
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Sharing summary">
        <Kpi label="Documents" value={s?.documents} hint="active, not archived" />
        <Kpi label="Active shares" value={s?.activeShares} hint={s ? `${s.shares} shares in total` : undefined} />
        <div className="animate-card-in flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <ProgressRing percent={viewedPct} size={58} label="" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Opened by recipient</p>
            <p className="text-sm text-slate-700">
              {s ? (
                <>
                  <AnimatedNumber value={s.viewedShares} /> of {s.shares} shares · <AnimatedNumber value={s.views} /> views
                </>
              ) : (
                "—"
              )}
            </p>
          </div>
        </div>
        {s?.deniedLast30Days != null ? (
          <Kpi label="Blocked access attempts" value={s.deniedLast30Days} hint="last 30 days" tone={s.deniedLast30Days > 0 ? "red" : "slate"} onClick={() => setTab("log")} />
        ) : (
          <Kpi label="Total views" value={s?.views} hint="by recipients" />
        )}
      </section>

      {perms.canManage ? (
        <div className="flex gap-1 border-b border-slate-200" role="tablist">
          {(["documents", "log"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-medium", tab === t ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800")}>
              {t === "documents" ? "Documents" : "Access log"}
            </button>
          ))}
        </div>
      ) : null}

      {tab === "log" && perms.canManage ? (
        <AccessLog />
      ) : (
        <Card>
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4">
            <div className="relative min-w-[14rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search title, file, employee name or ID" className="pl-9" aria-label="Search documents" />
            </div>
            <Select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} aria-label="Category" className="w-auto">
              <option value="">All categories</option>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </div>
          {error ? <p className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
          {!data && !error ? (
            <div className="space-y-2 p-4">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}</div>
          ) : null}
          {data && data.rows.length === 0 ? (
            <EmptyState icon={<FileText className="h-10 w-10" />} title="No documents" description={search || category ? "Nothing matches these filters." : "Upload a payslip or document and share it with employees."} />
          ) : null}
          {data && data.rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Document</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5">Recipients</th>
                    <th className="px-4 py-2.5">Views</th>
                    <th className="px-4 py-2.5">Uploaded</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.rows.map((d) => (
                    <tr key={d.uid} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{d.title}</p>
                        <p className="text-xs text-slate-500">{d.fileName} · {formatBytes(d.size)}{d.periodLabel ? ` · ${d.periodLabel}` : ""}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{CATEGORY_LABEL[d.category] ?? d.category}</td>
                      <td className="px-4 py-3">
                        <span className="tabular-nums text-slate-800">{d.activeShares}</span>
                        <span className="text-xs text-slate-500"> active / {d.shareCount}</span>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-700">{d.views}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(d.createdAt)}<br />{d.uploadedByName ?? "—"}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setViewUid(d.uid)} title="Open in secure viewer">
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setDetailUid(d.uid)}>
                            Manage
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {data && data.total > data.pageSize ? (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
              <span>{(page - 1) * data.pageSize + 1}–{Math.min(page * data.pageSize, data.total)} of {data.total}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                <Button size="sm" variant="outline" disabled={page * data.pageSize >= data.total} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          ) : null}
        </Card>
      )}

      {uploadOpen ? <UploadDialog perms={perms} onClose={() => setUploadOpen(false)} onDone={() => { setUploadOpen(false); void load(); }} /> : null}
      {detailUid ? <DetailPanel uid={detailUid} perms={perms} onClose={() => { setDetailUid(null); void load(); }} onView={() => setViewUid(detailUid)} /> : null}
      {viewUid ? <SecureViewer document={viewUid} onClose={() => setViewUid(null)} /> : null}
    </div>
  );
}

function Kpi({ label, value, hint, tone = "slate", onClick }: { label: string; value: number | undefined; hint?: string; tone?: "slate" | "red"; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className={cn("animate-card-in rounded-xl border bg-white p-4 text-left shadow-sm", tone === "red" ? "border-red-200" : "border-slate-200", onClick && "transition-colors hover:border-brand-300")}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={cn("mt-1 text-2xl font-bold", tone === "red" ? "text-red-700" : "text-slate-900")}>{value == null ? "—" : <AnimatedNumber value={value} />}</p>
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </Tag>
  );
}

// --------------------------------------------------------------------------- recipients

function RecipientPicker({ value, onChange }: { value: PickedEmployee[]; onChange: (v: PickedEmployee[]) => void }) {
  const [key, setKey] = useState(0);
  return (
    <div>
      <EmployeePicker
        key={key}
        label="Recipients"
        placeholder="Search employee by name, ID or mobile and select to add"
        onSelect={(emp) => {
          if (emp && !value.some((v) => v.id === emp.id)) onChange([...value, emp]);
          setKey((k) => k + 1);
        }}
      />
      {value.length ? (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {value.map((e) => (
            <li key={e.id} className="animate-card-in inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-3 pr-1 text-xs text-brand-800 ring-1 ring-brand-200">
              {e.fullName} · {e.employeeCode}
              <button type="button" onClick={() => onChange(value.filter((v) => v.id !== e.id))} className="rounded-full p-0.5 hover:bg-brand-100" aria-label={`Remove ${e.fullName}`}>
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ShareFields({ state, set, perms }: { state: ShareState; set: (p: Partial<ShareState>) => void; perms: Perms }) {
  return (
    <>
      <RecipientPicker value={state.recipients} onChange={(recipients) => set({ recipients })} />
      <fieldset>
        <legend className="field-label">Access for recipients</legend>
        <div className="grid gap-2">
          {ACCESS_OPTIONS.map((o) => {
            const allowed = o.value === "VIEW_ONLY" || (o.value === "VIEW_DOWNLOAD" ? perms.canDownload : perms.canDownload && perms.canPrint);
            return (
              <label key={o.value} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors", state.accessLevel === o.value ? "border-brand-400 bg-brand-50" : "border-slate-200", !allowed && "cursor-not-allowed opacity-50")}>
                <input type="radio" name="accessLevel" value={o.value} checked={state.accessLevel === o.value} disabled={!allowed} onChange={() => set({ accessLevel: o.value })} className="mt-0.5" />
                <span>
                  <span className="font-medium text-slate-800">{o.label}</span>
                  <span className="block text-xs text-slate-500">{allowed ? o.hint : "You do not hold this permission yourself"}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Access expires">
          <Input type="datetime-local" value={state.expiresAt} onChange={(e) => set({ expiresAt: e.target.value })} min={new Date(Date.now() + 60_000).toISOString().slice(0, 16)} />
        </Field>
        <label className="mt-6 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={state.notifyEmail} onChange={(e) => set({ notifyEmail: e.target.checked })} />
          Email each recipient a secure link
        </label>
      </div>
      <Field label="Message to recipients">
        <Textarea rows={2} maxLength={1000} value={state.message} onChange={(e) => set({ message: e.target.value })} placeholder="e.g. Your payslip for November 2026" />
      </Field>
    </>
  );
}

type ShareState = { recipients: PickedEmployee[]; accessLevel: "VIEW_ONLY" | "VIEW_DOWNLOAD" | "VIEW_DOWNLOAD_PRINT"; expiresAt: string; notifyEmail: boolean; message: string };
const emptyShare: ShareState = { recipients: [], accessLevel: "VIEW_ONLY", expiresAt: "", notifyEmail: true, message: "" };

function sharePayload(s: ShareState) {
  return {
    employeeIds: s.recipients.map((r) => r.id),
    accessLevel: s.accessLevel,
    expiresAt: s.expiresAt ? new Date(s.expiresAt).toISOString() : null,
    notifyEmail: s.notifyEmail,
    message: s.message.trim() || null,
  };
}

// --------------------------------------------------------------------------- upload

function UploadDialog({ perms, onClose, onDone }: { perms: Perms; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("PAYSLIP");
  const [period, setPeriod] = useState("");
  const [description, setDescription] = useState("");
  const [share, setShare] = useState<ShareState>(emptyShare);
  const [progress, setProgress] = useState<number | null>(null);
  const [stage, setStage] = useState<"form" | "uploading" | "processing" | "done">("form");
  const [result, setResult] = useState<{ shares: { employeeId: number; emailQueued: boolean; hasLogin: boolean }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function pick(f: File | null | undefined) {
    if (!f) return;
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setError("Choose a file");
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("title", title);
    form.set("category", category);
    if (period) form.set("periodLabel", period);
    if (description) form.set("description", description);
    if (perms.canShare && share.recipients.length) {
      const p = sharePayload(share);
      form.set("employeeIds", JSON.stringify(p.employeeIds));
      form.set("accessLevel", p.accessLevel);
      if (p.expiresAt) form.set("expiresAt", p.expiresAt);
      form.set("notifyEmail", String(p.notifyEmail));
      if (p.message) form.set("message", p.message);
    }
    // XMLHttpRequest gives real upload progress (fetch does not).
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/secure-docs");
    xhr.setRequestHeader("x-requested-with", "bsc-hrms");
    xhr.upload.onprogress = (ev) => ev.lengthComputable && setProgress(Math.round((ev.loaded / ev.total) * 100));
    xhr.upload.onload = () => setStage("processing");
    xhr.onload = () => {
      const body = (() => {
        try {
          return JSON.parse(xhr.responseText);
        } catch {
          return null;
        }
      })();
      if (xhr.status >= 200 && xhr.status < 300) {
        setResult({ shares: body?.shares ?? [] });
        setStage("done");
        toast.success(body?.shares?.length ? `Shared with ${body.shares.length} employee(s)` : "Document uploaded");
      } else {
        setStage("form");
        setProgress(null);
        setError(body?.error ?? `Upload failed (${xhr.status})`);
      }
    };
    xhr.onerror = () => {
      setStage("form");
      setError("Network error during upload");
    };
    setStage("uploading");
    setProgress(0);
    xhr.send(form);
  }

  const noLogin = result?.shares.filter((s) => !s.hasLogin).length ?? 0;
  const noEmail = result?.shares.filter((s) => !s.emailQueued).length ?? 0;

  return (
    <Dialog open onOpenChange={(o) => !o && stage !== "uploading" && onClose()}>
      <DialogContent title="Upload & share a document" description="PDF, Excel (.xlsx), CSV or image. Recipients open it in the secure viewer with their own watermark." className="max-w-2xl">
        {stage === "done" ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="animate-card-in mx-auto h-12 w-12 text-emerald-600" />
            <p className="text-sm text-slate-700">{result?.shares.length ? `Shared with ${result.shares.length} employee(s).` : "Uploaded. You can share it from Manage."}</p>
            {noLogin ? <p className="text-xs text-amber-700">{noLogin} recipient(s) have no active HRMS login yet. The document will appear when their account is created.</p> : null}
            {share.notifyEmail && noEmail ? <p className="text-xs text-amber-700">{noEmail} recipient(s) have no email address on file, so no email was queued.</p> : null}
            <Button onClick={onDone}>Done</Button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files[0]); }}
              onClick={() => inputRef.current?.click()}
              className={cn("relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors", dragging ? "border-brand-500 bg-brand-50" : "border-slate-300 hover:border-brand-400")}
            >
              {progress !== null ? <div aria-hidden className="absolute inset-y-0 left-0 bg-brand-100 transition-[width] duration-200" style={{ width: `${progress}%` }} /> : null}
              <div className="relative">
                {stage === "uploading" || stage === "processing" ? <Loader2 className="mx-auto h-8 w-8 animate-spin text-brand-700" /> : <UploadCloud className={cn("mx-auto h-8 w-8 text-slate-400 transition-transform", dragging && "-translate-y-1 text-brand-600")} />}
                <p className="mt-2 text-sm font-medium text-slate-700">
                  {stage === "uploading" ? `Uploading… ${progress}%` : stage === "processing" ? "Checking the file and sharing…" : file ? file.name : "Drop a file here or click to choose"}
                </p>
                {file && stage === "form" ? <p className="text-xs text-slate-500">{formatBytes(file.size)}</p> : <p className="text-xs text-slate-500">Max 20 MB</p>}
              </div>
              <input ref={inputRef} type="file" hidden accept=".pdf,.xlsx,.csv,.jpg,.jpeg,.png,.webp" onChange={(e) => pick(e.target.files?.[0])} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Title" required>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
              </Field>
              <Field label="Category" required>
                <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              <Field label="Period" hint="e.g. Nov 2026">
                <Input value={period} onChange={(e) => setPeriod(e.target.value)} maxLength={40} />
              </Field>
              <Field label="Description">
                <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
              </Field>
            </div>
            {perms.canShare ? <ShareFields state={share} set={(p) => setShare((s) => ({ ...s, ...p }))} perms={perms} /> : <p className="text-xs text-slate-500">You can upload but not share. An administrator can share this document.</p>}
            {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={stage !== "form"}>Cancel</Button>
              <Button type="submit" loading={stage !== "form"} disabled={!file}>
                {share.recipients.length ? <><Share2 className="h-4 w-4" /> Upload &amp; share with {share.recipients.length}</> : <><Upload className="h-4 w-4" /> Upload</>}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// --------------------------------------------------------------------------- detail

function shareStatus(s: ShareRow): { label: string; tone: "green" | "red" | "amber" | "slate" } {
  if (s.revokedAt) return { label: "Revoked", tone: "red" };
  if (s.expiresAt && new Date(s.expiresAt).getTime() <= Date.now()) return { label: "Expired", tone: "amber" };
  return s.viewCount ? { label: "Viewed", tone: "green" } : { label: "Not opened", tone: "slate" };
}

function DetailPanel({ uid, perms, onClose, onView }: { uid: string; perms: Perms; onClose: () => void; onView: () => void }) {
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [share, setShare] = useState<ShareState>(emptyShare);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revoke, setRevoke] = useState<ShareRow | null>(null);
  const [reason, setReason] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Detail>(`/api/secure-docs/${uid}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [uid]);
  useEffect(() => void load(), [load]);

  async function addRecipients() {
    setBusy(true);
    try {
      const res = await api<{ shares: unknown[] }>(`/api/secure-docs/${uid}/shares`, { body: sharePayload(share) });
      toast.success(`Shared with ${res.shares.length} employee(s)`);
      setShare(emptyShare);
      setAdding(false);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function changeShare(s: ShareRow, body: Record<string, unknown>, message: string) {
    setBusy(true);
    try {
      await api(`/api/secure-docs/shares/${s.uid}`, { method: "PATCH", body });
      toast.success(message);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setRevoke(null);
      setReason("");
    }
  }

  async function archive() {
    setBusy(true);
    try {
      await api(`/api/secure-docs/${uid}`, { method: "DELETE" });
      toast.success("Document archived and all access revoked");
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // The protected viewer opens on top of this panel and handles its own keys.
      if (document.querySelector(".secure-viewer, [role=\"alertdialog\"]")) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "Tab" && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bind once per open panel
  }, []);

  const d = data?.document;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-overlay/45 backdrop-blur-[2px] animate-fade-in" onClick={onClose}>
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="secure-doc-title"
        className="flex h-full w-full max-w-3xl animate-drawer-in-right flex-col overflow-hidden border-l border-slate-200 bg-white shadow-overlay"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-slate-200 p-5">
          <div className="min-w-0 flex-1">
            <h2 id="secure-doc-title" className="truncate text-base font-semibold text-slate-900">{d?.title ?? "Loading…"}</h2>
            {d ? <p className="text-xs text-slate-500">{CATEGORY_LABEL[d.category] ?? d.category}{d.periodLabel ? ` · ${d.periodLabel}` : ""} · {d.fileName} · {formatBytes(d.size)} · uploaded by {d.uploadedByName ?? "—"} on {formatDateTime(d.createdAt)}</p> : null}
          </div>
          <Button size="sm" variant="outline" onClick={onView}><Eye className="h-4 w-4" /> Open</Button>
          <button ref={closeRef} type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900" aria-label="Close details"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
          {d?.archivedAt ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Archived on {formatDateTime(d.archivedAt)}. Every share was revoked.</p> : null}

          <Card>
            <CardHeader
              title={`Recipients (${data?.shares.length ?? 0})`}
              description="Each recipient can only open their own share. Revoking takes effect immediately, even in an open viewer."
              action={perms.canShare && !d?.archivedAt ? <Button size="sm" variant="secondary" onClick={() => setAdding((a) => !a)}><Share2 className="h-4 w-4" /> Share with more</Button> : null}
            />
            {adding ? (
              <CardBody className="space-y-4 border-b border-slate-100 bg-slate-50">
                <ShareFields state={share} set={(p) => setShare((s) => ({ ...s, ...p }))} perms={perms} />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setAdding(false)}>Cancel</Button>
                  <Button size="sm" onClick={() => void addRecipients()} loading={busy} disabled={!share.recipients.length}>Share</Button>
                </div>
              </CardBody>
            ) : null}
            {data && data.shares.length === 0 ? <EmptyState title="Not shared yet" description="Use “Share with more” to choose employees." /> : null}
            {data && data.shares.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {data.shares.map((s) => {
                  const st = shareStatus(s);
                  return (
                    <li key={s.uid} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-900">{s.fullName} <span className="text-xs font-normal text-slate-500">{s.employeeCode}</span></p>
                        <p className="text-xs text-slate-500">
                          {ACCESS_OPTIONS.find((o) => o.value === s.accessLevel)?.label} · shared {formatDateTime(s.sharedAt)} by {s.sharedByName ?? "—"}
                          {s.expiresAt ? ` · until ${formatDateTime(s.expiresAt)}` : ""}
                        </p>
                        <p className="text-xs text-slate-500">
                          {s.viewCount ? `${s.viewCount} view(s), ${formatDuration(s.totalViewSeconds)} reading · last ${formatDateTime(s.lastViewedAt)}` : "Not opened yet"}
                          {s.revokedAt ? ` · revoked ${formatDateTime(s.revokedAt)} by ${s.revokedByName ?? "—"}${s.revokeReason ? ` (${s.revokeReason})` : ""}` : ""}
                        </p>
                      </div>
                      <span title={s.emailError ?? undefined} className="inline-flex items-center gap-1 text-xs text-slate-500">
                        {s.emailStatus === "SENT" ? <Mail className="h-3.5 w-3.5 text-emerald-600" /> : s.emailStatus ? <MailWarning className={cn("h-3.5 w-3.5", s.emailStatus === "FAILED" ? "text-red-600" : "text-amber-600")} /> : null}
                        {s.emailStatus ? s.emailStatus.toLowerCase() : "no email"}
                      </span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {perms.canShare ? (
                        s.revokedAt ? (
                          !d?.archivedAt ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void changeShare(s, { action: "restore" }, "Access restored")}><RotateCcw className="h-4 w-4" /> Restore</Button> : null
                        ) : (
                          <Button size="sm" variant="ghost" className="text-red-700" disabled={busy} onClick={() => setRevoke(s)}><ShieldOff className="h-4 w-4" /> Revoke</Button>
                        )
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="Activity" description="Who uploaded, shared, opened, downloaded or was refused — newest first." />
            <ol className="relative max-h-[28rem] space-y-0 overflow-y-auto px-5 py-3">
              {(data?.logs ?? []).map((l) => (
                <li key={l.id} className="relative flex gap-3 pb-4 pl-5 text-sm before:absolute before:left-[5px] before:top-3 before:h-full before:w-px before:bg-slate-200 last:before:hidden">
                  <span className={cn("absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full ring-2 ring-white", l.result === "DENIED" ? "bg-red-500" : l.action === "VIEW_START" ? "bg-brand-500" : "bg-emerald-500")} />
                  <div className="min-w-0 flex-1">
                    <p className="text-slate-800">
                      <span className="font-medium">{ACTION_LABEL[l.action] ?? l.action}</span>
                      {l.userName ? ` · ${l.userName}` : ""}
                      {l.employeeName && l.action !== "VIEW_START" ? ` → ${l.employeeName} (${l.employeeCode})` : ""}
                      {l.durationSeconds != null ? ` · ${formatDuration(l.durationSeconds)}` : ""}
                    </p>
                    <p className="text-xs text-slate-500">{formatDateTime(l.createdAt)}{l.ip ? ` · ${l.ip}` : ""}{l.detail ? ` · ${l.detail}` : ""}</p>
                  </div>
                </li>
              ))}
              {data && data.logs.length === 0 ? <li className="text-sm text-slate-500">No activity yet.</li> : null}
            </ol>
          </Card>

          {perms.canArchive && d && !d.archivedAt ? (
            <div className="rounded-xl border border-red-200 p-4">
              <p className="text-sm font-medium text-slate-900">Archive this document</p>
              <p className="text-xs text-slate-500">Revokes every recipient&apos;s access. The file and its history are kept for audit.</p>
              <Button className="mt-3" size="sm" variant="danger" onClick={() => setArchiveOpen(true)}><Archive className="h-4 w-4" /> Archive</Button>
            </div>
          ) : null}
        </div>
      </aside>

      <ConfirmDialog
        open={Boolean(revoke)}
        onOpenChange={(o) => !o && setRevoke(null)}
        title={`Revoke access for ${revoke?.fullName ?? ""}?`}
        description="The employee can no longer open this document. An open viewer closes at its next check."
        confirmLabel="Revoke access"
        loading={busy}
        onConfirm={() => revoke && void changeShare(revoke, { action: "revoke", reason: reason || null }, "Access revoked")}
      >
        <div className="mt-3">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (recorded in the audit log)" maxLength={255} />
        </div>
      </ConfirmDialog>
      <ConfirmDialog open={archiveOpen} onOpenChange={setArchiveOpen} title="Archive document?" description="All recipients lose access immediately." confirmLabel="Archive" loading={busy} onConfirm={() => void archive()} />
    </div>
  );
}

// --------------------------------------------------------------------------- access log

function AccessLog() {
  const [onlyDenied, setOnlyDenied] = useState(true);
  const [rows, setRows] = useState<LogRow[] | null>(null);
  useEffect(() => {
    setRows(null);
    api<{ rows: LogRow[] }>(`/api/secure-docs/logs${qs({ result: onlyDenied ? "DENIED" : null, pageSize: 200 })}`)
      .then((r) => setRows(r.rows))
      .catch((e) => toast.error((e as Error).message));
  }, [onlyDenied]);
  return (
    <Card>
      <CardHeader
        title="Document access log"
        description="Every access attempt across all secure documents. Refused attempts include guessed or changed links and revoked or expired shares."
        action={
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={onlyDenied} onChange={(e) => setOnlyDenied(e.target.checked)} /> Refused only
          </label>
        }
      />
      {!rows ? <div className="space-y-2 p-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />)}</div> : null}
      {rows && rows.length === 0 ? <EmptyState icon={<ShieldAlert className="h-10 w-10" />} title={onlyDenied ? "No refused attempts" : "No activity"} /> : null}
      {rows && rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">When</th><th className="px-4 py-2">User</th><th className="px-4 py-2">Action</th><th className="px-4 py-2">Document</th><th className="px-4 py-2">Detail</th><th className="px-4 py-2">IP</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((l) => (
                <tr key={l.id} className={l.result === "DENIED" ? "bg-red-50/50" : undefined}>
                  <td className="whitespace-nowrap px-4 py-2 text-xs text-slate-500">{formatDateTime(l.createdAt)}</td>
                  <td className="px-4 py-2">{l.userName ?? "—"}</td>
                  <td className="px-4 py-2"><Badge tone={l.result === "DENIED" ? "red" : "slate"}>{ACTION_LABEL[l.action] ?? l.action}</Badge></td>
                  <td className="px-4 py-2 text-slate-700">{l.documentTitle ?? "—"}</td>
                  <td className="px-4 py-2 text-xs text-slate-500">{l.detail ?? ""}</td>
                  <td className="px-4 py-2 text-xs text-slate-500">{l.ip ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Card>
  );
}
