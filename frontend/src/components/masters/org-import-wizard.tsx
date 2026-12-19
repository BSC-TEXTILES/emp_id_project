"use client";

import { useEffect, useState } from "react";
import { Download, FileSpreadsheet, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { formatDisplayDateTime } from "@bsc/backend/lib/date";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";

const CATEGORIES = [
  { key: "all", label: "All Master Data (from Category column)" },
  { key: "departments", label: "Departments" },
  { key: "sections", label: "Sections" },
  { key: "subsections", label: "Subsections" },
  { key: "designations", label: "Employee Positions / Designations" },
  { key: "divisions", label: "Divisions" },
  { key: "locations", label: "Locations" },
  { key: "floors", label: "Floors" },
  { key: "shifts", label: "Shifts" },
  { key: "cost_centers", label: "Cost Centers" },
  { key: "geo_tracking", label: "Geo Tracking Options" },
] as const;

type PreviewRow = {
  rowNumber: number;
  category: string;
  name: string;
  code: string;
  isActive: boolean;
  location: string;
  floor: string;
  department: string;
  section: string;
  action: "CREATE" | "UPDATE" | "SKIP" | "ERROR";
  message: string;
};

type SheetMeta = { name: string; rowCount: number; headers: string[] };
type Mapping = {
  category: string;
  name: string;
  isActive: string;
  code: string;
  location: string;
  floor: string;
  department: string;
  section: string;
};

type ImportResult = {
  importCode: string;
  total: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  errors: Array<{ rowNumber: number; message: string }>;
};

export function OrgImportWizard({
  open,
  onOpenChange,
  onCommitted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCommitted: () => Promise<void>;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [category, setCategory] = useState<string>("all");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const [sheets, setSheets] = useState<SheetMeta[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<Mapping>({
    category: "",
    name: "",
    isActive: "",
    code: "",
    location: "",
    floor: "",
    department: "",
    section: "",
  });
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [summary, setSummary] = useState({ total: 0, create: 0, update: 0, skip: 0, error: 0 });
  const [result, setResult] = useState<ImportResult | null>(null);

  function reset() {
    setStep(1);
    setCategory("all");
    setFile(null);
    setSheets([]);
    setSheetIndex(0);
    setPreviewRows([]);
    setResult(null);
  }

  async function runPreview(targetFile: File, nextSheetIndex = 0, nextMapping?: Mapping) {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", targetFile);
      fd.append("category", category);
      fd.append("sheetIndex", String(nextSheetIndex));
      if (nextMapping) fd.append("mapping", JSON.stringify(nextMapping));

      const res = await fetch("/api/org/import", {
        method: "POST",
        headers: { "x-requested-with": "bsc-hrms" },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error ?? "Could not parse uploaded file");
        return;
      }
      setSheets(data.sheets ?? []);
      setSheetIndex(data.sheetIndex ?? 0);
      setMapping(data.mapping);
      setPreviewRows(data.preview?.rows ?? []);
      setSummary(data.preview?.summary ?? { total: 0, create: 0, update: 0, skip: 0, error: 0 });
      setStep(2);
    } catch {
      toast.error("Failed to upload file for preview");
    } finally {
      setBusy(false);
    }
  }

  async function commitImport() {
    if (!file) return;
    setBusy(true);
    try {
      const res = await fetch("/api/org/import", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({
          action: "commit",
          fileName: file.name,
          category,
          rows: previewRows,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error ?? "Import failed");
        return;
      }
      setResult(data);
      setStep(4);
      toast.success(`Imported ${data.createdCount} master record(s)`);
      await onCommitted();
    } catch {
      toast.error("Failed to commit import");
    } finally {
      setBusy(false);
    }
  }

  async function seedBuiltIn() {
    setBusy(true);
    try {
      const res = await fetch("/api/org/import", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({ action: "seedPositions" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error ?? "Could not import Employee Positions");
        return;
      }
      setResult(data);
      setStep(4);
      toast.success(`Imported ${data.createdCount} Employee Positions (${data.skippedCount} already existed)`);
      await onCommitted();
    } catch {
      toast.error("Failed to import Employee Positions");
    } finally {
      setBusy(false);
    }
  }

  function downloadErrors() {
    if (!result?.errors?.length) return;
    const csv = ["Row,Message", ...result.errors.map((e) => `${e.rowNumber},"${e.message.replace(/"/g, '""')}"`)].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${result.importCode}-errors.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeHeaders = sheets[sheetIndex]?.headers ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent
        title="Import Master Data (CSV / Excel)"
        description="Upload departments, sections, designations, divisions, floors, locations, shifts, cost centers, or geo-tracking options."
        className="max-w-4xl"
      >
        {/* Stepper */}
        <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3 text-xs">
          {[
            { n: 1, label: "1. Category & Upload" },
            { n: 2, label: "2. Sheet & Mapping" },
            { n: 3, label: "3. Preview & Validate" },
            { n: 4, label: "4. Complete" },
          ].map((s) => (
            <span
              key={s.n}
              className={cn(
                "rounded-md px-2.5 py-1 font-medium",
                step === s.n ? "bg-brand-700 text-white" : step > s.n ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500",
              )}
            >
              {s.label}
            </span>
          ))}
        </div>

        {step === 1 ? (
          <div className="space-y-4">
            <div>
              <label className="field-label text-xs">Import Category</label>
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) {
                  setFile(f);
                  void runPreview(f);
                }
              }}
              className={cn(
                "flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors",
                dragging ? "border-brand-500 bg-brand-50/50" : "border-slate-300 bg-slate-50/50",
              )}
            >
              <FileSpreadsheet className="mb-2 h-8 w-8 text-brand-600" />
              <p className="text-sm font-medium text-slate-800">Drag &amp; drop your .csv, .xlsx, or .xls file here</p>
              <p className="mt-1 text-xs text-slate-500">Maximum 15 MB · Nothing is saved until you review and confirm</p>
              <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800">
                <Upload className="h-3.5 w-3.5" /> Choose File
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setFile(f);
                      void runPreview(f);
                    }
                  }}
                />
              </label>
              {busy ? <p className="mt-3 text-xs text-brand-700">Reading and validating file…</p> : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => window.location.assign("/api/org/import?template=1")}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline"
                >
                  <Download className="h-3.5 w-3.5" /> Download Excel Import Template
                </button>
                <Button variant="outline" size="sm" loading={busy} onClick={() => void seedBuiltIn()}>
                  Import All 166 Employee Positions Now
                </Button>
              </div>
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <span>
                File: <strong>{file?.name}</strong> ({((file?.size ?? 0) / 1024).toFixed(1)} KB)
              </span>
              {sheets.length > 1 ? (
                <Select
                  value={String(sheetIndex)}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    if (file) void runPreview(file, idx);
                  }}
                  className="h-8 w-auto text-xs"
                >
                  {sheets.map((s, idx) => (
                    <option key={s.name} value={idx}>
                      Sheet: {s.name} ({s.rowCount} rows)
                    </option>
                  ))}
                </Select>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ["name", "Name / Employee Position *"],
                  ["category", "Category"],
                  ["isActive", "Is Active"],
                  ["code", "Code"],
                  ["department", "Parent Department"],
                  ["location", "Store / Location"],
                  ["floor", "Floor"],
                  ["section", "Parent Section"],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="field-label text-xs">{label}</label>
                  <Select
                    value={mapping[field]}
                    onChange={(e) => setMapping((m) => ({ ...m, [field]: e.target.value }))}
                    className="h-9 text-xs"
                  >
                    <option value="">Not mapped</option>
                    {activeHeaders.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>

            <div className="flex justify-between border-t border-slate-100 pt-3">
              <Button variant="outline" size="sm" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button
                size="sm"
                loading={busy}
                onClick={async () => {
                  if (file) {
                    await runPreview(file, sheetIndex, mapping);
                    setStep(3);
                  }
                }}
              >
                Validate &amp; Preview
              </Button>
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 text-xs">
              <div className="rounded-lg border border-slate-200 p-2.5">
                <p className="text-slate-500">Total rows</p>
                <p className="text-base font-semibold text-slate-900">{summary.total}</p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5">
                <p className="text-emerald-700">New (CREATE)</p>
                <p className="text-base font-semibold text-emerald-800">{summary.create}</p>
              </div>
              <div className="rounded-lg border border-brand-200 bg-brand-50/60 p-2.5">
                <p className="text-brand-700">Update</p>
                <p className="text-base font-semibold text-brand-800">{summary.update}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <p className="text-slate-600">Skip (Existing)</p>
                <p className="text-base font-semibold text-slate-800">{summary.skip}</p>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-2.5">
                <p className="text-rose-700">Errors</p>
                <p className="text-base font-semibold text-rose-800">{summary.error}</p>
              </div>
            </div>

            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-xs">
                <thead className="table-head sticky top-0">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Action</th>
                    <th className="px-3 py-2">Status / Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewRows.slice(0, 200).map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="px-3 py-2 tabular-nums text-slate-500">{r.rowNumber}</td>
                      <td className="px-3 py-2">{r.category}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{r.name || "—"}</td>
                      <td className="px-3 py-2">
                        <Badge tone={r.action === "CREATE" ? "green" : r.action === "ERROR" ? "red" : "slate"}>{r.action}</Badge>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{r.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-between border-t border-slate-100 pt-3">
              <Button variant="outline" size="sm" onClick={() => setStep(2)}>
                Back to Mapping
              </Button>
              <Button size="sm" loading={busy} disabled={summary.create + summary.update === 0} onClick={() => void commitImport()}>
                Confirm &amp; Import ({summary.create + summary.update})
              </Button>
            </div>
          </div>
        ) : null}

        {step === 4 && result ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900">
              <p className="font-semibold">Import completed ({result.importCode})</p>
              <p className="mt-1 text-xs">
                Processed {result.total} rows: {result.createdCount} created, {result.updatedCount} updated, {result.skippedCount} skipped,{" "}
                {result.failedCount} failed.
              </p>
            </div>
            {result.errors.length > 0 ? (
              <Button variant="outline" size="sm" onClick={downloadErrors}>
                <Download className="h-3.5 w-3.5" /> Download Error Report ({result.errors.length})
              </Button>
            ) : null}
            <div className="flex justify-end">
              <Button size="sm" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function OrgImportHistoryDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetch("/api/org/import?history=1", { headers: { "x-requested-with": "bsc-hrms" }, cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setRows(Array.isArray(d.imports) ? d.imports : []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Master Data Import History" description="Recent CSV and Excel imports into Departments, Sections, and Positions." className="max-w-4xl">
        <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-xs">
            <thead className="table-head sticky top-0">
              <tr>
                <th className="px-3 py-2">Code</th>
                <th className="px-3 py-2">File</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Uploaded By</th>
                <th className="px-3 py-2">Date (IST)</th>
                <th className="px-3 py-2 text-right">Created / Skip / Fail</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    Loading history…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    No master-data imports recorded yet.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={String(r.id)}>
                    <td className="px-3 py-2 font-mono">{String(r.importCode)}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">{String(r.fileName)}</td>
                    <td className="px-3 py-2">{String(r.category)}</td>
                    <td className="px-3 py-2">{String(r.uploadedByName ?? "—")}</td>
                    <td className="px-3 py-2 tabular-nums">{formatDisplayDateTime(String(r.createdAt ?? ""))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {Number(r.createdCount)} / {Number(r.skippedCount)} / {Number(r.failedCount)}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={r.status === "COMMITTED" ? "green" : "red"}>{String(r.status)}</Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex justify-end">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            <X className="h-3.5 w-3.5" /> Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
