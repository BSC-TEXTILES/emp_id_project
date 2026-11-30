"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, FileText, Printer, RefreshCcw, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { BrandLogo } from "@/components/brand/brand-logo";

export function QrPanel({
  employeeId,
  employeeCode,
  hasActiveQr,
  canManage,
}: {
  employeeId: number;
  employeeCode: string;
  hasActiveQr: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState<"regen" | "revoke" | null>(null);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [cacheBust, setCacheBust] = useState(() => Date.now());

  async function regenerate() {
    setLoading("regen");
    const res = await fetch(`/api/employees/${employeeId}/qr`, {
      method: "POST",
      headers: { "x-requested-with": "bsc-hrms" },
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setLoading(null);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not regenerate the QR code");
      return;
    }
    setCacheBust(Date.now());
    toast.success("New QR code generated. The previous code is now invalid.");
    router.refresh();
  }

  async function revoke() {
    setLoading("revoke");
    const res = await fetch(`/api/employees/${employeeId}/qr`, {
      method: "DELETE",
      headers: { "x-requested-with": "bsc-hrms" },
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setLoading(null);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not revoke the QR code");
      return;
    }
    toast.success("QR code revoked");
    setRevokeOpen(false);
    router.refresh();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      <div className="card p-4">
        <div className="rounded-lg bg-gradient-to-br from-brand-800 to-brand-950 p-4 text-white">
          <div className="w-fit rounded-md bg-white px-2 py-1">
            <BrandLogo className="h-7" />
          </div>
          <p className="mt-1 text-xs text-brand-100">Employee identity</p>
          <div className="mt-3 rounded-lg bg-white p-2">
            {hasActiveQr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/employees/${employeeId}/qr?v=${cacheBust}`} alt={`QR code for ${employeeCode}`} className="mx-auto h-40 w-40" />
            ) : (
              <div className="flex h-40 items-center justify-center text-center text-xs text-slate-500">
                No active QR code.
                <br />
                Generate one to print the identity card.
              </div>
            )}
          </div>
          <p className="mt-3 text-center font-mono text-sm font-semibold">{employeeCode}</p>
        </div>
        <p className="mt-3 text-center text-[11px] leading-relaxed text-slate-500">
          The QR contains only a secure, revocable token. Employee records require HR login.
        </p>
      </div>

      <div className="card p-5">
        <h3 className="text-sm font-semibold text-slate-900">QR identity card</h3>
        <p className="mt-1 text-xs text-slate-500">
          Download the QR image for badges, print the employee identity card, or issue a new QR if the old one should
          stop working.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {hasActiveQr ? (
            <>
              <a
                href={`/api/employees/${employeeId}/qr?download=1`}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" /> QR PNG
              </a>
              <a
                href={`/api/employees/${employeeId}/qr-card`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <FileText className="h-4 w-4" /> Card PDF
              </a>
              <Link
                href={`/dashboard/employees/${employeeId}/card`}
                className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-3 py-2 text-sm font-medium text-white hover:bg-brand-800"
              >
                <Printer className="h-4 w-4" /> Print card
              </Link>
            </>
          ) : null}
          {canManage ? (
            <>
              <Button variant="outline" size="md" onClick={regenerate} loading={loading === "regen"}>
                <RefreshCcw className="h-4 w-4" /> {hasActiveQr ? "Regenerate" : "Generate QR"}
              </Button>
              {hasActiveQr ? (
                <Button variant="ghost" size="md" onClick={() => setRevokeOpen(true)}>
                  <ShieldOff className="h-4 w-4 text-red-600" /> Revoke
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
        <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
          Regenerating or revoking invalidates the previously printed QR immediately. Existing documents and records
          stay intact.
        </div>
      </div>

      <ConfirmDialog
        open={revokeOpen}
        onOpenChange={setRevokeOpen}
        title="Revoke this QR code?"
        description="The employee's current identity card QR will stop working. You can generate a new QR at any time."
        confirmLabel="Revoke QR"
        onConfirm={revoke}
        loading={loading === "revoke"}
      />
    </div>
  );
}
