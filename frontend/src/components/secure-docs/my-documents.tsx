"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Clock, Eye, FileSpreadsheet, FileText, Image as ImageIcon, Lock, RefreshCw, ShieldOff } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, EmptyState } from "@/components/ui/card";
import { api, formatBytes, formatDateTime } from "@/lib/api-client";
import { SecureViewer } from "./secure-viewer";
import { CATEGORY_LABEL } from "./labels";

type MyDoc = {
  shareUid: string;
  documentUid: string;
  title: string;
  category: string;
  periodLabel: string | null;
  kind: "PDF" | "SHEET" | "IMAGE";
  size: number;
  accessLevel: "VIEW_ONLY" | "VIEW_DOWNLOAD" | "VIEW_DOWNLOAD_PRINT";
  message: string | null;
  expiresAt: string | null;
  sharedAt: string;
  sharedByName: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  status: "ACTIVE" | "EXPIRED" | "REVOKED";
};

const KIND_ICON = { PDF: FileText, SHEET: FileSpreadsheet, IMAGE: ImageIcon } as const;
const ACCESS_LABEL = { VIEW_ONLY: "View only", VIEW_DOWNLOAD: "View & download", VIEW_DOWNLOAD_PRINT: "View, download & print" } as const;

export function MyDocuments() {
  const params = useSearchParams();
  const router = useRouter();
  const [rows, setRows] = useState<MyDoc[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(params.get("open"));
  const [filter, setFilter] = useState<string>("ALL");

  const load = useCallback(async () => {
    try {
      const res = await api<{ rows: MyDoc[] }>("/api/secure-docs/mine");
      setRows(res.rows);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    function onEvent(e: Event) {
      const type = (e as CustomEvent<{ type?: string }>).detail?.type;
      if (type === "secure-doc:shared" || type === "secure-doc:revoked") void load();
    }
    window.addEventListener("bsc:realtime", onEvent);
    return () => window.removeEventListener("bsc:realtime", onEvent);
  }, [load]);

  function close() {
    setOpen(null);
    if (params.get("open")) router.replace("/dashboard/my-documents", { scroll: false });
    void load();
  }

  const categories = [...new Set((rows ?? []).map((r) => r.category))];
  const visible = (rows ?? []).filter((r) => filter === "ALL" || r.category === filter);
  const unread = (rows ?? []).filter((r) => r.status === "ACTIVE" && r.viewCount === 0).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">My Documents</h1>
          <p className="page-subtitle">Payslips and documents HR has shared with you. Only you can open them.</p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}

      {rows && rows.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter by category">
          {["ALL", ...categories].map((c) => (
            <button
              key={c}
              role="tab"
              aria-selected={filter === c}
              onClick={() => setFilter(c)}
              className={cn("rounded-full px-3 py-1 text-xs font-medium transition-colors", filter === c ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}
            >
              {c === "ALL" ? `All (${rows.length})` : CATEGORY_LABEL[c] ?? c}
            </button>
          ))}
          {unread ? <span className="ml-auto text-xs font-medium text-brand-700">{unread} new</span> : null}
        </div>
      ) : null}

      {rows === null && !error ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-36 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
          ))}
        </div>
      ) : null}

      {rows && rows.length === 0 ? (
        <Card>
          <EmptyState icon={<Lock className="h-10 w-10" />} title="No documents yet" description="When HR shares a payslip or another document with you, it appears here and you receive an email." />
        </Card>
      ) : null}

      {visible.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((d, i) => {
            const Icon = KIND_ICON[d.kind];
            const usable = d.status === "ACTIVE";
            return (
              <li key={d.shareUid} className="animate-card-in" style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}>
                <button
                  type="button"
                  disabled={!usable}
                  onClick={() => setOpen(d.shareUid)}
                  className={cn(
                    "group flex h-full w-full flex-col rounded-xl border bg-white p-4 text-left shadow-sm transition-all duration-200",
                    usable ? "border-slate-200 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md" : "cursor-not-allowed border-slate-200 opacity-70",
                  )}
                >
                  <div className="flex items-start gap-3">
                    <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", usable ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-400")}>
                      {usable ? <Icon className="h-5 w-5" /> : <ShieldOff className="h-5 w-5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">{d.title}</p>
                      <p className="text-xs text-slate-500">
                        {CATEGORY_LABEL[d.category] ?? d.category}
                        {d.periodLabel ? ` · ${d.periodLabel}` : ""} · {formatBytes(d.size)}
                      </p>
                    </div>
                    {usable && d.viewCount === 0 ? <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label="Not opened yet" /> : null}
                  </div>
                  {d.message ? <p className="mt-3 line-clamp-2 text-xs italic text-slate-600">“{d.message}”</p> : null}
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-3 text-xs text-slate-500">
                    {d.status === "ACTIVE" ? <Badge tone={d.accessLevel === "VIEW_ONLY" ? "slate" : "blue"}>{ACCESS_LABEL[d.accessLevel]}</Badge> : null}
                    {d.status === "REVOKED" ? <Badge tone="red">Access withdrawn</Badge> : null}
                    {d.status === "EXPIRED" ? <Badge tone="amber">Expired</Badge> : null}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {formatDateTime(d.sharedAt)}
                    </span>
                    {d.viewCount ? (
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3 w-3" /> {d.viewCount}
                      </span>
                    ) : null}
                  </div>
                  {d.expiresAt && d.status === "ACTIVE" ? <p className="mt-1 text-[11px] text-amber-700">Available until {formatDateTime(d.expiresAt)}</p> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {open ? <SecureViewer share={open} onClose={close} /> : null}
    </div>
  );
}
