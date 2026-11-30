"use client";

import { useState } from "react";
import { RefreshCcw } from "lucide-react";
import { toast } from "sonner";

/** Generates missing QR tokens for every employee matching the report filters. */
export function GenerateQrButton({ query }: { query: string }) {
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const res = await fetch(`/api/qr/bulk-generate${query ? `?${query}` : ""}`, {
        method: "POST",
        headers: { "x-requested-with": "bsc-hrms" },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "Failed to generate QR codes");
        return;
      }
      toast.success(
        `QR codes: ${data.generated} generated, ${data.existing} already existed, ${data.errors} errors`,
      );
    } catch {
      toast.error("Cannot reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800 shadow-sm hover:bg-brand-100 disabled:cursor-wait disabled:opacity-60"
    >
      <RefreshCcw className={`h-3.5 w-3.5 text-brand-700 ${busy ? "animate-spin" : ""}`} />
      {busy ? "Generating…" : "Generate Missing QR Codes"}
    </button>
  );
}
