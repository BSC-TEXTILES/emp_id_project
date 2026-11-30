"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export function SensitiveReveal({ employeeId }: { employeeId: number }) {
  const [data, setData] = useState<{ aadhaarNumber: string | null; panNumber: string | null; accountNumber: string | null } | null>(null);
  const [loading, setLoading] = useState(false);

  async function reveal() {
    setLoading(true);
    const res = await fetch(`/api/employees/${employeeId}/sensitive`, {
      method: "POST",
      headers: { "x-requested-with": "bsc-hrms" },
    }).catch(() => null);
    const json = await res?.json().catch(() => ({}));
    setLoading(false);
    if (!res || !res.ok) {
      toast.error(json?.error ?? "Could not reveal the identifiers");
      return;
    }
    setData(json);
    toast.message("Sensitive identifiers revealed — this access was recorded in the audit log.");
  }

  if (!data) {
    return (
      <Button size="sm" variant="outline" onClick={reveal} loading={loading}>
        <Eye className="h-3.5 w-3.5" /> Reveal (audited)
      </Button>
    );
  }

  return (
    <div className="w-full space-y-2">
      <div className="flex items-center gap-2 text-xs text-emerald-700">
        <ShieldCheck className="h-3.5 w-3.5" /> Identifiers decrypted for this request only
        <button className="ml-auto inline-flex items-center gap-1 font-medium text-slate-600 hover:underline" onClick={() => setData(null)}>
          <EyeOff className="h-3.5 w-3.5" /> Hide
        </button>
      </div>
      <dl className="grid gap-2 sm:grid-cols-3">
        {[
          ["Aadhaar number", data.aadhaarNumber],
          ["PAN number", data.panNumber],
          ["Bank account", data.accountNumber],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-slate-50 px-3 py-2">
            <dt className="text-[11px] uppercase tracking-wide text-slate-500">{label}</dt>
            <dd className="font-mono text-sm font-medium text-slate-900">{value ?? "Not on file"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
