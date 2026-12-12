"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Download, FileImage, Printer, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CardSidePreview, downloadCardPng, type CardMode } from "./card-preview";
import { QrStatusPanel } from "./qr-status-panel";

/**
 * Front and back of the BSC ID card (reference artwork), with print-ready
 * downloads and QR controls. All data comes from the saved employee record.
 */
export function IdCardStudio({
  employeeId,
  employeeCode,
  fullName,
  canPrint,
  canManageQr,
  initialVersion,
  compact = false,
}: {
  employeeId: number;
  employeeCode: string;
  fullName: string;
  canPrint: boolean;
  canManageQr: boolean;
  initialVersion: string;
  compact?: boolean;
}) {
  const [mode, setMode] = useState<CardMode>("finished");
  const [version, setVersion] = useState(initialVersion);
  const [exporting, setExporting] = useState<string | null>(null);
  const fileBase = `BSC_${employeeCode}_${fullName}`.replace(/[^a-zA-Z0-9]+/g, "_");
  const pdf = (params: string) => `/api/employees/${employeeId}/qr-card?${params}`;

  async function png(side: "front" | "back") {
    setExporting(side);
    try {
      await downloadCardPng(employeeId, side, fileBase);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setExporting(null);
    }
  }

  const scale = compact ? 1.25 : 1.6;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Preview mode" className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
          {(
            [
              ["finished", "Finished card"],
              ["print", "Print view (bleed + die line)"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
              className={`rounded-md px-3 py-1.5 transition ${mode === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {canPrint ? (
          <div className="flex flex-wrap gap-2">
            <a href={pdf("side=both&layout=press&download=1")} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-700 px-3 text-xs font-semibold text-white hover:bg-brand-800">
              <Download className="h-3.5 w-3.5" /> Print-ready PDF
            </a>
            <a href={pdf("side=both&layout=card")} target="_blank" rel="noopener" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50" title="Opens the exact 55 × 85 mm card PDF; print at 100% (actual size)">
              <Printer className="h-3.5 w-3.5" /> Print
            </a>
            <a href={pdf("side=both&layout=sheet&download=1")} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Scissors className="h-3.5 w-3.5" /> A4 sheet PDF
            </a>
            <Button size="sm" variant="outline" onClick={() => png("front")} loading={exporting === "front"}>
              <FileImage className="h-3.5 w-3.5" /> Front PNG
            </Button>
            <Button size="sm" variant="outline" onClick={() => png("back")} loading={exporting === "back"}>
              <FileImage className="h-3.5 w-3.5" /> Back PNG
            </Button>
          </div>
        ) : null}
      </div>

      <div className={`grid gap-6 ${compact ? "lg:grid-cols-[1fr_280px]" : "xl:grid-cols-[1fr_300px]"}`}>
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-[repeating-conic-gradient(#f8fafc_0%_25%,#f1f5f9_0%_50%)] bg-[length:16px_16px] p-5">
          <div className="flex min-w-max flex-wrap items-start justify-center gap-8">
            {(["front", "back"] as const).map((side) => (
              <figure key={side} className="flex flex-col items-center gap-2">
                <CardSidePreview employeeId={employeeId} side={side} mode={mode} version={version} scale={scale} alt={`${fullName} ID card ${side}`} />
                <figcaption className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">{side === "front" ? "Front side" : "Back side"}</figcaption>
              </figure>
            ))}
          </div>
          <p className="mt-4 text-center text-[11px] text-slate-500">
            Finished size 55 × 85 mm{mode === "print" ? " · 3 mm bleed · pink line = die-punch guide (never printed)" : ""}. Shown at {Math.round(scale * 100)}% of actual size.
          </p>
        </div>
        <QrStatusPanel employeeId={employeeId} canManage={canManageQr} onChanged={() => setVersion(String(Date.now()))} />
      </div>
    </div>
  );
}
