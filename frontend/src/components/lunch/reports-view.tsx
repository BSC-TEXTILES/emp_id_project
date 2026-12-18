"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FileDown, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { REPORT_LABEL, REPORT_TYPES, type ReportType } from "@bsc/backend/lib/lunch/constants";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { GroupedColumns, HorizontalBars } from "./charts";
import {
  ErrorBanner,
  LunchFilterBar,
  PageHeader,
  Pagination,
  RECORD_STATUS_LABEL,
  STATUS_COLOUR,
  SortHeader,
  StateBadge,
  TableSkeleton,
  download,
  filterQuery,
  money,
  useLunchData,
  useLunchMeta,
  useSort,
  useUrlFilters,
  type LunchFilterState,
  type LunchRecord,
  type Totals,
} from "./shared";

type ReportRow = {
  key: string;
  label: string;
  sublabel?: string | null;
  locationName?: string | null;
  departmentName?: string | null;
  months?: number;
} & Totals;

type Grouped = { type: Exclude<ReportType, "complete">; rows: ReportRow[]; totals: Totals };
type Complete = { type: "complete"; total: number; page: number; pageSize: number; totals: Totals; records: LunchRecord[] };

const DESCRIPTION: Record<ReportType, string> = {
  monthly: "Lunch amount, payments and employees for each month",
  location: "Totals for each location in the applied period",
  employee: "Totals for each employee in the applied period",
  yearly: "Totals for each year",
  complete: "Every lunch record that matches the filters",
};

const TAB_LABEL: Record<ReportType, string> = {
  monthly: "Month-wise",
  location: "Location-wise",
  employee: "Employee-wise",
  yearly: "Year-wise",
  complete: "Complete",
};

function groupColumns(type: Grouped["type"]): { key: string; label: string; align?: "right"; value: (r: ReportRow) => string | number }[] {
  const first =
    type === "monthly"
      ? [{ key: "label", label: "Month", value: (r: ReportRow) => r.key.split("-").map(Number).reduce((y, m) => y * 100 + m) }]
      : type === "yearly"
        ? [
            { key: "label", label: "Year", value: (r: ReportRow) => Number(r.label) },
            { key: "months", label: "Months", align: "right" as const, value: (r: ReportRow) => r.months ?? 0 },
          ]
        : type === "location"
          ? [{ key: "label", label: "Location", value: (r: ReportRow) => r.label.toLowerCase() }]
          : [
              { key: "label", label: "Employee", value: (r: ReportRow) => r.label.toLowerCase() },
              { key: "locationName", label: "Location", value: (r: ReportRow) => (r.locationName ?? "").toLowerCase() },
              { key: "departmentName", label: "Department", value: (r: ReportRow) => (r.departmentName ?? "").toLowerCase() },
              { key: "months", label: "Months", align: "right" as const, value: (r: ReportRow) => r.months ?? 0 },
            ];
  return [
    ...first,
    ...(type === "employee" ? [] : [{ key: "employees", label: "Employees", align: "right" as const, value: (r: ReportRow) => r.employees }]),
    { key: "records", label: "Records", align: "right" as const, value: (r: ReportRow) => r.records },
    { key: "eligibleDays", label: "Eligible days", align: "right" as const, value: (r: ReportRow) => r.eligibleDays },
    { key: "lunchAmount", label: "Lunch amount", align: "right" as const, value: (r: ReportRow) => r.lunchAmount },
    { key: "amountPaid", label: "Amount paid", align: "right" as const, value: (r: ReportRow) => r.amountPaid },
    { key: "remainingAmount", label: "Remaining", align: "right" as const, value: (r: ReportRow) => r.remainingAmount },
  ];
}

const MONEY_KEYS = new Set(["lunchAmount", "amountPaid", "remainingAmount"]);

