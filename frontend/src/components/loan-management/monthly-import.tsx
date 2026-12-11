"use client";

import { useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, History, RotateCcw, Trash2, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, EmptyState } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import {
  ApiError,
  apiSend,
  buildQuery,
  dateTime,
  download,
  ErrorBanner,
  money,
  monthName,
  MonthPicker,
  Notice,
  PageHeader,
  Pagination,
  selectClass,
  shortDate,
  Stat,
  StateBadge,
  TableSkeleton,
  useLoanData,
  type Colour,
} from "./shared";

type Plan = {
  outcome?: { status: string; principalRecovered: number; interestRecovered: number; balance: number; shortfall: number; advanceAmount: number; closed: boolean } | null;
  newLoan?: { principal: number; emi: number; tenure: number; disbursementDate: string; firstDueDate: string } | null;
  emiChange?: { from: number; to: number } | null;
  amountToRecord?: number;
};

type ImportRowView = {
  id: number;
  rowNumber: number;
  sheetRow: number;
  employeeCode: string | null;
  employeeName: string | null;
  matchedName: string | null;
  matchedMobile: string | null;
  locationCode: string | null;
  employeeId: number | null;
  loanReference: string | null;
  periodYear: number | null;
  periodMonth: number | null;
  loanAmount: number | null;
  emiAmount: number | null;
  principalAmount: number | null;
  interestAmount: number | null;
  totalAmount: number | null;
  recoveryDate: string | null;
  action: string;
  status: string;
  errors: string[];
  warnings: string[];
  plan: Plan;
};

type ImportDetail = {
  id: number;
  importCode: string;
  fileName: string;
  fileFormat: string;
  layout: string;
  periodYear: number;
  periodMonth: number;
  status: string;
  totalRows: number;
  validRows: number;
  warningRows: number;
  invalidRows: number;
  duplicateRows: number;
  appliedRows: number;
  newLoans: number;
  totalPrincipal: number;
  totalInterest: number;
  totalRecovered: number;
  reversalReason: string | null;
  createdAt: string;
  committedAt: string | null;
  reversedAt: string | null;
  uploadedBy: string;
  committedBy: string | null;
  reversedBy: string | null;
  notices: string[];
  missingLoans: { loanId: number; employeeId: number; employeeCode: string; fullName: string }[];
  mapping: Record<string, { label: string; header: string }>;
  headers: string[];
  hiddenRows: number;
  rows: ImportRowView[];
};

type MappingNeeded = { message: string; sheets: string[]; headers: string[]; fields: Record<string, string> };

type HistoryItem = {
  id: number;
  importCode: string;
  fileName: string;
  periodYear: number;
  periodMonth: number;
  status: string;
  totalRows: number;
  appliedRows: number;
  invalidRows: number;
  duplicateRows: number;
  newLoans: number;
  totalRecovered: number;
  createdAt: string;
  committedAt: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  uploadedBy: string;
  committedBy: string | null;
  reversedBy: string | null;
};

const IMPORT_STATUS: Record<string, { label: string; colour: Colour }> = {
  PREVIEWED: { label: "Awaiting confirmation", colour: "orange" },
  COMMITTED: { label: "Imported", colour: "green" },
  REVERSED: { label: "Reversed", colour: "grey" },
  DISCARDED: { label: "Discarded", colour: "grey" },
};

const ROW_STATUS: Record<string, { label: string; colour: Colour }> = {
  VALID: { label: "Ready", colour: "green" },
  WARNING: { label: "Ready (check)", colour: "amber" },
  INVALID: { label: "Error", colour: "red" },
  DUPLICATE: { label: "Already recorded", colour: "grey" },
  APPLIED: { label: "Applied", colour: "green" },
  SKIPPED: { label: "Skipped", colour: "grey" },
  REVERSED: { label: "Reversed", colour: "grey" },
};

const ACTION_LABEL: Record<string, string> = {
  RECORD: "Record recovery",
  CREATE_LOAN_AND_RECORD: "New loan + recovery",
  CREATE_LOAN: "New loan",
  MARK_MISSED: "Mark missed",
  ALREADY_RECORDED: "Skip (already recorded)",
  NONE: "No change",
};

