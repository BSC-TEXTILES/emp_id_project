"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Ban, Copy, ExternalLink, QrCode, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export type QrStatus = {
  status: "ACTIVE" | "REVOKED" | "NONE";
  url: string | null;
  createdAt: string | null;
  lastScannedAt: string | null;
  scanCount: number;
  revokedAt: string | null;
  revokeReason: string | null;
  canReactivate: boolean;
};

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";

const HEADERS = { "x-requested-with": "bsc-hrms", "content-type": "application/json" };

export function QrStatusBadge({ status }: { status: QrStatus["status"] }) {
  const map = {
    ACTIVE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    REVOKED: "bg-rose-50 text-rose-700 ring-rose-200",
    NONE: "bg-slate-100 text-slate-600 ring-slate-200",
  } as const;
  const label = { ACTIVE: "QR active", REVOKED: "QR revoked", NONE: "No QR issued" }[status];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${map[status]}`}>{label}</span>;
}

/**
 * QR access for one employee: status, profile URL, scan statistics and the
 * administrator actions (issue, revoke, reactivate). Calls onChanged after any change.
 */
export function QrStatusPanel({ employeeId, canManage, onChanged }: { employeeId: number; canManage: boolean; onChanged?: () => void }) {
  const [status, setStatus] = useState<QrStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"issue" | "revoke" | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`/api/employees/${employeeId}/qr?format=json`, { cache: "no-store" }).catch(() => null);
    if (!res || !res.ok) {
      const data = await res?.json().catch(() => null);
      setError(data?.error ?? "Could not load the QR status");
      return;
    }
    setStatus(await res.json());
  }, [employeeId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(kind: "issue" | "revoke" | "reactivate") {
    setBusy(kind);
    const init: RequestInit =
      kind === "issue"
        ? { method: "POST", headers: HEADERS }
        : kind === "revoke"
          ? { method: "DELETE", headers: HEADERS, body: JSON.stringify({ reason: reason.trim() || undefined }) }
          : { method: "PATCH", headers: HEADERS, body: JSON.stringify({ action: "reactivate" }) };
    const res = await fetch(`/api/employees/${employeeId}/qr`, init).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setBusy(null);
    setConfirm(null);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "The QR code could not be updated");
      return;
    }
    toast.success(kind === "issue" ? "New QR code issued" : kind === "revoke" ? "QR code revoked" : "QR code reactivated");
    setReason("");
    if (data?.status) setStatus(data.status);
    else await load();
    onChanged?.();
  }

  async function copy() {
    if (!status?.url) return;
    try {
      await navigator.clipboard.writeText(status.url);
      toast.success("Profile link copied");
    } catch {
      toast.error("Copy failed — select the link and copy it manually");
    }
  }

  if (error) return <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</p>;
  if (!status) return <div className="h-32 animate-pulse rounded-xl bg-slate-100" aria-label="Loading QR status" />;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <QrCode className="h-4 w-4 text-brand-700" /> QR access
        </div>
        <QrStatusBadge status={status.status} />
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
        <dt className="text-slate-500">Issued</dt>
        <dd className="text-right font-medium text-slate-800">{fmt(status.createdAt)}</dd>
        <dt className="text-slate-500">Last scanned</dt>
        <dd className="text-right font-medium text-slate-800">{fmt(status.lastScannedAt)}</dd>
        <dt className="text-slate-500">Scans</dt>
        <dd className="text-right font-medium text-slate-800">{status.scanCount}</dd>
        {status.status === "REVOKED" ? (
          <>
            <dt className="text-slate-500">Revoked</dt>
            <dd className="text-right font-medium text-slate-800">{fmt(status.revokedAt)}</dd>
            <dt className="text-slate-500">Reason</dt>
            <dd className="text-right font-medium text-slate-800">{status.revokeReason === "REPLACED" ? "Replaced by a new QR" : status.revokeReason || "—"}</dd>
          </>
        ) : null}
      </dl>

      {status.url ? (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Digital profile link</p>
          <div className="flex items-center gap-1.5">
            <Input readOnly value={status.url} className="h-8 min-w-0 flex-1 font-mono text-[11px]" aria-label="Profile link" onFocus={(e) => e.currentTarget.select()} />
            <Button size="icon" variant="outline" onClick={copy} aria-label="Copy profile link" title="Copy link">
              <Copy className="h-3.5 w-3.5" />
            </Button>
            <a href={status.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50" aria-label="Open public profile" title="Open public profile">
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      ) : null}

      {canManage ? (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {status.status === "ACTIVE" ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setConfirm("revoke")} loading={busy === "revoke"}>
                <Ban className="h-3.5 w-3.5" /> Revoke
              </Button>
              <Button size="sm" variant="outline" onClick={() => setConfirm("issue")} loading={busy === "issue"}>
                <RefreshCw className="h-3.5 w-3.5" /> Issue new QR
              </Button>
            </>
          ) : (
            <>
              {status.canReactivate ? (
                <Button size="sm" variant="secondary" onClick={() => act("reactivate")} loading={busy === "reactivate"}>
                  <RotateCcw className="h-3.5 w-3.5" /> Reactivate
                </Button>
              ) : null}
              <Button size="sm" onClick={() => (status.status === "NONE" ? act("issue") : setConfirm("issue"))} loading={busy === "issue"}>
                <QrCode className="h-3.5 w-3.5" /> {status.status === "NONE" ? "Generate QR" : "Issue new QR"}
              </Button>
            </>
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirm === "issue"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Issue a new QR code?"
        description="Cards already printed with the current or previous QR code will stop working. Reprint the card after issuing a new QR."
        confirmLabel="Issue new QR"
        tone="primary"
        loading={busy === "issue"}
        onConfirm={() => act("issue")}
      />
      <ConfirmDialog
        open={confirm === "revoke"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Revoke this QR code?"
        description="Scanning the printed card will show “Invalid QR code” until the QR is reactivated or a new one is issued."
        confirmLabel="Revoke QR"
        loading={busy === "revoke"}
        onConfirm={() => act("revoke")}
      >
        <div className="mt-3">
          <label className="field-label" htmlFor="revoke-reason">Reason (optional)</label>
          <Input id="revoke-reason" value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Card lost, employee on leave" />
        </div>
      </ConfirmDialog>
    </div>
  );
}
