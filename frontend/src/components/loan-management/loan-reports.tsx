"use client";

import { useMemo, useState } from "react";
import { FileDown, FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { currentIstPeriod } from "@/lib/format";
import {
  buildQuery,
  download,
  EmployeeAvatar,
  ErrorBanner,
  FilterBar,
  money,
  MONTHS,
  PageHeader,
  profileHref,
  selectClass,
  shortDate,
  TableSkeleton,
  useLoanData,
  useMeta,
} from "./shared";

const REPORTS: { id: string; label: string; period: "month" | "optional" | "none" }[] = [
  { id: "EMPLOYEE", label: "Employee-wise loan report", period: "none" },
  { id: "LOCATION", label: "Location-wise loan report", period: "none" },
  { id: "MONTHLY_RECOVERY", label: "Monthly recovery report", period: "month" },
  { id: "OUTSTANDING", label: "Outstanding balance report", period: "none" },
  { id: "DUE", label: "Due payment report", period: "none" },
  { id: "OVERDUE", label: "Overdue loan report", period: "none" },
  { id: "COMPLETED", label: "Completed loan report", period: "optional" },
  { id: "EMI_COLLECTION", label: "EMI collection report", period: "month" },
  { id: "PRINCIPAL_INTEREST", label: "Principal & interest recovery report", period: "optional" },
];

type Column = { key: string; header: string; kind: "text" | "money" | "date" | "number" | "percent" | "photo" };
type Table = { title: string; columns: Column[]; rows: Record<string, unknown>[]; totals?: Record<string, number> | null; truncated: boolean; rowCount: number };
type Report = { type: string; title: string; subtitle: string; generatedAt: string; tables: Table[] };

export function LoanReports({ canExport }: { canExport: boolean }) {
  const meta = useMeta();
  const now = currentIstPeriod();
  const [type, setType] = useState("EMPLOYEE");
  const [filters, setFilters] = useState({ q: "", locationId: "", departmentId: "", status: "" });
  const [year, setYear] = useState(String(now.year));
  const [month, setMonth] = useState(String(now.month));
  const [exporting, setExporting] = useState<string | null>(null);
  const def = REPORTS.find((r) => r.id === type)!;
  const params = useMemo(
    () => ({
      type,
      ...filters,
      year: def.period === "none" ? "" : year,
      month: def.period === "none" ? "" : month,
    }),
    [type, filters, year, month, def.period],
  );
  const { data, error, loading, reload } = useLoanData<Report>(`/api/loan-recovery/reports${buildQuery(params)}`);
  const years = Array.from({ length: 8 }, (_, i) => String(now.year - i));

  async function exportAs(format: "xlsx" | "pdf") {
    setExporting(format);
    try {
      await download(`/api/loan-recovery/reports${buildQuery({ ...params, format })}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Loan Reports"
        subtitle="Calculated from the live loan ledger. Exports include employee photo, ID, name, mobile, amounts and due dates."
        actions={
          canExport ? (
            <>
              <Button variant="outline" onClick={() => exportAs("xlsx")} loading={exporting === "xlsx"}>
                <FileSpreadsheet className="h-4 w-4" /> Excel
              </Button>
              <Button variant="outline" onClick={() => exportAs("pdf")} loading={exporting === "pdf"}>
                <FileDown className="h-4 w-4" /> PDF
              </Button>
            </>
          ) : null
        }
      />

      <div className="flex flex-wrap gap-2">
        {REPORTS.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setType(r.id)}
            aria-pressed={type === r.id}
            className={cn("rounded-full border px-3 py-1.5 text-xs font-medium transition", type === r.id ? "border-brand-600 bg-brand-50 text-brand-800" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300")}
          >
            {r.label}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader title={data?.title ?? def.label} description={data?.subtitle} />
        <div className="border-b border-slate-100 px-5 py-3">
          <FilterBar meta={meta.data} q={filters.q} locationId={filters.locationId} departmentId={filters.departmentId} onChange={(p) => setFilters((f) => ({ ...f, ...p }))}>
            {def.period !== "none" ? (
              <>
                <select aria-label="Month" className={selectClass} value={month} onChange={(e) => setMonth(e.target.value)}>
                  {def.period === "optional" ? <option value="">All months</option> : null}
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
                <select aria-label="Year" className={selectClass} value={year} onChange={(e) => setYear(e.target.value)}>
                  {def.period === "optional" ? <option value="">All years</option> : null}
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            <select aria-label="Loan status" className={selectClass} value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="CLOSED">Closed</option>
              <option value="OVERDUE">Overdue</option>
              <option value="PARTIAL">Partially paid</option>
              <option value="DUE_TODAY">Due today</option>
              <option value="DUE_SOON">Due soon</option>
              <option value="UPCOMING">Upcoming</option>
            </select>
          </FilterBar>
        </div>
        {error ? (
          <div className="p-5">
            <ErrorBanner message={error} onRetry={reload} />
          </div>
        ) : !data ? (
          <TableSkeleton />
        ) : (
          <div className={cn("space-y-6 py-2", loading && "opacity-60")}>
            {data.tables.map((t, ti) => (
              <ReportTable key={ti} table={t} showTitle={data.tables.length > 1} />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function cell(col: Column, value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  switch (col.kind) {
    case "money":
      return money(Number(value));
    case "date":
      return shortDate(String(value));
    case "percent":
      return `${Number(value).toFixed(1)}%`;
    case "number":
      return Number(value).toLocaleString("en-IN");
    default:
      return String(value);
  }
}

function ReportTable({ table, showTitle }: { table: Table; showTitle: boolean }) {
  if (!table.rows.length) {
    return <EmptyState icon={<FileText className="h-10 w-10" />} title={showTitle ? `${table.title}: no rows` : "No rows match these filters"} />;
  }
  return (
    <div>
      {showTitle ? <h3 className="px-5 pb-2 text-sm font-semibold text-slate-800">{table.title}</h3> : null}
      <div className="max-h-[36rem] overflow-auto">
        <table className="min-w-full divide-y divide-slate-100 text-sm">
          <thead className="table-head sticky top-0 z-[1]">
            <tr>
              {table.columns.map((c) => (
                <th key={c.key} className={cn("whitespace-nowrap px-3 py-2", (c.kind === "money" || c.kind === "number" || c.kind === "percent") && "text-right")}>
                  {c.kind === "photo" ? <span className="sr-only">{c.header}</span> : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white tabular-nums">
            {table.rows.map((r, i) => {
              const employeeId = typeof r._employeeId === "number" ? r._employeeId : null;
              return (
                <tr key={i} className="hover:bg-slate-50">
                  {table.columns.map((c) => (
                    <td key={c.key} className={cn("whitespace-nowrap px-3 py-1.5 text-slate-700", (c.kind === "money" || c.kind === "number" || c.kind === "percent") && "text-right")}>
                      {c.kind === "photo" ? (
                        employeeId ? (
                          <a href={profileHref(employeeId)}>
                            <EmployeeAvatar employee={{ id: employeeId, fullName: String(r.employeeName ?? ""), hasPhoto: Boolean(r._hasPhoto ?? true) }} size="sm" />
                          </a>
                        ) : null
                      ) : (
                        cell(c, r[c.key])
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
          {table.totals ? (
            <tfoot className="sticky bottom-0 bg-slate-50 font-semibold">
              <tr>
                {table.columns.map((c, i) => (
                  <td key={c.key} className={cn("whitespace-nowrap px-3 py-2 text-slate-900", (c.kind === "money" || c.kind === "number") && "text-right")}>
                    {table.totals && c.key in table.totals ? cell(c, table.totals[c.key]) : i === 0 || (i === 1 && table.columns[0].kind === "photo") ? "Total" : ""}
                  </td>
                ))}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {table.truncated ? <p className="px-5 pt-2 text-xs text-slate-500">Showing the first 2,000 of {table.rowCount} rows. Export to Excel for the full list.</p> : null}
    </div>
  );
}
