"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Receipt, Upload } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import {
  buildQuery,
  EmployeeCell,
  ErrorBanner,
  FilterBar,
  money,
  MonthPicker,
  PageHeader,
  profileHref,
  selectClass,
  shortDate,
  Stat,
  StateBadge,
  STATE_LABEL,
  TableSkeleton,
  useLoanData,
  useMeta,
  type EmployeeInfo,
} from "./shared";

type Item = {
  id: number;
  loanId: number;
  reference: string;
  loanAmount: number;
  emi: number;
  scheduledAmount: number;
  arrearsBefore: number;
  principalRecovered: number;
  interestRecovered: number;
  totalRecovered: number;
  shortfall: number;
  advanceAmount: number;
  outstandingAfter: number;
  status: string;
  source: string;
  recoveryDate: string;
  remarks: string | null;
  importCode: string | null;
  recordedBy: string | null;
  employee: EmployeeInfo | null;
};

type Data = {
  period: string;
  label: string;
  summary: { records: number; scheduled: number; recovered: number; principal: number; interest: number; shortfall: number; advance: number; byStatus: Record<string, number> };
  items: Item[];
};

export function RecoveryRegister({ canImport }: { canImport: boolean }) {
  const now = new Date();
  const meta = useMeta();
  const [period, setPeriod] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 });
  const [filters, setFilters] = useState({ q: "", locationId: "", departmentId: "", status: "" });
  const url = useMemo(() => `/api/loan-recovery/recoveries${buildQuery({ ...filters, ...period })}`, [filters, period]);
  const { data, error, loading, reload } = useLoanData<Data>(url);
  const s = data?.summary;
  const rate = s && s.scheduled > 0 ? Math.round((s.recovered / s.scheduled) * 100) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Loan Recovery"
        subtitle="Recoveries posted for each month — from the Excel import or recorded manually — with principal, interest and shortfall"
        actions={
          canImport ? (
            <Link href="/dashboard/loan-management/import" prefetch={false} className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800">
              <Upload className="h-4 w-4" /> Import this month
            </Link>
          ) : null
        }
      />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Scheduled" value={s ? money(s.scheduled) : "…"} hint={data?.label} />
        <Stat label="Recovered" value={s ? money(s.recovered) : "…"} hint={rate === null ? undefined : `${rate}% of scheduled`} tone="green" />
        <Stat label="Principal / interest" value={s ? money(s.principal) : "…"} hint={s ? `Interest ${money(s.interest)}` : undefined} />
        <Stat label="Shortfall" value={s ? money(s.shortfall) : "…"} hint={s && s.advance ? `Advance ${money(s.advance)}` : undefined} tone={s && s.shortfall > 0 ? "red" : undefined} />
      </div>

      <Card>
        <CardHeader title={`Recoveries — ${data?.label ?? ""}`} description={s ? `${s.records} record${s.records === 1 ? "" : "s"}` : undefined} />
        <div className="border-b border-slate-100 px-5 py-3">
          <FilterBar meta={meta.data} q={filters.q} locationId={filters.locationId} departmentId={filters.departmentId} onChange={(p) => setFilters((f) => ({ ...f, ...p }))}>
            <MonthPicker year={period.year} month={period.month} onChange={(year, month) => setPeriod({ year, month })} />
            <select aria-label="Payment status" className={selectClass} value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
              <option value="">All payment statuses</option>
              {["PAID", "PARTIAL", "ADVANCE", "MISSED", "CLOSED", "NO_DUE"].map((st) => (
                <option key={st} value={st}>
                  {STATE_LABEL[st]}
                  {s?.byStatus[st] ? ` (${s.byStatus[st]})` : ""}
                </option>
              ))}
            </select>
          </FilterBar>
        </div>
        {!data && loading ? (
          <TableSkeleton />
        ) : data && data.items.length === 0 ? (
          <EmptyState icon={<Receipt className="h-10 w-10" />} title={`No recoveries recorded for ${data.label}`} description="Upload the monthly Excel sheet or record payments from an employee's loan profile." />
        ) : data ? (
          <div className={cn("overflow-x-auto", loading && "opacity-60")}>
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Employee</th>
                  <th className="px-4 py-2.5">Loan</th>
                  <th className="px-4 py-2.5 text-right">Scheduled</th>
                  <th className="px-4 py-2.5 text-right">Recovered</th>
                  <th className="px-4 py-2.5 text-right">Principal</th>
                  <th className="px-4 py-2.5 text-right">Interest</th>
                  <th className="px-4 py-2.5 text-right">Short / advance</th>
                  <th className="px-4 py-2.5 text-right">Balance after</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {data.items.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">{r.employee ? <EmployeeCell employee={r.employee} href={profileHref(r.employee.id)} /> : "—"}</td>
                    <td className="table-cell">{r.reference}</td>
                    <td className="table-cell text-right tabular-nums">{money(r.scheduledAmount)}</td>
                    <td className="table-cell text-right font-medium tabular-nums">{money(r.totalRecovered)}</td>
                    <td className="table-cell text-right tabular-nums">{money(r.principalRecovered)}</td>
                    <td className="table-cell text-right tabular-nums">{money(r.interestRecovered)}</td>
                    <td className={cn("table-cell text-right tabular-nums", r.shortfall > 0 && "text-red-700")}>
                      {r.shortfall ? `−${money(r.shortfall)}` : r.advanceAmount ? `+${money(r.advanceAmount)}` : "—"}
                    </td>
                    <td className="table-cell text-right tabular-nums">{money(r.outstandingAfter)}</td>
                    <td className="table-cell">{shortDate(r.recoveryDate)}</td>
                    <td className="table-cell">
                      <StateBadge state={r.status} />
                    </td>
                    <td className="table-cell text-xs text-slate-500">{r.source === "EXCEL_IMPORT" ? r.importCode ?? "Excel" : `${r.source.toLowerCase()}${r.recordedBy ? ` · ${r.recordedBy}` : ""}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