function GroupedReport({ data, type }: { data: Grouped; type: Grouped["type"] }) {
  const cols = useMemo(() => groupColumns(type), [type]);
  const defaultSort = type === "monthly" || type === "yearly" ? "label" : "lunchAmount";
  const [sort, setSort] = useState(defaultSort);
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  useEffect(() => {
    setSort(defaultSort);
    setDir("desc");
  }, [defaultSort]);

  const rows = useMemo(() => {
    const col = cols.find((c) => c.key === sort) ?? cols[0];
    return [...data.rows].sort((a, b) => {
      const x = col.value(a);
      const y = col.value(b);
      const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return dir === "asc" ? cmp : -cmp;
    });
  }, [data.rows, cols, sort, dir]);

  const onSort = (field: string) => {
    if (field === sort) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSort(field);
      setDir(["label", "locationName", "departmentName"].includes(field) && type !== "monthly" && type !== "yearly" ? "asc" : "desc");
    }
  };

  const chart =
    type === "monthly" || type === "yearly" ? (
      <GroupedColumns
        ariaLabel={type === "monthly" ? "Lunch amount and amount paid by month" : "Lunch amount and amount paid by year"}
        labels={["Lunch amount", "Amount paid"]}
        data={[...data.rows]
          .reverse()
          .slice(-24)
          .map((r) => ({ label: type === "monthly" ? r.label.replace(/^(\w{3})\w* (\d{2})?(\d{2})$/, "$1 $3") : r.label, a: r.lunchAmount, b: r.amountPaid, meta: `${r.records} record(s), ${r.employees} employee(s)` }))}
      />
    ) : (
      <HorizontalBars
        ariaLabel={type === "location" ? "Lunch amount by location" : "Top 15 employees by lunch amount"}
        data={data.rows.slice(0, 15).map((r) => ({ key: r.key, label: r.label, sublabel: r.sublabel ?? null, value: r.lunchAmount, detail: `${r.records} record(s)` }))}
      />
    );

  return (
    <>
      {data.rows.length ? (
        <Card>
          <CardBody>
            {type === "monthly" && data.rows.length > 24 ? <p className="mb-2 text-xs text-slate-500">Chart shows the latest 24 months; the table lists all {data.rows.length}.</p> : null}
            {type === "employee" && data.rows.length > 15 ? <p className="mb-2 text-xs text-slate-500">Chart shows the top 15 employees; the table lists all {data.rows.length}.</p> : null}
            {chart}
          </CardBody>
        </Card>
      ) : null}
      <div className="card overflow-hidden">
        {!rows.length ? (
          <p className="px-6 py-14 text-center text-sm text-slate-500">No lunch records match these filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {cols.map((c) => (
                    <SortHeader key={c.key} label={c.label} field={c.key} sort={sort} dir={dir} onSort={onSort} align={c.align} />
                  ))}
                  <th className="px-3 py-2.5 text-right font-semibold">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const share = data.totals.lunchAmount ? (r.lunchAmount / data.totals.lunchAmount) * 100 : 0;
                  return (
                    <tr key={r.key} className="hover:bg-slate-50/60">
                      {cols.map((c, i) => (
                        <td key={c.key} className={cn("px-3 py-2", c.align === "right" && "text-right tabular-nums", i === 0 && "font-medium text-slate-900")}>
                          {i === 0 ? (
                            <>
                              {type === "employee" ? (
                                <Link href={`/dashboard/lunch-amount/records?employeeId=${r.key}`} className="hover:text-brand-700" title="Open this employee's lunch records">
                                  {r.label}
                                </Link>
                              ) : (
                                r.label
                              )}
                              {r.sublabel ? <span className="block text-xs font-normal text-slate-500">{r.sublabel}</span> : null}
                            </>
                          ) : MONEY_KEYS.has(c.key) ? (
                            money(Number(c.value(r)))
                          ) : c.key === "locationName" ? (
                            (r.locationName ?? "—")
                          ) : c.key === "departmentName" ? (
                            (r.departmentName ?? "—")
                          ) : (
                            Number(c.value(r)).toLocaleString("en-IN")
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right tabular-nums text-slate-500">{share.toFixed(1)}%</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <tr>
                  {cols.map((c, i) => (
                    <td key={c.key} className={cn("px-3 py-2.5", c.align === "right" && "text-right tabular-nums")}>
                      {i === 0
                        ? `Total (${rows.length})`
                        : MONEY_KEYS.has(c.key)
                          ? money(data.totals[c.key as keyof Totals])
                          : c.key === "employees" || c.key === "records" || c.key === "eligibleDays"
                            ? data.totals[c.key as keyof Totals].toLocaleString("en-IN")
                            : ""}
                    </td>
                  ))}
                  <td className="px-3 py-2.5 text-right">100%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function CompleteReport({ data, sort, dir, onSort, page, setPage }: { data: Complete; sort: string; dir: "asc" | "desc"; onSort: (f: string) => void; page: number; setPage: (p: number) => void }) {
  if (!data.records.length) return <div className="card px-6 py-14 text-center text-sm text-slate-500">No lunch records match these filters.</div>;
  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <SortHeader label="Employee ID" field="code" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader label="Employee" field="employee" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader label="Location" field="location" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader label="Department" field="department" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader label="Month" field="period" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader label="Amount" field="amount" sort={sort} dir={dir} onSort={onSort} align="right" />
              <SortHeader label="Days" field="days" sort={sort} dir={dir} onSort={onSort} align="right" />
              <SortHeader label="Paid" field="paid" sort={sort} dir={dir} onSort={onSort} align="right" />
              <SortHeader label="Remaining" field="remaining" sort={sort} dir={dir} onSort={onSort} align="right" />
              <SortHeader label="Status" field="status" sort={sort} dir={dir} onSort={onSort} />
              <th className="px-3 py-2.5 font-semibold">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.records.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50/60">
                <td className="px-3 py-2 text-slate-700">{r.employeeCode}</td>
                <td className="px-3 py-2 font-medium text-slate-900">
                  <Link href={`/dashboard/lunch-amount/records?open=${r.id}`} className="hover:text-brand-700">
                    {r.fullName}
                  </Link>
                </td>
                <td className="px-3 py-2 text-slate-700">{r.locationName ?? "—"}</td>
                <td className="px-3 py-2 text-slate-700">{r.departmentName ?? "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-700">{r.periodLabel}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(r.lunchAmount)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.eligibleDays ?? "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.amountPaid === null ? "—" : money(r.amountPaid)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.remainingAmount === null ? "—" : money(r.remainingAmount)}</td>
                <td className="px-3 py-2">
                  <StateBadge state={r.status} colour={STATUS_COLOUR[r.status]} label={RECORD_STATUS_LABEL[r.status]} />
                </td>
                <td className="max-w-[14rem] truncate px-3 py-2 text-slate-600" title={r.remarks ?? undefined}>
                  {r.remarks ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
            <tr>
              <td className="px-3 py-2.5" colSpan={5}>
                Total ({data.totals.records.toLocaleString("en-IN")} records, {data.totals.employees.toLocaleString("en-IN")} employees)
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">{money(data.totals.lunchAmount)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{data.totals.eligibleDays.toLocaleString("en-IN")}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{money(data.totals.amountPaid)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{money(data.totals.remainingAmount)}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="border-t border-slate-100 px-3 py-2">
        <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      </div>
    </div>
  );
}

export function ReportsView({ type, initialFilters }: { type: ReportType; initialFilters?: Partial<LunchFilterState> }) {
  const { data: meta, error: metaError } = useLunchMeta();
  const { filters, patch, reset } = useUrlFilters(initialFilters);
  const { sort, dir, onSort } = useSort("period");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState<string | null>(null);
  const filterKey = JSON.stringify(filters);
  useEffect(() => setPage(1), [filterKey, sort, dir]);

  const extra = type === "complete" ? { type, page, pageSize: 50, sort, dir } : { type };
  const { data, error, loading, reload } = useLunchData<Grouped | Complete>(`/api/lunch/reports${filterQuery(filters, extra)}`);
  const current = data && data.type === type ? data : null;
  const hasRows = current ? (current.type === "complete" ? current.total > 0 : current.rows.length > 0) : false;

  async function exportAs(format: "xlsx" | "pdf") {
    setExporting(format);
    try {
      await download(`/api/lunch/reports${filterQuery(filters, { type, format, ...(type === "complete" ? { sort, dir } : {}) })}`);
      toast.success(`${REPORT_LABEL[type]} exported as ${format.toUpperCase()}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExporting(null);
    }
  }

  // Keep filters when switching between report types.
  const qs = filterQuery(filters);

  return (
    <div className="space-y-5">
      <PageHeader
        title={REPORT_LABEL[type]}
        subtitle={DESCRIPTION[type]}
        actions={
          meta?.permissions.export ? (
            <>
              <Button variant="outline" size="sm" loading={exporting === "xlsx"} disabled={!!exporting || !hasRows} onClick={() => exportAs("xlsx")}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
              </Button>
              <Button variant="outline" size="sm" loading={exporting === "pdf"} disabled={!!exporting || !hasRows} onClick={() => exportAs("pdf")}>
                <FileDown className="h-3.5 w-3.5" /> Export PDF
              </Button>
            </>
          ) : null
        }
      />
      <nav className="flex flex-wrap gap-1 border-b border-slate-200" aria-label="Report type">
        {REPORT_TYPES.map((t) => (
          <Link
            key={t}
            href={`/dashboard/lunch-amount/reports/${t}${qs}`}
            aria-current={t === type ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", t === type ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800")}
          >
            {TAB_LABEL[t]}
          </Link>
        ))}
      </nav>
      {metaError ? <ErrorBanner message={metaError} /> : null}
      <LunchFilterBar meta={meta} filters={filters} onChange={patch} onReset={reset} />
      {current ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-live="polite">
          {[
            ["Records", current.totals.records.toLocaleString("en-IN")],
            ["Employees", current.totals.employees.toLocaleString("en-IN")],
            ["Lunch amount", money(current.totals.lunchAmount)],
            ["Amount paid", money(current.totals.amountPaid)],
            ["Remaining", money(current.totals.remainingAmount)],
            ["Eligible days", current.totals.eligibleDays.toLocaleString("en-IN")],
          ].map(([k, v]) => (
            <div key={k} className="card px-3 py-2.5">
              <p className="text-xs text-slate-500">{k}</p>
              <p className="text-base font-semibold tabular-nums text-slate-900">{v}</p>
            </div>
          ))}
        </div>
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {loading && !current ? (
        <div className="card">
          <TableSkeleton rows={8} cols={7} />
        </div>
      ) : current ? (
        <div className={cn("space-y-5", loading && "opacity-60 transition-opacity")}>
          {current.type === "complete" ? (
            <CompleteReport data={current} sort={sort} dir={dir} onSort={onSort} page={page} setPage={setPage} />
          ) : (
            <GroupedReport data={current} type={current.type} />
          )}
        </div>
      ) : null}
    </div>
  );
}