function defaultPeriod() {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

export function MonthlyImport({ canImport, canReverse }: { canImport: boolean; canReverse: boolean }) {
  const [detail, setDetail] = useState<ImportDetail | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const history = useLoanData<{ items: HistoryItem[]; total: number; page: number; pageSize: number }>(`/api/loan-recovery/imports${buildQuery({ page: historyPage })}`);

  async function openDetail(id: number) {
    try {
      const res = await fetch(`/api/loan-recovery/imports/${id}`, { headers: { "x-requested-with": "bsc-hrms" }, cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error ?? "Could not open the import");
      setDetail(body as ImportDetail);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Monthly Excel Import"
        subtitle="Upload the monthly loan recovery sheet (.xlsx or .xls). Employees are matched by Employee ID; nothing is saved until you confirm the preview."
      />

      {detail ? (
        <ImportPreview
          detail={detail}
          canImport={canImport}
          canReverse={canReverse}
          onChange={(d) => {
            setDetail(d);
            history.reload();
          }}
          onClose={() => setDetail(null)}
        />
      ) : canImport ? (
        <UploadCard onPreview={(d) => { setDetail(d); history.reload(); }} />
      ) : (
        <Notice>You can view import history. Uploading requires the Loan Recovery upload permission.</Notice>
      )}

      <Card>
        <CardHeader title="Import history" description="Every upload is kept with who uploaded, confirmed or reversed it" />
        {history.error ? (
          <div className="p-5">
            <ErrorBanner message={history.error} onRetry={history.reload} />
          </div>
        ) : !history.data ? (
          <TableSkeleton rows={4} />
        ) : history.data.items.length === 0 ? (
          <EmptyState icon={<History className="h-10 w-10" />} title="No imports yet" description="Uploaded monthly sheets appear here." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100">
                <thead className="table-head">
                  <tr>
                    <th className="px-4 py-2.5">Import</th>
                    <th className="px-4 py-2.5">Month</th>
                    <th className="px-4 py-2.5">File</th>
                    <th className="px-4 py-2.5 text-right">Rows</th>
                    <th className="px-4 py-2.5 text-right">Applied</th>
                    <th className="px-4 py-2.5 text-right">Errors</th>
                    <th className="px-4 py-2.5 text-right">Recovered</th>
                    <th className="px-4 py-2.5">By</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {history.data.items.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50">
                      <td className="table-cell font-medium">
                        {h.importCode}
                        <p className="text-xs font-normal text-slate-500">{dateTime(h.committedAt ?? h.createdAt)}</p>
                      </td>
                      <td className="table-cell">{monthName(h.periodYear, h.periodMonth)}</td>
                      <td className="table-cell max-w-[14rem] truncate" title={h.fileName}>
                        {h.fileName}
                      </td>
                      <td className="table-cell text-right tabular-nums">{h.totalRows}</td>
                      <td className="table-cell text-right tabular-nums">{h.appliedRows}</td>
                      <td className={cn("table-cell text-right tabular-nums", h.invalidRows > 0 && "text-red-700")}>{h.invalidRows}</td>
                      <td className="table-cell text-right tabular-nums">{money(h.totalRecovered)}</td>
                      <td className="table-cell text-xs text-slate-500">
                        {h.uploadedBy}
                        {h.reversedBy ? <span className="block">Reversed by {h.reversedBy}</span> : h.committedBy ? <span className="block">Confirmed by {h.committedBy}</span> : null}
                      </td>
                      <td className="table-cell">
                        <StateBadge state={h.status} colour={IMPORT_STATUS[h.status]?.colour} label={IMPORT_STATUS[h.status]?.label} />
                      </td>
                      <td className="table-cell text-right">
                        <Button size="sm" variant="outline" onClick={() => openDetail(h.id)}>
                          Open
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={history.data.page} pageSize={history.data.pageSize} total={history.data.total} onPage={setHistoryPage} />
          </>
        )}
      </Card>
    </div>
  );
}

function UploadCard({ onPreview }: { onPreview: (d: ImportDetail) => void }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mappingNeeded, setMappingNeeded] = useState<MappingNeeded | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [sheet, setSheet] = useState("");
  const input = useRef<HTMLInputElement | null>(null);

  async function upload(withMapping: boolean) {
    if (!file) {
      setError("Choose the Excel file to upload");
      return;
    }
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("year", String(period.year));
    form.set("month", String(period.month));
    if (sheet) form.set("sheet", sheet);
    if (withMapping) form.set("mapping", JSON.stringify(Object.fromEntries(Object.entries(mapping).filter(([, v]) => v))));
    try {
      const detail = await apiSend<ImportDetail>("/api/loan-recovery/imports", "POST", form);
      toast.success("Preview ready — check the rows, then confirm");
      setMappingNeeded(null);
      setFile(null);
      if (input.current) input.current.value = "";
      onPreview(detail);
    } catch (e) {
      const err = e as ApiError;
      const details = err.details as Partial<MappingNeeded> & { needsMapping?: boolean } | undefined;
      if (details?.needsMapping) {
        setMappingNeeded({ message: err.message, sheets: details.sheets ?? [], headers: details.headers ?? [], fields: details.fields ?? {} });
      }
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function template() {
    try {
      await download(`/api/loan-recovery/imports${buildQuery({ template: 1, year: period.year, month: period.month })}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Upload monthly sheet"
        description="Accepted: .xlsx, .xls (Excel 97–2003) and .csv, up to 15 MB"
        action={
          <Button variant="outline" size="sm" onClick={template}>
            <Download className="h-4 w-4" /> Template for {monthName(period.year, period.month)}
          </Button>
        }
      />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <p className="field-label">Recovery month</p>
            <MonthPicker year={period.year} month={period.month} onChange={(year, month) => setPeriod({ year, month })} />
          </div>
          <label className="flex min-w-[16rem] flex-1 cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-300 px-4 py-2.5 text-sm text-slate-600 hover:border-brand-400 hover:bg-brand-50/40">
            <FileSpreadsheet className="h-5 w-5 text-slate-400" />
            <span className="truncate">{file ? `${file.name} (${Math.ceil(file.size / 1024)} KB)` : "Choose Excel file…"}</span>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setMappingNeeded(null);
                setError(null);
              }}
            />
          </label>
          <Button onClick={() => upload(Boolean(mappingNeeded))} loading={busy} disabled={!file}>
            <Upload className="h-4 w-4" /> Validate &amp; preview
          </Button>
        </div>

        {error ? <ErrorBanner message={error} /> : null}

        {mappingNeeded ? (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/50 p-4">
            <p className="text-sm font-medium text-slate-800">Match the sheet&apos;s columns to the loan fields</p>
            <p className="text-xs text-slate-600">
              Employee ID and an amount column are required. Amount columns are only treated as principal or interest when you map them that way — a plain amount is the total recovered.
            </p>
            {mappingNeeded.sheets.length > 1 ? (
              <div>
                <p className="field-label">Sheet</p>
                <select className={selectClass} value={sheet} onChange={(e) => setSheet(e.target.value)}>
                  <option value="">First sheet with data</option>
                  {mappingNeeded.sheets.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(mappingNeeded.fields).map(([field, label]) => (
                <div key={field}>
                  <p className="field-label">{label}</p>
                  <select className={cn(selectClass, "w-full")} value={mapping[field] ?? ""} onChange={(e) => setMapping((m) => ({ ...m, [field]: e.target.value }))}>
                    <option value="">— not in sheet —</option>
                    {mappingNeeded.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
          <li>Rows are matched to existing employees by Employee ID — employee records are never created or changed by the import.</li>
          <li>The same file can&apos;t be imported twice, and a month already recorded for a loan is never deducted again.</li>
          <li>Rows with errors are listed with the reason and left out; you can download them, fix the sheet and upload again.</li>
        </ul>
      </CardBody>
    </Card>
  );
}

function ImportPreview({
  detail,
  canImport,
  canReverse,
  onChange,
  onClose,
}: {
  detail: ImportDetail;
  canImport: boolean;
  canReverse: boolean;
  onChange: (d: ImportDetail) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState("ALL");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 100;

  const rows = useMemo(() => (filter === "ALL" ? detail.rows : detail.rows.filter((r) => r.status === filter)), [detail.rows, filter]);
  const shown = rows.slice((page - 1) * pageSize, page * pageSize);
  const ready = detail.validRows + detail.warningRows;
  const previewed = detail.status === "PREVIEWED";

  async function act(action: "commit" | "discard" | "reverse") {
    setBusy(action);
    try {
      const body = action === "reverse" ? { action, reason } : { action };
      const d = await apiSend<ImportDetail>(`/api/loan-recovery/imports/${detail.id}`, "POST", body);
      toast.success(action === "commit" ? `Imported ${d.appliedRows} rows for ${monthName(d.periodYear, d.periodMonth)}` : action === "discard" ? "Preview discarded" : "Import reversed");
      setConfirmOpen(false);
      setReverseOpen(false);
      setReason("");
      if (action === "discard") onClose();
      else onChange(d);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function issues() {
    try {
      await download(`/api/loan-recovery/imports/${detail.id}?errors=1`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const statusInfo = IMPORT_STATUS[detail.status];
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {detail.importCode} · {monthName(detail.periodYear, detail.periodMonth)}
            <StateBadge state={detail.status} colour={statusInfo?.colour} label={statusInfo?.label} />
          </span>
        }
        description={`${detail.fileName} · ${detail.layout === "EMI_REGISTER" ? "EMI register layout" : "Monthly recovery layout"} · uploaded by ${detail.uploadedBy} on ${dateTime(detail.createdAt)}`}
        action={
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        }
      />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Stat label="Rows" value={String(detail.totalRows)} />
          <Stat label={previewed ? "Ready to import" : "Applied"} value={String(previewed ? ready : detail.appliedRows)} hint={detail.warningRows ? `${detail.warningRows} with warnings` : undefined} tone="green" />
          <Stat label="Errors" value={String(detail.invalidRows)} tone={detail.invalidRows ? "red" : undefined} />
          <Stat label="Already recorded" value={String(detail.duplicateRows)} />
          <Stat label="New loans" value={String(detail.newLoans)} />
          <Stat label="Amount" value={money(detail.totalRecovered)} hint={`P ${money(detail.totalPrincipal)} · I ${money(detail.totalInterest)}`} />
        </div>

        {detail.status === "REVERSED" ? (
          <Notice tone="warning">
            Reversed by {detail.reversedBy} on {dateTime(detail.reversedAt)} — {detail.reversalReason}
          </Notice>
        ) : null}
        {detail.notices.map((n, i) => (
          <Notice key={i} tone="warning">
            {n}
          </Notice>
        ))}
        {detail.hiddenRows > 0 ? <Notice>{detail.hiddenRows} rows belong to employees outside your access and are hidden.</Notice> : null}

        {Object.keys(detail.mapping).length ? (
          <details className="rounded-lg border border-slate-200 px-4 py-2 text-sm">
            <summary className="cursor-pointer font-medium text-slate-700">Column mapping used</summary>
            <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(detail.mapping).map(([field, m]) => (
                <div key={field} className="flex justify-between gap-2 text-xs">
                  <dt className="text-slate-500">{m.label}</dt>
                  <dd className="truncate font-medium text-slate-800">{m.header}</dd>
                </div>
              ))}
            </dl>
          </details>
        ) : null}

        {detail.missingLoans.length ? (
          <details className="rounded-lg border border-slate-200 px-4 py-2 text-sm">
            <summary className="cursor-pointer font-medium text-slate-700">{detail.missingLoans.length} active loans not in this sheet</summary>
            <p className="mt-2 text-xs text-slate-600">{detail.missingLoans.map((m) => `${m.employeeCode} ${m.fullName}`).join(", ")}</p>
          </details>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Row filter" className={selectClass} value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}>
            <option value="ALL">All rows ({detail.rows.length})</option>
            {Object.keys(ROW_STATUS).map((s) => {
              const n = detail.rows.filter((r) => r.status === s).length;
              return n ? (
                <option key={s} value={s}>
                  {ROW_STATUS[s].label} ({n})
                </option>
              ) : null;
            })}
          </select>
          {detail.invalidRows + detail.warningRows > 0 ? (
            <Button variant="outline" size="sm" onClick={issues}>
              <Download className="h-4 w-4" /> Download issues
            </Button>
          ) : null}
          <span className="ml-auto flex flex-wrap gap-2">
            {previewed && canImport ? (
              <>
                <Button variant="outline" onClick={() => act("discard")} loading={busy === "discard"}>
                  <Trash2 className="h-4 w-4" /> Discard
                </Button>
                <Button variant="success" onClick={() => setConfirmOpen(true)} disabled={ready === 0}>
                  <CheckCircle2 className="h-4 w-4" /> Confirm import ({ready})
                </Button>
              </>
            ) : null}
            {detail.status === "COMMITTED" && canReverse ? (
              <Button variant="danger" onClick={() => setReverseOpen(true)}>
                <RotateCcw className="h-4 w-4" /> Reverse import
              </Button>
            ) : null}
          </span>
        </div>

        <div className="max-h-[32rem] overflow-auto rounded-lg border border-slate-100">
          <table className="min-w-full divide-y divide-slate-100 text-sm">
            <thead className="table-head sticky top-0 z-[1]">
              <tr>
                <th className="px-3 py-2">Row</th>
                <th className="px-3 py-2">Employee</th>
                <th className="px-3 py-2">Loan</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-right">Principal / interest</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Result</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {shown.map((r) => {
                const o = r.plan?.outcome;
                return (
                  <tr key={r.id} className={cn(r.status === "INVALID" && "bg-red-50/40")}>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-500">{r.sheetRow}</td>
                    <td className="px-3 py-2">
                      <p className="whitespace-nowrap font-medium text-slate-800">{r.employeeCode ?? "—"}</p>
                      <p className="whitespace-nowrap text-xs text-slate-500">
                        {r.matchedName ?? r.employeeName ?? "—"}
                        {r.locationCode ? ` · ${r.locationCode}` : ""}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">
                      {r.loanReference ?? (r.plan?.newLoan ? "New loan" : "—")}
                      {r.plan?.newLoan ? <span className="block">{money(r.plan.newLoan.principal)} · EMI {money(r.plan.newLoan.emi)}</span> : null}
                      {r.plan?.emiChange ? <span className="block text-amber-700">EMI {money(r.plan.emiChange.from)} → {money(r.plan.emiChange.to)}</span> : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {money(r.totalAmount)}
                      {r.recoveryDate ? <span className="block text-xs text-slate-500">{shortDate(r.recoveryDate)}</span> : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-xs tabular-nums text-slate-600">
                      {o ? `${money(o.principalRecovered)} / ${money(o.interestRecovered)}` : r.principalAmount !== null || r.interestAmount !== null ? `${money(r.principalAmount)} / ${money(r.interestAmount)}` : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-700">{ACTION_LABEL[r.action] ?? r.action}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">
                      {o ? (
                        <>
                          <StateBadge state={o.closed ? "CLOSED" : o.status} />
                          <span className="block pt-0.5 text-slate-500">Balance {money(o.balance)}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <StateBadge state={r.status} colour={ROW_STATUS[r.status]?.colour} label={ROW_STATUS[r.status]?.label} />
                    </td>
                    <td className="min-w-[16rem] px-3 py-2 text-xs">
                      {r.errors.map((e, i) => (
                        <p key={`e${i}`} className="flex gap-1 text-red-700">
                          <XCircle className="mt-0.5 h-3 w-3 shrink-0" /> {e}
                        </p>
                      ))}
                      {r.warnings.map((w, i) => (
                        <p key={`w${i}`} className="text-amber-800">
                          {w}
                        </p>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={pageSize} total={rows.length} onPage={setPage} />
      </CardBody>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent title={`Confirm import for ${monthName(detail.periodYear, detail.periodMonth)}?`} description="All rows are applied in one transaction. Rows with errors and rows already recorded are left out.">
          <ul className="space-y-1 text-sm text-slate-700">
            <li>{ready} rows will be applied ({money(detail.totalRecovered)})</li>
            {detail.newLoans ? <li>{detail.newLoans} new loans will be created</li> : null}
            {detail.invalidRows ? <li className="text-red-700">{detail.invalidRows} rows with errors will be skipped</li> : null}
            {detail.duplicateRows ? <li>{detail.duplicateRows} rows already recorded will be skipped</li> : null}
          </ul>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="success" loading={busy === "commit"} onClick={() => act("commit")}>
              Confirm import
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={reverseOpen} onOpenChange={setReverseOpen}>
        <DialogContent
          title={`Reverse ${detail.importCode}?`}
          description="Every recovery from this import is reversed, balances are restored and loans it created are cancelled. Later imports must be reversed first. This is logged."
        >
          <Field label="Reason" required>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={500} />
          </Field>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReverseOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy === "reverse"} disabled={reason.trim().length < 5} onClick={() => act("reverse")}>
              Reverse import
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
