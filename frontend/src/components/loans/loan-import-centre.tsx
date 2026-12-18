"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Search,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { MasterLoanRegisterTable } from "./master-loan-register-table";

type PreviewRow = {
  fileName?: string;
  row: number;
  valid: boolean;
  saved: boolean;
  reviewRequired?: boolean;
  isNewLoan?: boolean;
  loanMonth?: string;
  employeeCode?: string;
  employeeName?: string;
  loanReference?: string;
  loanAmount?: number;
  emiAmount?: number;
  totalDeduction?: number;
  balance?: number;
  loanStatus?: "CLEAR LOAN" | "NOT CLEAR";
  amount?: number;
  remarks?: string;
  message?: string;
  error?: string;
};

type FileSummary = {
  fileName: string;
  fileSize: number;
  sheetName: string;
  cycle: number;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  importedRows: number;
  updatedRows: number;
  batchId?: number;
  batchCode?: string;
};

type BatchHistoryItem = {
  id: number;
  batchCode: string;
  fileName: string;
  fileSize: number;
  sheetName: string | null;
  cycleStartYear: number | null;
  totalRows: number;
  validRows: number;
  importedRows: number;
  updatedRows: number;
  rejectedRows: number;
  status: string;
  errorSummary: string | null;
  uploadedBy: string;
  createdAt: string;
  hasSourceFile: boolean;
};

const TABS = [
  { id: "excel", label: "Excel Import" },
  { id: "bulk", label: "Bulk Loan Import" },
  { id: "emi", label: "Monthly EMI Import" },
  { id: "update", label: "Loan Data Update" },
  { id: "register", label: "Employee Loan Register" },
  { id: "recovery", label: "EMI Recovery Register" },
  { id: "history", label: "Import History" },
] as const;

function currentCycle(): number {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" })
    .format(new Date())
    .split("-")
    .map(Number);
  return m >= 2 ? y : y - 1;
}

const yy = (y: number) => String(y % 100).padStart(2, "0");
const formatInr = (n: number | undefined) =>
  n === undefined ? "—" : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

