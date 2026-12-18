"use client";

import { useMemo, useState } from "react";
import { CalendarClock } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { Card, EmptyState } from "@/components/ui/card";
import {
  buildQuery,
  EmployeeCell,
  ErrorBanner,
  FilterBar,
  money,
  PageHeader,
  profileHref,
  RAIL,
  selectClass,
  shortDate,
  StateBadge,
  TableSkeleton,
  useLoanData,
  useMeta,
  type Colour,
  type EmployeeInfo,
} from "./shared";

export const BUCKET_INFO: Record<string, { label: string; colour: Colour; help: string }> = {
  DUE_TODAY: { label: "Due today", colour: "orange", help: "Installments falling due today" },
  UPCOMING: { label: "Upcoming", colour: "blue", help: "Next installment within the selected window" },
  DUE_THIS_MONTH: { label: "Due this month", colour: "orange", help: "Unpaid installments of the current month" },
  OVERDUE: { label: "Overdue", colour: "red", help: "Installments past their due date (after the grace days)" },
  PARTIAL: { label: "Partially paid", colour: "amber", help: "Installments with a part payment still pending" },
  FULLY_RECOVERED: { label: "Fully recovered", colour: "green", help: "This month's installment fully paid" },
  COMPLETED: { label: "Completed loans", colour: "grey", help: "Loans fully recovered and closed" },
};

type Row = {
  loanId: number;
  reference: string;
  employee: EmployeeInfo;
  principal: number;
  emi: number;
  totalRecovered: number;
  balance: number;
  dueDate: string | null;
  amountDue: number;
  overdueDays?: number;
  overdueInstallments?: number;
  daysLeft?: number;
  installment?: number;
  paid?: number;
  paidThisMonth?: number;
  completedOn?: string | null;
  lastRecoveryDate: string | null;
  colour: Colour;
};

type Data = { today: string; bucket: string; counts: Record<string, number>; totals: Record<string, number>; rows: Row[] };

export function DuePayments({ title, subtitle, buckets, initial }: { title: string; subtitle: string; buckets: string[]; initial: string }) {
  const meta = useMeta();
  const [bucket, setBucket] = useState(initial);
  const [days, setDays] = useState("30");
  const [filters, setFilters] = useState({ q: "", locationId: "", departmentId: "" });
  const [page, setPage] = useState(1);
  const url = useMemo(() => `/api/loan-recovery/schedule${buildQuery({ ...filters, bucket, days })}`, [filters, bucket, days]);
  const { data, error, loading, reload } = useLoanData<Data>(url);
  const pageSize = 50;
  const rows = data?.rows ?? [];
  const shown = rows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6">
      <PageHeader title={title} subtitle={subtitle} />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {buckets.map((b) => {
          const info = BUCKET_INFO[b];
          const activeTab = b === bucket;
          return (
            <button
              key={b}
              type="button"
              onClick={() => {
                setBucket(b);
                setPage(1);
              }}
              aria-pressed={activeTab}
              className={cn("card border-l-4 px-4 py-3 text-left transition hover:shadow-raised", RAIL[info.colour], activeTab && "ring-2 ring-brand-400")}
            >
              <StateBadge state={b} colour={info.colour} label={info.label} />
              <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{data ? (data.counts[b] ?? 0) : "…"}</p>
              <p className="text-xs text-slate-500">{data && data.totals[b] ? `${money(data.totals[b])} pending` : info.help}</p>
            </button>
          );
        })}
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <FilterBar
            meta={meta.data}
            q={filters.q}
            locationId={filters.locationId}
            departmentId={filters.departmentId}
            onChange={(p) => {
              setFilters((f) => ({ ...f, ...p }));
              setPage(1);
            }}
          >
            {bucket === "UPCOMING" ? (
              <select aria-label="Upcoming window" className={selectClass} value={days} onChange={(e) => setDays(e.target.value)}>
                <option value="7">Next 7 days</option>
                <option value="15">Next 15 days</option>
                <option value="30">Next 30 days</option>
                <option value="60">Next 60 days</option>
              </select>
            ) : null}
          </FilterBar>
        </div>
        {!data && loading ? (
          <TableSkeleton />
        ) : data && rows.length === 0 ? (
          <EmptyState icon={<CalendarClock className="h-10 w-10" />} title={`Nothing in “${BUCKET_INFO[bucket].label}”`} description={BUCKET_INFO[bucket].help} />
        ) : data ? (
          <div className={cn("overflow-x-auto", loading && "opacity-60")}>
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Employee</th>
                  <th className="px-4 py-2.5">Loan</th>
                  <th className="px-4 py-2.5 text-right">Loan amount</th>
                  <th className="px-4 py-2.5 text-right">EMI</th>
                  <th className="px-4 py-2.5">{bucket === "COMPLETED" ? "Completed on" : "Due date"}</th>
                  <th className="px-4 py-2.5 text-right">{bucket === "FULLY_RECOVERED" ? "Paid this month" : "Amount due"}</th>
                  <th className="px-4 py-2.5">{bucket === "OVERDUE" || bucket === "PARTIAL" ? "Overdue days" : bucket === "UPCOMING" ? "Days left" : "Last recovery"}</th>
                  <th className="px-4 py-2.5 text-right">Outstanding</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {shown.map((r) => (
                  <tr key={`${r.loanId}-${r.dueDate}`} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <EmployeeCell employee={r.employee} href={profileHref(r.employee.id)} />
                    </td>
                    <td className="table-cell">{r.reference}</td>
                    <td className="table-cell text-right tabular-nums">{money(r.principal)}</td>
                    <td className="table-cell text-right tabular-nums">{money(r.emi)}</td>
                    <td className="table-cell">{shortDate(bucket === "COMPLETED" ? (r.completedOn ?? r.dueDate) : r.dueDate)}</td>
                    <td className={cn("table-cell text-right font-medium tabular-nums", r.colour === "red" && "text-red-700")}>
                      {money(bucket === "FULLY_RECOVERED" ? (r.paidThisMonth ?? 0) : r.amountDue)}
                    </td>
                    <td className="table-cell">
                      {bucket === "OVERDUE" || bucket === "PARTIAL" ? (
                        r.overdueDays ? (
                          <span className="font-medium text-red-700">
                            {r.overdueDays} days{r.overdueInstallments && r.overdueInstallments > 1 ? ` · ${r.overdueInstallments} EMIs` : ""}
                          </span>
                        ) : (
                          "—"
                        )
                      ) : bucket === "UPCOMING" ? (
                        `${r.daysLeft ?? 0} days`
                      ) : (
                        shortDate(r.lastRecoveryDate)
                      )}
                    </td>
                    <td className="table-cell text-right tabular-nums">{money(r.balance)}</td>
                    <td className="table-cell">
                      <StateBadge state={bucket} colour={r.colour} label={BUCKET_INFO[bucket].label} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > pageSize ? (
              <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
                <span>
                  {(page - 1) * pageSize + 1}–{Math.min(rows.length, page * pageSize)} of {rows.length}
                </span>
                <div className="flex gap-2">
                  <button type="button" className="rounded-md px-2 py-1 hover:bg-slate-100 disabled:opacity-40" disabled={page === 1} onClick={() => setPage(page - 1)}>
                    Previous
                  </button>
                  <button type="button" className="rounded-md px-2 py-1 hover:bg-slate-100 disabled:opacity-40" disabled={page * pageSize >= rows.length} onClick={() => setPage(page + 1)}>
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
