"use client";

import { useState } from "react";
import { FileDown, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { REPORT_LABEL, REPORT_TYPES, type ReportType } from "@bsc/backend/lib/lunch/constants";
import { Button } from "@/components/ui/button";
import { ErrorBanner, LunchFilterBar, PageHeader, Skeleton, download, filterQuery, money, useLunchData, useLunchMeta, useUrlFilters, type LunchFilterState, type Totals } from "./shared";

const CONTENTS: Record<ReportType, string> = {
  complete: "One row per lunch record: employee ID and name, location, department, designation, month, amounts, days, status, remarks and additional fields",
  monthly: "One row per month with employees, records, eligible days, lunch amount, amount paid and remaining",
  location: "One row per location with the same totals",
  employee: "One row per employee (ID and name) with months recorded and totals",
  yearly: "One row per year with the same totals",
};

export function ExportView({ initialFilters }: { initialFilters?: Partial<LunchFilterState> }) {
  const { data: meta, error: metaError } = useLunchMeta();
  const { filters, patch, reset } = useUrlFilters(initialFilters);
  const [type, setType] = useState<ReportType>("complete");
  const [busy, setBusy] = useState<string | null>(null);
  // The preview count uses the same filters the export will apply.
  const { data, error, loading } = useLunchData<{ totals: Totals }>(`/api/lunch/reports${filterQuery(filters, { type: "complete", page: 1, pageSize: 1 })}`);

  async function run(format: "xlsx" | "pdf") {
    setBusy(format);
    try {
      await download(`/api/lunch/reports${filterQuery(filters, { type, format })}`);
      toast.success(`${REPORT_LABEL[type]} downloaded (${format.toUpperCase()})`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const totals = data?.totals;
  const empty = totals ? totals.records === 0 : true;

  return (
    <div className="space-y-5">
      <PageHeader title="Export lunch data" subtitle="Download Excel or PDF files for the records you can access. Filters apply to every export." />
      {metaError ? <ErrorBanner message={metaError} /> : null}
      <LunchFilterBar meta={meta} filters={filters} onChange={patch} onReset={reset} />
      {error ? <ErrorBanner message={error} /> : null}

      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <fieldset className="card space-y-2 p-5">
          <legend className="sr-only">What to export</legend>
          <p className="mb-2 text-sm font-semibold text-slate-900">What to export</p>
          {(["complete", ...REPORT_TYPES.filter((t) => t !== "complete")] as ReportType[]).map((t) => (
            <label key={t} className={cn("flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5", type === t ? "border-brand-500 bg-brand-50/50" : "border-slate-200 hover:bg-slate-50")}>
              <input type="radio" name="export-type" className="mt-1" checked={type === t} onChange={() => setType(t)} />
              <span>
                <span className="block text-sm font-medium text-slate-900">{REPORT_LABEL[t]}</span>
                <span className="block text-xs text-slate-500">{CONTENTS[t]}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <aside className="card space-y-4 p-5">
          <p className="text-sm font-semibold text-slate-900">Included in the export</p>
          {loading && !totals ? (
            <Skeleton className="h-24" />
          ) : totals ? (
            <dl className="space-y-1.5 text-sm" aria-live="polite">
              {[
                ["Records", totals.records.toLocaleString("en-IN")],
                ["Employees", totals.employees.toLocaleString("en-IN")],
                ["Lunch amount", money(totals.lunchAmount)],
                ["Amount paid", money(totals.amountPaid)],
                ["Remaining", money(totals.remainingAmount)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="font-medium tabular-nums text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {empty && totals ? <p className="text-xs text-amber-700">No records match these filters, so there is nothing to export.</p> : null}
          <div className="flex flex-col gap-2">
            <Button loading={busy === "xlsx"} disabled={!!busy || empty} onClick={() => run("xlsx")}>
              <FileSpreadsheet className="h-4 w-4" /> Download Excel
            </Button>
            <Button variant="outline" loading={busy === "pdf"} disabled={!!busy || empty} onClick={() => run("pdf")}>
              <FileDown className="h-4 w-4" /> Download PDF
            </Button>
          </div>
          <p className="text-xs text-slate-500">Files list the applied filters and a totals row. Each export is recorded in the audit log. Up to 50,000 rows per file.</p>
        </aside>
      </div>
    </div>
  );
}