export function LoanImportCentre({ permissions }: { permissions: string[] }) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nowCycle = useMemo(currentCycle, []);

  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("excel");
  const [cycle, setCycle] = useState(nowCycle);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");

  const [notices, setNotices] = useState<string[]>([]);
  const [detectedMonths, setDetectedMonths] = useState<{ key: string; label: string }[]>([]);
  const [skippedSummaryRows, setSkippedSummaryRows] = useState(0);
  const [fileSummaries, setFileSummaries] = useState<FileSummary[]>([]);
  const [results, setResults] = useState<PreviewRow[]>([]);
  const [totals, setTotals] = useState<{ loanAmount: number; deduction: number; balance: number } | null>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [batchIds, setBatchIds] = useState<number[]>([]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "valid" | "invalid">("all");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [history, setHistory] = useState<BatchHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [registerRefreshKey, setRegisterRefreshKey] = useState(0);
  const [columnMappingPrompt, setColumnMappingPrompt] = useState<{
    fileName: string;
    sheetName: string;
    headers: string[];
    sampleRows: string[][];
    expectedColumns: string[];
  } | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/loans/excel?history=1");
      if (res.ok) {
        const data = await res.json();
        setHistory(Array.isArray(data.batches) ? data.batches : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function addFiles(incoming: FileList | File[]) {
    const validExt = [".xlsx", ".xls", ".csv"];
    const next: File[] = [];
    for (const f of Array.from(incoming)) {
      const lower = f.name.toLowerCase();
      if (!validExt.some((ext) => lower.endsWith(ext))) {
        setError(`Unsupported file '${f.name}'. Only .xlsx, .xls and .csv files are allowed.`);
        continue;
      }
      next.push(f);
    }
    if (next.length > 0) {
      setFiles((prev) => {
        const existingKeys = new Set(prev.map((p) => `${p.name}:${p.size}`));
        return [...prev, ...next.filter((n) => !existingKeys.has(`${n.name}:${n.size}`))];
      });
      setPreviewReady(false);
      setResults([]);
      setFileSummaries([]);
      setColumnMappingPrompt(null);
      setColumnMapping({});
      setError("");
      setBanner("");
    }
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setPreviewReady(false);
    setResults([]);
    setFileSummaries([]);
    setColumnMappingPrompt(null);
    setColumnMapping({});
  }

  async function runImport(commit: boolean) {
    if (files.length === 0) return;
    setBusy(true);
    setError("");
    setBanner("");
    try {
      const form = new FormData();
      files.forEach((f) => form.append("files", f));
      form.set("commit", String(commit));
      form.set("cycle", String(cycle));
      if (columnMappingPrompt && Object.keys(columnMapping).length > 0) {
        form.set("columnMapping", JSON.stringify(columnMapping));
      }

      const res = await fetch("/api/loans/excel", {
        method: "POST",
        headers: { "x-requested-with": "bsc-hrms" },
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Import failed");

      if (data.needsColumnMapping) {
        const expectedCols: string[] = Array.isArray(data.expectedColumns) ? data.expectedColumns : [];
        const foundHeaders: string[] = Array.isArray(data.headers) ? data.headers : [];
        const guessed: Record<string, string> = {};
        for (const h of foundHeaders) {
          const upper = h.toUpperCase().trim();
          const exact = expectedCols.find((e) => e.toUpperCase() === upper);
          if (exact) guessed[h] = exact;
        }
        setColumnMapping(guessed);
        setColumnMappingPrompt({
          fileName: String(data.fileName ?? ""),
          sheetName: String(data.sheetName ?? "Sheet1"),
          headers: foundHeaders,
          sampleRows: Array.isArray(data.sampleRows) ? data.sampleRows : [],
          expectedColumns: expectedCols,
        });
        setBanner("Different file format detected. Map the columns below and click Validate & Preview.");
        setPreviewReady(false);
        return;
      }

      setColumnMappingPrompt(null);
      setNotices(Array.isArray(data.notices) ? data.notices : []);
      setDetectedMonths(Array.isArray(data.detectedMonths) ? data.detectedMonths : []);
      setSkippedSummaryRows(Number(data.skippedSummaryRows ?? 0));
      setFileSummaries(Array.isArray(data.files) ? data.files : []);
      setResults(Array.isArray(data.results) ? data.results : []);
      setTotals(data.totals ?? null);
      setBatchIds(Array.isArray(data.batchIds) ? data.batchIds : []);
      setPage(1);

      const validCount = Number(data.validRows ?? 0);
      const invalidCount = Number(data.invalidRows ?? 0);

      if (commit) {
        setBanner(`Import completed: ${validCount} valid record(s) saved, ${invalidCount} rejected.`);
        setPreviewReady(false);
        setRegisterRefreshKey((k) => k + 1);
        await loadHistory();
        router.refresh();
      } else {
        setBanner(`Preview ready: ${validCount} valid record(s), ${invalidCount} needing review across ${files.length} file(s).`);
        setPreviewReady(validCount > 0 && invalidCount === 0);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to process Excel files");
      setPreviewReady(false);
    } finally {
      setBusy(false);
    }
  }

  function downloadErrorReport() {
    if (batchIds.length > 0) {
      window.location.href = `/api/loans/excel?batchId=${batchIds[0]}&errorReport=1`;
      return;
    }
    const invalid = results.filter((r) => !r.valid);
    const lines = [
      ["File", "Row", "Employee ID", "Employee Name", "Error"].join(","),
      ...invalid.map((r) =>
        [r.fileName ?? "", r.row, r.employeeCode ?? "", r.employeeName ?? "", r.error ?? ""]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(","),
      ),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "loan-import-error-report.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    return results.filter((r) => {
      if (statusFilter === "valid" && !r.valid) return false;
      if (statusFilter === "invalid" && r.valid) return false;
      if (!q) return true;
      return (
        (r.employeeCode ?? "").toLowerCase().includes(q) ||
        (r.employeeName ?? "").toLowerCase().includes(q) ||
        (r.loanReference ?? "").toLowerCase().includes(q) ||
        (r.fileName ?? "").toLowerCase().includes(q) ||
        (r.error ?? "").toLowerCase().includes(q)
      );
    });
  }, [results, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredResults.length / pageSize));
  const pageRows = filteredResults.slice((page - 1) * pageSize, page * pageSize);
  const cycles = [nowCycle - 2, nowCycle - 1, nowCycle, nowCycle + 1];

  return (
    <div className="space-y-6">
      {/* Section Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              tab === t.id ? "bg-brand-700 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Top Action & Template Bar */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Excel Import &amp; Export Centre</h2>
            <p className="text-xs text-slate-500">
              Supports single or multi-file .xlsx, .xls and .csv uploads with MONTH/MONTHS headers, date section groups, CLEAR / SHORT PERIOD statuses, and automatic monthly recovery calculation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={String(cycle)}
              onChange={(e) => {
                setCycle(Number(e.target.value));
                setPreviewReady(false);
              }}
              className="h-9 w-44 text-xs"
              aria-label="Monthly Recovery Year"
            >
              {cycles.map((c) => (
                <option key={c} value={c}>
                  Cycle: Feb-{yy(c)} to Oct-{yy(c + 1)}
                </option>
              ))}
            </Select>
            {permissions.includes("loans.export") ? (
              <a
                href={`/api/loans/excel?cycle=${cycle}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5 text-emerald-700" /> Export Excel
              </a>
            ) : null}
          </div>
        </div>

        {/* Excel Templates */}
        {permissions.includes("loans.export") ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
            <p className="text-xs font-semibold text-slate-700">Download Excel Templates</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {[
                { key: "1", label: `29-Col Master Register (Feb-${yy(cycle)} → Oct-${yy(cycle + 1)})` },
                { key: "applications", label: "New Loan Applications" },
                { key: "recovery", label: "Monthly EMI Recovery" },
                { key: "disbursement", label: "Bulk Loan Disbursement" },
                { key: "update", label: "Loan Data Update" },
                { key: "register", label: "Employee Loan Register" },
              ].map((tpl) => (
                <a
                  key={tpl.key}
                  href={`/api/loans/excel?template=${tpl.key}${tpl.key === "1" ? `&cycle=${cycle}` : ""}`}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-brand-700 hover:border-brand-300 hover:bg-brand-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" /> {tpl.label}
                </a>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {tab !== "history" ? (
        <>
          {/* Drag and Drop Multi-File Upload */}
          <div className="card p-5 space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors",
                dragging ? "border-brand-600 bg-brand-50/60" : "border-slate-300 bg-slate-50/50 hover:border-brand-400 hover:bg-slate-50",
              )}
            >
              <Upload className="h-8 w-8 text-brand-600" />
              <p className="mt-2 text-sm font-semibold text-slate-800">
                Drag &amp; drop one or multiple Excel / CSV workbooks here, or click to browse
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Supports .xlsx, .xls, and .csv up to 15 MB per file · Recognises MONTH / MONTHS &amp; multi-year sequences
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>

            {files.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700">Selected Files ({files.length})</p>
                  <button
                    type="button"
                    onClick={() => {
                      setFiles([]);
                      setResults([]);
                      setFileSummaries([]);
                      setPreviewReady(false);
                    }}
                    className="text-xs text-slate-500 hover:text-red-600"
                  >
                    Clear all
                  </button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {files.map((f, idx) => {
                    const summary = fileSummaries.find((s) => s.fileName === f.name);
                    return (
                      <div key={`${f.name}-${f.size}`} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-800">{f.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatSize(f.size)}
                            {summary ? ` · Sheet: ${summary.sheetName} · ${summary.validRows}/${summary.totalRows} valid` : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFile(idx)}
                          aria-label={`Remove ${f.name}`}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" onClick={() => void runImport(false)} disabled={busy || files.length === 0}>
                {busy ? "Validating..." : "Validate & Preview"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void runImport(true)}
                disabled={busy || !previewReady}
              >
                Confirm Import
              </Button>
              {results.some((r) => !r.valid) ? (
                <Button type="button" variant="outline" onClick={downloadErrorReport}>
                  <Download className="h-3.5 w-3.5" /> Download Error Report
                </Button>
              ) : null}
            </div>

            {error ? (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}
            {banner ? (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{banner}</span>
              </div>
            ) : null}
            {notices.map((n) => (
              <div key={n} className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{n}</span>
              </div>
            ))}
          </div>

          {/* Detected Monthly Sequence & Totals */}
          {results.length > 0 ? (
            <div className="card p-5 space-y-4">
              {detectedMonths.length > 0 ? (
                <div>
                  <p className="text-xs font-semibold text-slate-700">
                    Detected Monthly Periods ({detectedMonths.length})
                    {skippedSummaryRows > 0 ? ` · Skipped ${skippedSummaryRows} summary/total row(s)` : ""}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {detectedMonths.map((m) => (
                      <span key={m.key} className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                        {m.label}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {totals ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Total Loan Amount</p>
                    <p className="text-base font-bold text-slate-900">{formatInr(totals.loanAmount)}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Total Deduction</p>
                    <p className="text-base font-bold text-emerald-700">{formatInr(totals.deduction)}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Balance (DEDUCTION - LOAN AMT)</p>
                    <p className={cn("text-base font-bold", totals.balance < 0 ? "text-rose-700" : "text-emerald-700")}>
                      {formatInr(totals.balance)}
                    </p>
                  </div>
                </div>
              ) : null}

              {/* Preview Search & Filter */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Filter preview by Emp ID, name, loan ref, or error..."
                    className="h-9 pl-8 text-xs"
                  />
                </div>
                <Select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as "all" | "valid" | "invalid");
                    setPage(1);
                  }}
                  className="h-9 w-40 text-xs"
                >
                  <option value="all">All rows ({results.length})</option>
                  <option value="valid">Valid ({results.filter((r) => r.valid).length})</option>
                  <option value="invalid">Errors ({results.filter((r) => !r.valid).length})</option>
                </Select>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Month</th>
                      <th className="px-3 py-2">Emp No</th>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2 text-right">Loan Amt</th>
                      <th className="px-3 py-2 text-right">Deduction</th>
                      <th className="px-3 py-2 text-right">Balance</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pageRows.map((row, idx) => (
                      <tr key={`${row.fileName ?? ""}-${row.row}-${idx}`} className={row.valid ? "hover:bg-slate-50" : "bg-rose-50/40"}>
                        <td className="px-3 py-2 font-mono">{row.row}</td>
                        <td className="px-3 py-2 font-mono">{row.loanMonth ?? "—"}</td>
                        <td className="px-3 py-2 font-mono font-semibold">{row.employeeCode ?? "—"}</td>
                        <td className="px-3 py-2">{row.employeeName ?? "—"}</td>
                        <td className="px-3 py-2 text-right">{formatInr(row.loanAmount)}</td>
                        <td className="px-3 py-2 text-right">{formatInr(row.totalDeduction)}</td>
                        <td className="px-3 py-2 text-right font-semibold">{formatInr(row.balance)}</td>
                        <td className="px-3 py-2">
                          {row.valid ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              {row.loanStatus ?? "VALID"}
                            </span>
                          ) : (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                              REVIEW
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{row.valid ? row.message : row.error}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 ? (
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>
                    Page {page} of {totalPages} ({filteredResults.length} rows)
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      Previous
                    </Button>
                    <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {columnMappingPrompt ? (
            <div className="card p-5 space-y-4 border-amber-300 bg-amber-50/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Column Mapping &amp; Validation — {columnMappingPrompt.fileName} ({columnMappingPrompt.sheetName})
                  </h3>
                  <p className="text-xs text-slate-600">
                    This workbook uses a different column layout. Map its columns to the 29-column BSC master register without modifying your original file.
                  </p>
                </div>
                <Button size="sm" onClick={() => void runImport(false)} disabled={busy}>
                  Apply Mapping &amp; Preview
                </Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {columnMappingPrompt.headers.map((srcHeader) => (
                  <div key={srcHeader} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <span className="font-semibold text-slate-800 truncate" title={srcHeader}>
                      {srcHeader}
                    </span>
                    <Select
                      value={columnMapping[srcHeader] ?? ""}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({
                          ...prev,
                          [srcHeader]: e.target.value,
                        }))
                      }
                      className="h-8 w-40 text-xs"
                    >
                      <option value="">-- Ignore --</option>
                      {columnMappingPrompt.expectedColumns.map((target, idx) => (
                        <option key={`${target}-${idx}`} value={target}>
                          {target}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
              </div>
              {columnMappingPrompt.sampleRows.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-[11px] font-semibold">
                      <tr>
                        {columnMappingPrompt.headers.map((h) => (
                          <th key={h} className="px-2.5 py-1.5 border-b border-slate-200">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {columnMappingPrompt.sampleRows.map((sr, i) => (
                        <tr key={i} className="border-b border-slate-100">
                          {sr.map((cell, j) => (
                            <td key={j} className="px-2.5 py-1 text-slate-700">{cell || "—"}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}

          {(tab === "register" || tab === "recovery" || tab === "update") && permissions.includes("loans.export") ? (
            <MasterLoanRegisterTable
              title={
                tab === "register"
                  ? "Employee Loan Register (29-Column Master Format)"
                  : tab === "recovery"
                    ? "Monthly EMI Recovery Register (29-Column Master Format)"
                    : "Live Loan Data Register (29-Column Master Format)"
              }
              defaultCycle={cycle}
              refreshKey={registerRefreshKey}
            />
          ) : null}
        </>
      ) : null}

      {/* Import History Section (shown in History tab and below main view) */}
      <div className="card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <History className="h-4 w-4 text-slate-400" /> Import History &amp; Stored Source Files
          </h3>
          <Button size="sm" variant="outline" onClick={() => void loadHistory()} disabled={loadingHistory}>
            Refresh
          </Button>
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-slate-500">No loan Excel imports recorded yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2">Batch</th>
                  <th className="px-3 py-2">File</th>
                  <th className="px-3 py-2">Sheet</th>
                  <th className="px-3 py-2">Rows</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Uploaded By</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono">{b.batchCode}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">{b.fileName}</td>
                    <td className="px-3 py-2 text-slate-600">{b.sheetName ?? "—"}</td>
                    <td className="px-3 py-2">
                      {b.validRows}/{b.totalRows} valid ({b.importedRows} new, {b.updatedRows} updated, {b.rejectedRows} rejected)
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                          b.status === "COMPLETED"
                            ? "bg-emerald-100 text-emerald-800"
                            : b.status === "PARTIAL"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-rose-100 text-rose-800",
                        )}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="px-3 py-2">{b.uploadedBy}</td>
                    <td className="px-3 py-2">{new Date(b.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                    <td className="px-3 py-2 text-right space-x-2">
                      {b.hasSourceFile && permissions.includes("loans.export") ? (
                        <a
                          href={`/api/loans/excel?batchId=${b.id}&downloadSource=1`}
                          className="font-medium text-brand-700 hover:underline"
                        >
                          Source
                        </a>
                      ) : null}
                      {b.rejectedRows > 0 ? (
                        <a
                          href={`/api/loans/excel?batchId=${b.id}&errorReport=1`}
                          className="font-medium text-rose-700 hover:underline"
                        >
                          Errors
                        </a>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
