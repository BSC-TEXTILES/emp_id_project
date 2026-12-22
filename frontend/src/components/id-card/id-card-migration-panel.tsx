"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck } from "lucide-react";
import type { IdCardMigrationMode, IdCardMigrationResult, IdCardMigrationStatus } from "@bsc/backend/lib/id-card/migration";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";

export function IdCardMigrationPanel({
  initialStatus,
  canManageQr,
}: {
  initialStatus: IdCardMigrationStatus;
  canManageQr: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<IdCardMigrationStatus>(initialStatus);
  const [busyMode, setBusyMode] = useState<IdCardMigrationMode | null>(null);
  const [confirmMode, setConfirmMode] = useState<IdCardMigrationMode | null>(null);
  const [lastResult, setLastResult] = useState<IdCardMigrationResult | null>(null);

  async function runMigration(mode: IdCardMigrationMode) {
    setBusyMode(mode);
    try {
      const res = await fetch("/api/id-cards/migrate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-requested-with": "bsc-hrms",
        },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? "Migration failed");
      }
      const result = data as IdCardMigrationResult;
      setStatus(result.statusAfter);
      setLastResult(result);
      setConfirmMode(null);
      if (result.errorCount > 0) {
        toast.warning(
          `Migrated ${result.migratedCount} employee(s) with ${result.errorCount} error(s). ${result.oldTokensRevokedCount} old QR code(s) invalidated.`,
        );
      } else {
        toast.success(
          `Migrated ${result.migratedCount} employee(s) to approved ID card v2 & invalidated ${result.oldTokensRevokedCount} old QR code(s).`,
        );
      }
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Migration failed");
    } finally {
      setBusyMode(null);
    }
  }

  return (
    <div
      className={`rounded-2xl border p-4 ${
        status.isComplete
          ? "border-emerald-200 bg-emerald-50/50"
          : "border-amber-300 bg-amber-50/70"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {status.isComplete ? (
              <ShieldCheck className="h-5 w-5 text-emerald-700" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-amber-700" />
            )}
            <h2 className="text-sm font-bold text-slate-900">
              Approved ID Card Design ({status.currentDesignVersion}) &amp; Unified QR Migration
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                status.isComplete
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-900"
              }`}
            >
              {status.isComplete
                ? `100% Migrated (${status.migratedCount}/${status.totalEmployees})`
                : `${status.pendingMigrationCount} Pending (${status.legacyQrCount} legacy QR, ${status.missingQrCount} missing QR)`}
            </span>
          </div>
          <p className="text-xs text-slate-600">
            All employee records remain intact. Migrating revokes legacy/previous QR tokens, issues a fresh unified QR per employee, and regenerates the approved front/back ID card artwork across BEL, DAV, and SHI.
          </p>
        </div>

        {canManageQr ? (
          <div className="flex flex-wrap items-center gap-2">
            {status.pendingMigrationCount > 0 ? (
              <Button
                size="sm"
                onClick={() => setConfirmMode("migrate_legacy_or_missing")}
                loading={busyMode === "migrate_legacy_or_missing"}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Migrate Legacy &amp; Missing ({status.pendingMigrationCount})
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setConfirmMode("force_rotate_all")}
              loading={busyMode === "force_rotate_all"}
              title="Replace every employee's QR token with a fresh QR code and deactivate all earlier QR codes"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Rotate All QRs &amp; Regenerate Cards
            </Button>
          </div>
        ) : null}
      </div>

      {status.locations.length > 0 ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {status.locations.map((loc) => (
            <div
              key={`${loc.locationId ?? "none"}-${loc.code}`}
              className="rounded-xl border border-slate-200/80 bg-white/90 px-3 py-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900">
                  {loc.code} · {loc.name}
                </span>
                {loc.pendingCount === 0 ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                    {loc.pendingCount} pending
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                <strong className="text-slate-800">{loc.migratedCount}</strong> / {loc.totalEmployees} on v2
                {loc.legacyQrCount > 0 ? ` · ${loc.legacyQrCount} legacy` : ""}
                {loc.missingQrCount > 0 ? ` · ${loc.missingQrCount} missing` : ""}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      {lastResult ? (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-white px-3 py-2.5 text-xs text-slate-700">
          <span className="font-semibold text-emerald-800">Batch {lastResult.batchId}:</span>{" "}
          {lastResult.migratedCount} employee card(s) updated &amp; verified, {lastResult.oldTokensRevokedCount} old QR token(s) deactivated,{" "}
          {lastResult.alreadyMigratedCount} unchanged.
        </div>
      ) : status.lastBatch ? (
        <p className="mt-2.5 text-[11px] text-slate-500">
          Last migration batch <span className="font-mono font-semibold">{status.lastBatch.batchId}</span> on{" "}
          {new Date(status.lastBatch.executedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} by{" "}
          {status.lastBatch.actorName} ({status.lastBatch.migratedCount} updated, {status.lastBatch.oldTokensRevokedCount} old QR revoked).
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmMode !== null}
        onOpenChange={(open) => !open && setConfirmMode(null)}
        title={
          confirmMode === "force_rotate_all"
            ? "Replace ALL active QR codes and regenerate ID cards?"
            : "Migrate pending employee ID cards and replace old QR codes?"
        }
        description={
          confirmMode === "force_rotate_all"
            ? "This immediately invalidates all previous QR codes across every employee in scope and issues fresh unique QR codes for the approved v2 ID card design. All employee details stay preserved, and previously printed cards will stop scanning until reprinted."
            : "Every employee with a legacy QR token or missing QR will receive a fresh unified QR code on the approved v2 ID card design. Old QR codes will immediately stop working."
        }
        confirmLabel={confirmMode === "force_rotate_all" ? "Rotate All & Regenerate" : "Migrate Pending Cards"}
        tone="primary"
        loading={busyMode !== null}
        onConfirm={() => confirmMode && void runMigration(confirmMode)}
      />
    </div>
  );
}
