"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Info, Loader2, Pencil, RefreshCw, UploadCloud, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { ApiError, ErrorBanner, MONTH_NAMES, Notice, PageHeader, Pagination, StateBadge, TableSkeleton, apiGet, apiSend, dateTime, download, money, useLunchMeta, yearOptions } from "./shared";

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = ".xlsx,.xls,.csv";

type ImportInfo = {
  id: number;
  importCode: string;
  fileName: string;
  fileSize: number;
  fileFormat: string;
  sheetName: string | null;
  status: "PREVIEWED" | "COMMITTED" | "DISCARDED" | "FAILED";
  duplicateMode: string | null;
  totalRows: number;
  insertedRows: number;
  updatedRows: number;
  skippedRows: number;
  rejectedRows: number;
  totalAmount: number;
  errorMessage: string | null;
  uploadedByName: string | null;
  committedByName: string | null;
  uploadedAt: string;
  committedAt: string | null;
  hasFile: boolean;
};

type ImportRow = {
  rowNumber: number;
  input: Record<string, string>;
  employeeCode: string | null;
  employeeName: string | null;
  employeeId: number | null;
  locationName: string | null;
  periodYear: number | null;
  periodMonth: number | null;
  recordDate: string | null;
  lunchAmount: number | null;
  eligibleDays: number | null;
  amountPaid: number | null;
  remarks: string | null;
  status: "VALID" | "INVALID" | "DUPLICATE" | "EXISTING";
  existingRecordId: number | null;
  existing: { lunchAmount: number | null; amountPaid: number | null; eligibleDays: number | null } | null;
  unchanged: boolean;
  errors: string[];
  warnings: string[];
  edited: boolean;
  outcome: string | null;
  recordId: number | null;
};

export type ImportDetail = {
  import: ImportInfo;
  counts: { total: number; valid: number; invalid: number; duplicate: number; newRecords: number; existing: number; toUpdate: number; unchanged: number; warnings: number; totalAmount: number };
  mapping: {
    headers: string[];
    sheets: string[];
    sheetName: string | null;
    current: Record<string, string>;
    manual: boolean;
    unmatched: string[];
    informational: string[];
    fields: { key: string; label: string; required: boolean }[];
    defaultPeriod: { year: number; month: number } | null;
  };
  notices: string[];
  problems: string[];
  category: string;
  page: number;
  pageSize: number;
  rowTotal: number;
  rows: ImportRow[];
};

const CATEGORIES = [
  ["all", "All rows"],
  ["valid", "Valid"],
  ["invalid", "Invalid"],
  ["duplicate", "Duplicate / existing"],
  ["update", "Will update"],
  ["warnings", "Warnings"],
] as const;

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

const ROW_TONE: Record<ImportRow["status"], "green" | "red" | "amber" | "blue"> = { VALID: "green", INVALID: "red", DUPLICATE: "amber", EXISTING: "blue" };

function rowLabel(r: ImportRow): string {
  if (r.status === "VALID") return "New";
  if (r.status === "INVALID") return "Invalid";
  if (r.status === "DUPLICATE") return "Duplicate in file";
  return r.unchanged ? "Already saved" : "Matches saved record";
}

/** Upload with progress: fetch() cannot report upload progress, XHR can. */
function uploadWithProgress(form: FormData, onProgress: (pct: number) => void): Promise<ImportDetail> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/lunch/imports");
    xhr.setRequestHeader("x-requested-with", "bsc-hrms");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      const body = xhr.response as (ImportDetail & { error?: string; details?: unknown }) | null;
      if (xhr.status >= 200 && xhr.status < 300 && body) resolve(body);
      else reject(new ApiError(body?.error ?? `Upload failed (${xhr.status})`, xhr.status, body?.details));
    };
    xhr.onerror = () => reject(new ApiError("The upload failed. Check your connection and try again.", 0));
    xhr.send(form);
  });
}

// ---------------------------------------------------------------------------
// Step 1: upload
// ---------------------------------------------------------------------------

