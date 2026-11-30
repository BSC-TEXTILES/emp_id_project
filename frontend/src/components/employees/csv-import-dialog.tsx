"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ArrowRight,
  Loader2,
  Download,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";

type ChangeRecord = {
  field: string;
  label: string;
  current: string;
  next: string;
};

type RowPreview = {
  employeeCode: string;
  fullName: string;
  status: "READY" | "UNCHANGED" | "NOT_FOUND" | "INVALID";
  message?: string;
  changes: ChangeRecord[];
  hasPhotoUpdate: boolean;
};

type PreviewResult = {
  totalRows: number;
  readyCount: number;
  unchangedCount: number;
  notFoundCount: number;
  previews: RowPreview[];
};

export function CsvImportDialog({ canImport }: { canImport: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!canImport) return null;

  function resetState() {
    setFile(null);
    setPreviewResult(null);
    setLoading(false);
    setCommitting(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (!selected) return;

    const name = selected.name.toLowerCase();
    if (!name.endsWith(".csv") && !name.endsWith(".zip")) {
      toast.error("Please upload a .csv or .zip file.");
      return;
    }

    setFile(selected);
    setPreviewResult(null);
  }

  async function handlePreview() {
    if (!file) {
      toast.error("Please select a CSV or ZIP file first.");
      return;
    }

    setLoading(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch("/api/employees/import?action=preview", {
        method: "POST",
        body: formData,
        headers: { "x-requested-with": "bsc-hrms" },
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to preview import file.");
        return;
      }

      setPreviewResult(data);
      if (data.readyCount === 0 && data.totalRows > 0) {
        toast.info("File scanned: No modified fields found compared to current database records.");
      } else {
        toast.success(`Scanned ${data.totalRows} row(s): ${data.readyCount} employee(s) ready for update.`);
      }
    } catch {
      toast.error("Network error while reading import file.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCommit() {
    if (!file || !previewResult) return;

    setCommitting(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch("/api/employees/import?action=commit", {
        method: "POST",
        body: formData,
        headers: { "x-requested-with": "bsc-hrms" },
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to apply updates.");
        return;
      }

      toast.success(data.message ?? `Successfully updated ${data.updatedCount} employee(s)!`);
      setOpen(false);
      resetState();
      router.refresh();
    } catch {
      toast.error("Network error while applying updates.");
    } finally {
      setCommitting(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          resetState();
          setOpen(true);
        }}
        className="gap-1.5 border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shadow-sm"
      >
        <Upload className="h-3.5 w-3.5 text-brand-700" />
        Import CSV / ZIP
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Import & Update Employees via CSV / ZIP"
          description="Update existing employee master details using their unique Employee ID. Changes are previewed before saving."
          className="max-w-3xl"
        >
          <div className="space-y-5">
            {/* Step 1: Upload input */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-800">Select CSV or ZIP File</label>
                  <p className="text-xs text-slate-500">
                    Upload an edited Master CSV, or a ZIP package containing CSV and employee photos in a <code className="font-mono text-brand-700">photos/</code> folder.
                  </p>
                </div>
                <a
                  href="/api/exports?report=master&format=csv"
                  download
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
                >
                  <Download className="h-3.5 w-3.5 text-slate-600" />
                  Download Current Master CSV
                </a>
              </div>

              <div className="mt-3 flex items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.zip"
                  onChange={handleFileChange}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-700 hover:file:bg-brand-100"
                />
                <Button
                  size="sm"
                  onClick={handlePreview}
                  disabled={!file || loading}
                  className="shrink-0 gap-1.5 bg-brand-700 hover:bg-brand-800"
                >
                  {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  {loading ? "Scanning..." : "Preview Changes"}
                </Button>
              </div>
            </div>

            {/* Step 2: Preview Results */}
            {previewResult ? (
              <div className="space-y-4">
                {/* Metrics bar */}
                <div className="grid grid-cols-4 gap-3 text-center">
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm">
                    <p className="text-xs text-slate-500">Total Rows</p>
                    <p className="text-lg font-bold text-slate-800">{previewResult.totalRows}</p>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5 shadow-sm">
                    <p className="text-xs text-emerald-700 font-medium">Ready to Update</p>
                    <p className="text-lg font-bold text-emerald-800">{previewResult.readyCount}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 shadow-sm">
                    <p className="text-xs text-slate-500">Unchanged</p>
                    <p className="text-lg font-bold text-slate-600">{previewResult.unchangedCount}</p>
                  </div>
                  <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-2.5 shadow-sm">
                    <p className="text-xs text-rose-700 font-medium">Not Found</p>
                    <p className="text-lg font-bold text-rose-800">{previewResult.notFoundCount}</p>
                  </div>
                </div>

                {/* Diff List */}
                <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                  {previewResult.previews.map((row, idx) => (
                    <div key={idx} className="p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-brand-700 bg-brand-50 px-2 py-0.5 rounded border border-brand-200">
                            {row.employeeCode}
                          </span>
                          <span className="font-semibold text-slate-800">{row.fullName}</span>
                        </div>
                        {row.status === "READY" ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3" /> Ready ({row.changes.length} change{row.changes.length > 1 ? "s" : ""})
                          </span>
                        ) : row.status === "UNCHANGED" ? (
                          <span className="text-slate-400">No Changes</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                            <XCircle className="h-3 w-3" /> Not Found
                          </span>
                        )}
                      </div>

                      {row.changes.length > 0 ? (
                        <div className="ml-2 pl-3 border-l-2 border-brand-200 space-y-1">
                          {row.changes.map((ch, cIdx) => (
                            <div key={cIdx} className="flex flex-wrap items-center gap-1.5 text-slate-600">
                              <span className="font-medium text-slate-700">{ch.label}:</span>
                              <span className="line-through text-slate-400 bg-slate-100 px-1.5 py-0.2 rounded">{ch.current}</span>
                              <ArrowRight className="h-3 w-3 text-slate-400" />
                              <span className="font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">{ch.next}</span>
                            </div>
                          ))}
                        </div>
                      ) : row.message ? (
                        <p className="text-slate-400 italic text-[11px]">{row.message}</p>
                      ) : null}
                    </div>
                  ))}
                </div>

                {/* Footer action */}
                <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                  <p className="text-xs text-slate-500">
                    Changes will be audited with your user ID and applied immediately to the database.
                  </p>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      onClick={handleCommit}
                      disabled={previewResult.readyCount === 0 || committing}
                      className="gap-1.5 bg-emerald-700 text-white hover:bg-emerald-800"
                    >
                      {committing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {committing ? "Applying..." : `Confirm & Apply (${previewResult.readyCount} Updates)`}
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