function UploadStep({ onUploaded, years }: { onUploaded: (d: ImportDetail) => void; years: number[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [templateBusy, setTemplateBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function choose(f: File | null | undefined) {
    setError(null);
    if (!f) return;
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) {
      setFile(null);
      setFileError("Only Excel (.xlsx, .xls) and .csv files can be imported");
      return;
    }
    if (f.size === 0) {
      setFile(null);
      setFileError("The file is empty");
      return;
    }
    if (f.size > MAX_BYTES) {
      setFile(null);
      setFileError(`The file is ${formatBytes(f.size)}; the limit is 10 MB`);
      return;
    }
    setFileError(null);
    setFile(f);
  }

  const periodIncomplete = (year && !month) || (!year && month);

  async function upload() {
    if (!file || periodIncomplete) return;
    const form = new FormData();
    form.append("file", file);
    if (year && month) {
      form.append("year", year);
      form.append("month", month);
    }
    setProgress(0);
    setError(null);
    try {
      const detail = await uploadWithProgress(form, setProgress);
      toast.success(`${detail.import.fileName} read: ${detail.counts.total} row(s) to review`);
      onUploaded(detail);
    } catch (e) {
      setError((e as Error).message);
      setProgress(null);
    }
  }

  async function template(prefill: boolean) {
    setTemplateBusy(prefill ? "prefill" : "blank");
    const now = new Date();
    const y = year || String(now.getFullYear());
    const m = month || String(now.getMonth() + 1);
    try {
      await download(`/api/lunch/imports?template=1&year=${y}&month=${m}${prefill ? "&prefill=1" : ""}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTemplateBusy(null);
    }
  }

  const busy = progress !== null;
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
      <div className="card space-y-4 p-5">
        <div
          role="button"
          tabIndex={0}
          aria-label="Choose a file to upload"
          onClick={() => !busy && input.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !busy) {
              e.preventDefault();
              input.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!busy) choose(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors",
            dragging ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-slate-50 hover:border-brand-400 hover:bg-brand-50/40",
            busy && "cursor-not-allowed opacity-70",
          )}
        >
          <UploadCloud className="h-10 w-10 text-brand-600" aria-hidden />
          <p className="mt-3 text-sm font-medium text-slate-900">Drag and drop the lunch amount sheet here</p>
          <p className="mt-1 text-sm text-slate-500">
            or <span className="font-medium text-brand-700 underline">browse</span> for a file · .xlsx, .xls or .csv · up to 10 MB
          </p>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        {fileError ? <p className="field-error">{fileError}</p> : null}
        {file ? (
          <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
            <FileSpreadsheet className="h-6 w-6 shrink-0 text-emerald-600" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-900">{file.name}</p>
              <p className="text-xs text-slate-500">{formatBytes(file.size)}</p>
            </div>
            {!busy ? (
              <button type="button" onClick={() => setFile(null)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Remove file">
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        ) : null}

        <Field label="Lunch month for rows without a month" hint="Used only when the sheet has no month column, or a row leaves it blank" error={periodIncomplete ? "Choose both the month and the year, or neither" : undefined}>
          <div className="flex max-w-sm gap-2">
            <Select aria-label="Default month" value={month} onChange={(e) => setMonth(e.target.value)} disabled={busy}>
              <option value="">Month</option>
              {MONTH_NAMES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
            <Select aria-label="Default year" value={year} onChange={(e) => setYear(e.target.value)} disabled={busy}>
              <option value="">Year</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </div>
        </Field>

        {busy ? (
          <div aria-live="polite">
            <div className="flex justify-between text-xs text-slate-600">
              <span>{progress! < 100 ? "Uploading…" : "Reading and checking every row…"}</span>
              <span className="tabular-nums">{progress}%</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100}>
              <div className={cn("h-full rounded-full bg-brand-600 transition-all", progress === 100 && "animate-pulse")} style={{ width: `${progress}%` }} />
            </div>
          </div>
        ) : null}
        {error ? <ErrorBanner message={error} /> : null}
        <div className="flex justify-end">
          <Button onClick={upload} disabled={!file || !!periodIncomplete} loading={busy}>
            Upload and preview
          </Button>
        </div>
      </div>

      <aside className="card space-y-3 p-5 text-sm">
        <h2 className="font-semibold text-slate-900">Before you upload</h2>
        <ul className="list-disc space-y-1.5 pl-5 text-slate-600">
          <li>
            Required columns: <strong>Employee ID</strong> and <strong>Lunch Amount</strong>.
          </li>
          <li>Optional: Employee Name, Location, Month, Year, Eligible Days, Amount Paid, Record Date, Remarks.</li>
          <li>Column names are matched automatically; you can change the matching in the next step.</li>
          <li>Nothing is saved until you review the preview and confirm.</li>
        </ul>
        <div className="flex flex-col gap-2 pt-2">
          <Button variant="outline" size="sm" loading={templateBusy === "blank"} onClick={() => template(false)}>
            <Download className="h-3.5 w-3.5" /> Blank template
          </Button>
          <Button variant="outline" size="sm" loading={templateBusy === "prefill"} onClick={() => template(true)} title="Template listing every active employee in your access">
            <Download className="h-3.5 w-3.5" /> Template with employees
          </Button>
        </div>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 2: mapping
// ---------------------------------------------------------------------------

function MappingPanel({ detail, onChange, years }: { detail: ImportDetail; onChange: (d: ImportDetail) => void; years: number[] }) {
  const m = detail.mapping;
  const [mapping, setMapping] = useState<Record<string, string>>(m.current);
  const [sheet, setSheet] = useState(m.sheetName ?? "");
  const [year, setYear] = useState(m.defaultPeriod ? String(m.defaultPeriod.year) : "");
  const [month, setMonth] = useState(m.defaultPeriod ? String(m.defaultPeriod.month) : "");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(detail.problems.length > 0);

  // Reset the form only when the saved mapping changes, not when another page of rows loads.
  const savedKey = JSON.stringify([m.current, m.sheetName, detail.problems]);
  useEffect(() => {
    const [current, sheetName, problems] = JSON.parse(savedKey) as [Record<string, string>, string | null, string[]];
    setMapping(current);
    setSheet(sheetName ?? "");
    if (problems.length) setOpen(true);
  }, [savedKey]);

  const used = Object.values(mapping).filter(Boolean);
  const dupColumn = used.find((v, i) => used.indexOf(v) !== i);
  const periodIncomplete = (year && !month) || (!year && month);

  async function apply() {
    setBusy(true);
    try {
      const sheetChanged = sheet !== (m.sheetName ?? "");
      const d = await apiSend<ImportDetail>(`/api/lunch/imports/${detail.import.id}`, "POST", {
        action: "remap",
        mapping: sheetChanged ? null : mapping,
        sheetName: sheet || null,
        year: year || null,
        month: month || null,
      });
      onChange(d);
      toast.success(d.problems.length ? "Mapping saved, but some required columns are still missing" : `Rows checked again: ${d.counts.valid} valid, ${d.counts.invalid} invalid`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-4 py-3 text-left" aria-expanded={open}>
        <span>
          <span className="text-sm font-semibold text-slate-900">Column mapping</span>
          <span className="ml-2 text-xs text-slate-500">
            {m.manual ? "Set manually" : "Matched automatically"} · sheet “{m.sheetName}” · {m.headers.length} column(s)
          </span>
        </span>
        <span className="text-xs font-medium text-brand-700">{open ? "Hide" : "Review or change"}</span>
      </button>
      {open ? (
        <div className="space-y-4 border-t border-slate-100 px-4 py-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {m.sheets.length > 1 ? (
              <Field label="Sheet" hint="Changing the sheet matches its columns again">
                <Select value={sheet} onChange={(e) => setSheet(e.target.value)}>
                  {m.sheets.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label="Default lunch month" hint="For rows without a month" error={periodIncomplete ? "Choose both or neither" : undefined}>
              <div className="flex gap-2">
                <Select aria-label="Default month" value={month} onChange={(e) => setMonth(e.target.value)}>
                  <option value="">Month</option>
                  {MONTH_NAMES.map((mn, i) => (
                    <option key={mn} value={i + 1}>
                      {mn}
                    </option>
                  ))}
                </Select>
                <Select aria-label="Default year" value={year} onChange={(e) => setYear(e.target.value)}>
                  <option value="">Year</option>
                  {[...new Set([...years, ...(m.defaultPeriod ? [m.defaultPeriod.year] : [])])].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </Select>
              </div>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {m.fields.map((f) => (
              <Field key={f.key} label={f.label} required={f.required}>
                <Select
                  value={mapping[f.key] ?? ""}
                  disabled={sheet !== (m.sheetName ?? "")}
                  onChange={(e) => setMapping((x) => ({ ...x, [f.key]: e.target.value }))}
                  className={cn(f.required && !mapping[f.key] && "border-red-300")}
                >
                  <option value="">— Not in this sheet —</option>
                  {m.headers.map((h, i) =>
                    h ? (
                      <option key={`${h}-${i}`} value={h}>
                        {h}
                      </option>
                    ) : null,
                  )}
                </Select>
              </Field>
            ))}
          </div>
          {dupColumn ? <p className="field-error">The column “{dupColumn}” is mapped to more than one field.</p> : null}
          <div className="flex justify-end">
            <Button size="sm" onClick={apply} loading={busy} disabled={!!dupColumn || !!periodIncomplete}>
              <RefreshCw className="h-3.5 w-3.5" /> Apply and check again
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Row correction
// ---------------------------------------------------------------------------

function RowEditor({ detail, row, onClose, onSaved }: { detail: ImportDetail; row: ImportRow; onClose: () => void; onSaved: (d: ImportDetail) => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(detail.mapping.fields.map((f) => [f.key, row.input[f.key] ?? ""])));
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiSend<{ row: { rowNumber: number; status: string; errors: string[] }; detail: ImportDetail }>(`/api/lunch/imports/${detail.import.id}`, "POST", {
        action: "editRow",
        rowNumber: row.rowNumber,
        values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim() === "" ? null : v.trim()])),
      });
      if (res.row.status === "INVALID") toast.error(`Row ${row.rowNumber} still has problems: ${res.row.errors.join("; ")}`);
      else toast.success(`Row ${row.rowNumber} corrected`);
      onSaved(res.detail);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {row.errors.length ? (
        <ul className="space-y-1 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {row.errors.map((er) => (
            <li key={er}>{er}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-slate-500">The correction is saved with this import only; the uploaded file is not changed. Blank fields fall back to the default month or the employee master.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {detail.mapping.fields.map((f) => (
          <Field key={f.key} label={f.label} required={f.required}>
            <Input value={values[f.key] ?? ""} maxLength={500} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
          </Field>
        ))}
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          Save and check row
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Step 2 & 3: review and result
// ---------------------------------------------------------------------------

export function ImportReview({ initial, onRestart }: { initial: ImportDetail; onRestart?: () => void }) {
  const { data: meta } = useLunchMeta();
  const [detail, setDetail] = useState(initial);
  const [category, setCategory] = useState(initial.category || "all");
  const [page, setPage] = useState(1);
  const [loadingRows, setLoadingRows] = useState(false);
  const [editRow, setEditRow] = useState<ImportRow | null>(null);
  const [mode, setMode] = useState<"SKIP" | "UPDATE" | "">("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const years = yearOptions(meta);
  const id = detail.import.id;
  const canImport = meta?.permissions.import ?? false;

  const load = useCallback(
    async (cat: string, p: number) => {
      setLoadingRows(true);
      try {
        setDetail(await apiGet<ImportDetail>(`/api/lunch/imports/${id}?category=${cat}&page=${p}&pageSize=50`));
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setLoadingRows(false);
      }
    },
    [id],
  );

  function replace(d: ImportDetail) {
    // Results from actions come back on page 1 of "all"; keep the user's view.
    if (category === "all" && page === 1) setDetail(d);
    else load(category, page);
  }

  async function commit() {
    setBusy("commit");
    try {
      const d = await apiSend<ImportDetail>(`/api/lunch/imports/${id}`, "POST", { action: "commit", duplicateMode: mode || null });
      setDetail(d);
      setCategory("all");
      setPage(1);
      toast.success(`Import complete: ${d.import.insertedRows} added, ${d.import.updatedRows} updated`);
    } catch (e) {
      const err = e as ApiError;
      toast.error(err.message);
      if (err.status === 409 && (err.details as { refreshed?: boolean } | undefined)?.refreshed) load(category, page);
    } finally {
      setBusy(null);
    }
  }

  async function discard() {
    setBusy("discard");
    try {
      const d = await apiSend<ImportDetail>(`/api/lunch/imports/${id}`, "POST", { action: "discard" });
      setDetail(d);
      setConfirmDiscard(false);
      toast.success("Import discarded. Nothing was saved.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function get(url: string, key: string) {
    setBusy(key);
    try {
      await download(url);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const imp = detail.import;
  const c = detail.counts;
  const previewing = imp.status === "PREVIEWED";
  const blocked = detail.problems.length > 0;
  const willAdd = c.newRecords;
  const willUpdate = mode === "UPDATE" ? c.toUpdate : 0;
  const needsMode = c.toUpdate > 0;
  const nothingToDo = willAdd + willUpdate === 0;
  // "duplicate" counts in-file repeats plus rows matching saved records.
  const willSkip = c.duplicate - c.existing + (mode === "UPDATE" ? c.unchanged : c.existing);

  const summary: [string, number, string][] = [
    ["Total rows", c.total, "text-slate-900"],
    ["Valid", c.valid, "text-emerald-700"],
    ["Invalid", c.invalid, "text-red-700"],
    ["Duplicate", c.duplicate, "text-amber-700"],
    ["New records", c.newRecords, "text-brand-700"],
    ["Existing to update", c.toUpdate, "text-blue-700"],
  ];

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
        <FileSpreadsheet className="h-6 w-6 text-emerald-600" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{imp.fileName}</p>
          <p className="text-xs text-slate-500">
            {imp.importCode} · {formatBytes(imp.fileSize)} · uploaded {dateTime(imp.uploadedAt)} by {imp.uploadedByName ?? "—"}
          </p>
        </div>
        <StateBadge
          state={imp.status}
          colour={imp.status === "COMMITTED" ? "green" : imp.status === "PREVIEWED" ? "blue" : imp.status === "FAILED" ? "red" : "grey"}
          label={imp.status === "PREVIEWED" ? "Awaiting confirmation" : imp.status === "COMMITTED" ? "Imported" : imp.status === "DISCARDED" ? "Discarded" : "Failed"}
        />
        <div className="flex flex-wrap gap-2">
          {imp.hasFile && canImport ? (
            <Button variant="outline" size="sm" loading={busy === "file"} onClick={() => get(`/api/lunch/imports/${id}?file=1`, "file")}>
              <Download className="h-3.5 w-3.5" /> Original file
            </Button>
          ) : null}
          {c.invalid + c.duplicate + c.warnings > 0 ? (
            <Button variant="outline" size="sm" loading={busy === "errors"} onClick={() => get(`/api/lunch/imports/${id}?errors=1`, "errors")}>
              <Download className="h-3.5 w-3.5" /> Error report
            </Button>
          ) : null}
        </div>
      </div>

      {imp.status === "COMMITTED" ? (
        <div className="card border-emerald-200 bg-emerald-50/60 px-5 py-4">
          <p className="flex items-center gap-2 text-base font-semibold text-emerald-900">
            <CheckCircle2 className="h-5 w-5" /> Import complete
          </p>
          <p className="mt-1 text-sm text-emerald-900">
            {imp.insertedRows} record(s) added, {imp.updatedRows} updated, {imp.skippedRows} skipped, {imp.rejectedRows} rejected · confirmed {dateTime(imp.committedAt)} by {imp.committedByName ?? "—"}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/dashboard/lunch-amount/records" className="inline-flex h-8 items-center rounded-lg bg-brand-700 px-3 text-xs font-medium text-white hover:bg-brand-800">
              View lunch records
            </Link>
            <Link href="/dashboard/lunch-amount/import/history" className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
              Import history
            </Link>
            {onRestart ? (
              <Button variant="outline" size="sm" onClick={onRestart}>
                Import another file
              </Button>
            ) : null}
          </div>
        </div>
      ) : imp.status === "DISCARDED" ? (
        <Notice tone="warning">
          This import was discarded and nothing was saved.{" "}
          {onRestart ? (
            <button type="button" className="font-medium underline" onClick={onRestart}>
              Upload a file
            </button>
          ) : null}
        </Notice>
      ) : null}
      {imp.errorMessage && previewing ? <ErrorBanner message={imp.errorMessage} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {summary.map(([label, n, tone]) => (
          <div key={label} className="card px-3 py-2.5">
            <p className="text-xs text-slate-500">{label}</p>
            <p className={cn("text-xl font-semibold tabular-nums", tone)}>{n.toLocaleString("en-IN")}</p>
          </div>
        ))}
      </div>

      {detail.problems.length ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" /> The sheet cannot be imported yet
          </p>
          <ul className="mt-1 list-disc pl-5">
            {detail.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {detail.notices.map((n) => (
        <Notice key={n}>
          <span className="inline-flex gap-1.5">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {n}
          </span>
        </Notice>
      ))}

      {previewing && canImport ? <MappingPanel detail={detail} onChange={replace} years={years} /> : null}

      <div className="card overflow-hidden">
        <div className="flex flex-wrap gap-1 border-b border-slate-100 px-3 pt-3" role="tablist" aria-label="Row categories">
          {CATEGORIES.map(([key, label]) => {
            const n = key === "all" ? c.total : key === "valid" ? c.valid : key === "invalid" ? c.invalid : key === "duplicate" ? c.duplicate : key === "update" ? c.toUpdate : c.warnings;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={category === key}
                onClick={() => {
                  setCategory(key);
                  setPage(1);
                  load(key, 1);
                }}
                className={cn(
                  "-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium",
                  category === key ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800",
                )}
              >
                {label} <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-xs tabular-nums text-slate-600">{n}</span>
              </button>
            );
          })}
        </div>
        {loadingRows ? (
          <TableSkeleton rows={6} cols={8} />
        ) : !detail.rows.length ? (
          <p className="px-6 py-10 text-center text-sm text-slate-500">No rows in this category.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold" title="Row number in the Excel sheet">
                    Row
                  </th>
                  <th className="px-3 py-2.5 font-semibold">Employee</th>
                  <th className="px-3 py-2.5 font-semibold">Location</th>
                  <th className="px-3 py-2.5 font-semibold">Month</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Days</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Paid</th>
                  <th className="px-3 py-2.5 font-semibold">Result</th>
                  <th className="px-3 py-2.5 font-semibold">Reason</th>
                  {previewing && canImport ? <th className="px-3 py-2.5" /> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detail.rows.map((r) => (
                  <tr key={r.rowNumber} className={cn(r.status === "INVALID" && "bg-red-50/40")}>
                    <td className="px-3 py-2 tabular-nums text-slate-500">
                      {r.rowNumber}
                      {r.edited ? (
                        <span className="ml-1 text-[10px] font-medium uppercase text-brand-700" title="Corrected in this import">
                          edited
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      <span className="block font-medium text-slate-900">{r.employeeName ?? r.input.employeeName ?? "—"}</span>
                      <span className="block text-xs text-slate-500">{r.employeeCode ?? r.input.employeeCode ?? "—"}</span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{r.locationName ?? r.input.location ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                      {r.periodYear && r.periodMonth ? `${MONTH_NAMES[r.periodMonth - 1].slice(0, 3)} ${r.periodYear}` : [r.input.month, r.input.year].filter(Boolean).join(" ") || "—"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.lunchAmount !== null ? money(r.lunchAmount) : (r.input.lunchAmount ?? "—")}
                      {r.existing && !r.unchanged && r.existing.lunchAmount !== r.lunchAmount ? (
                        <span className="block text-xs text-slate-500" title="Value saved now">
                          was {money(r.existing.lunchAmount)}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.eligibleDays ?? r.input.eligibleDays ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.amountPaid !== null ? money(r.amountPaid) : (r.input.amountPaid ?? "—")}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <StateBadge state={r.status} colour={ROW_TONE[r.status]} label={r.outcome ? r.outcome.toLowerCase() : rowLabel(r)} />
                    </td>
                    <td className="max-w-[22rem] px-3 py-2 text-xs">
                      {r.errors.map((e) => (
                        <p key={e} className="text-red-700">
                          {e}
                        </p>
                      ))}
                      {r.warnings.map((w) => (
                        <p key={w} className="text-amber-700">
                          {w}
                        </p>
                      ))}
                      {!r.errors.length && !r.warnings.length ? <span className="text-slate-400">—</span> : null}
                    </td>
                    {previewing && canImport ? (
                      <td className="px-3 py-2 text-right">
                        <button type="button" onClick={() => setEditRow(r)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="Correct this row" aria-label={`Correct row ${r.rowNumber}`}>
                          <Pencil className="h-4 w-4" />
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-slate-100 px-3 py-2">
          <Pagination
            page={page}
            pageSize={detail.pageSize}
            total={detail.rowTotal}
            onPage={(p) => {
              setPage(p);
              load(category, p);
            }}
          />
        </div>
      </div>

      {previewing && canImport ? (
        <div className="card sticky bottom-3 z-10 space-y-3 px-4 py-4 shadow-overlay">
          {needsMode ? (
            <fieldset>
              <legend className="text-sm font-medium text-slate-900">{c.toUpdate} row(s) match lunch records that are already saved with different values. What should happen to them?</legend>
              <div className="mt-2 flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" name="mode" checked={mode === "SKIP"} onChange={() => setMode("SKIP")} /> Skip them and keep the saved values
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="mode" checked={mode === "UPDATE"} onChange={() => setMode("UPDATE")} /> Update the saved records with the sheet values
                </label>
              </div>
            </fieldset>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              {blocked
                ? "Fix the column mapping above before importing."
                : nothingToDo
                  ? "There is nothing new to save from this sheet."
                  : `Will add ${willAdd} new record(s)${willUpdate ? ` and update ${willUpdate}` : ""}. ${c.invalid ? `${c.invalid} invalid row(s) will not be imported. ` : ""}${willSkip ? `${willSkip} duplicate or already-saved row(s) will be skipped.` : ""}`}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setConfirmDiscard(true)} disabled={!!busy}>
                Cancel import
              </Button>
              <Button onClick={commit} loading={busy === "commit"} disabled={blocked || nothingToDo || (needsMode && !mode) || !!busy}>
                Confirm and save
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <Dialog open={editRow !== null} onOpenChange={(o) => (!o ? setEditRow(null) : undefined)}>
        {editRow ? (
          <DialogContent title={`Correct row ${editRow.rowNumber}`} className="max-w-2xl">
            <RowEditor
              detail={detail}
              row={editRow}
              onClose={() => setEditRow(null)}
              onSaved={(d) => {
                setEditRow(null);
                replace(d);
              }}
            />
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog open={confirmDiscard} onOpenChange={(o) => (!o && busy !== "discard" ? setConfirmDiscard(false) : undefined)}>
        {confirmDiscard ? (
          <DialogContent title="Cancel this import?" className="max-w-md">
            <p className="text-sm text-slate-600">No lunch records will be saved from {imp.fileName}. The upload stays in the import history as discarded.</p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirmDiscard(false)} disabled={busy === "discard"}>
                Keep reviewing
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={busy === "discard"}
                onClick={discard}
              >
                Discard import
              </Button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

export function ImportWizard() {
  const { data: meta } = useLunchMeta();
  const [detail, setDetail] = useState<ImportDetail | null>(null);
  const [resuming, setResuming] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // ?id=<importId> reopens an import that is still awaiting confirmation.
  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get("id"));
    if (!Number.isInteger(id) || id <= 0) return;
    setResuming(id);
    apiGet<ImportDetail>(`/api/lunch/imports/${id}`)
      .then(setDetail)
      .catch((e: Error) => setError(e.message))
      .finally(() => setResuming(null));
  }, []);

  function show(d: ImportDetail) {
    setDetail(d);
    window.history.replaceState(null, "", `${window.location.pathname}?id=${d.import.id}`);
  }

  function restart() {
    setDetail(null);
    setError(null);
    window.history.replaceState(null, "", window.location.pathname);
  }

  const steps = ["Upload", "Review and correct", "Confirm"];
  const step = !detail ? 0 : detail.import.status === "PREVIEWED" ? 1 : 2;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Excel upload / import"
        subtitle="Upload a lunch amount sheet, review every row, then confirm. Nothing is saved before you confirm."
        actions={
          <Link href="/dashboard/lunch-amount/import/history" className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Import history
          </Link>
        }
      />
      <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Import steps">
        {steps.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <span
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
                i < step ? "bg-emerald-600 text-white" : i === step ? "bg-brand-700 text-white" : "bg-slate-200 text-slate-600",
              )}
              aria-current={i === step ? "step" : undefined}
            >
              {i < step ? "✓" : i + 1}
            </span>
            <span className={cn(i === step ? "font-medium text-slate-900" : "text-slate-500")}>{s}</span>
            {i < steps.length - 1 ? <span className="mx-1 h-px w-8 bg-slate-300" aria-hidden /> : null}
          </li>
        ))}
      </ol>
      {error ? <ErrorBanner message={error} /> : null}
      {resuming ? (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Opening import…
        </p>
      ) : detail ? (
        <ImportReview key={detail.import.id} initial={detail} onRestart={restart} />
      ) : (
        <UploadStep onUploaded={show} years={yearOptions(meta)} />
      )}
    </div>
  );
}
