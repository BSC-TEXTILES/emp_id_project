"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { LayoutGrid, List, MapPin, Upload, Users, Wallet } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { Card, CardBody, CardHeader, EmptyState } from "@/components/ui/card";
import { AnimatedBar, AnimatedNumber, LiquidWaveCard, ProgressRing } from "@/components/ui/animated-metrics";
import { LocationBars, RecoveryChart, StateBars, type LocationPoint, type MonthlyPoint } from "./charts";
import {
  buildQuery,
  dateTime,
  EmployeeAvatar,
  EmployeeCell,
  ErrorBanner,
  FilterBar,
  money,
  monthName,
  PageHeader,
  Pagination,
  profileHref,
  RAIL,
  selectClass,
  shortDate,
  Skeleton,
  StateBadge,
  TableSkeleton,
  useLoanData,
  useMeta,
  type Colour,
  type DueState,
  type EmployeeInfo,
} from "./shared";

type Summary = {
  employee: EmployeeInfo;
  loanCount: number;
  activeLoans: number;
  totalLoanAmount: number;
  totalRecovered: number;
  principalRecovered: number;
  interestRecovered: number;
  balance: number;
  monthlyEmi: number;
  nextDueDate: string | null;
  amountDueThisMonth: number;
  totalPending: number;
  overdueAmount: number;
  overdueDays: number;
  loanStartDate: string | null;
  expectedClosingDate: string | null;
  lastRecoveryDate: string | null;
  dueState: DueState;
  colour: Colour;
  status: "ACTIVE" | "CLOSED";
};

type Dashboard = {
  today: string;
  kpis: {
    employeesWithLoans: number;
    activeLoans: number;
    closedLoans: number;
    totalDisbursed: number;
    totalRecovered: number;
    principalRecovered: number;
    interestRecovered: number;
    totalOutstanding: number;
    principalOutstanding: number;
    dueThisMonth: number;
    scheduledThisMonth: number;
    collectedThisMonth: number;
    overdueAmount: number;
    overdueLoans: number;
    dueSoonLoans: number;
  };
  lastImport: { importCode: string; periodYear: number; periodMonth: number; committedAt: string } | null;
  charts: { monthly: MonthlyPoint[]; locations: LocationPoint[]; states: Record<string, number> };
  total: number;
  page: number;
  pageSize: number;
  employees: Summary[];
};

export function LoanDashboard({ canImport }: { canImport: boolean }) {
  const meta = useMeta();
  const [filters, setFilters] = useState({ q: "", locationId: "", departmentId: "", state: "", sort: "overdue" });
  const [page, setPage] = useState(1);
  const [view, setView] = useState<"cards" | "table">("cards");
  const url = useMemo(() => `/api/loan-recovery/dashboard${buildQuery({ ...filters, page, pageSize: 24 })}`, [filters, page]);
  const { data, error, loading, reload } = useLoanData<Dashboard>(url, ["LOAN_UPDATED", "METRICS_UPDATED", "LOAN_NOTIFICATION"]);

  function patch(p: Partial<typeof filters>) {
    setFilters((f) => ({ ...f, ...p }));
    setPage(1);
  }

  const k = data?.kpis;
  const collectionRate = k && k.scheduledThisMonth > 0 ? Math.round((k.collectedThisMonth / k.scheduledThisMonth) * 100) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Loan Dashboard"
        subtitle={
          data?.lastImport
            ? `Last monthly import: ${monthName(data.lastImport.periodYear, data.lastImport.periodMonth)} (${data.lastImport.importCode}) on ${dateTime(data.lastImport.committedAt)}`
            : "Live view of every employee loan, recovery and due amount"
        }
        actions={
          canImport ? (
            <Link href="/dashboard/loan-management/import" prefetch={false} className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800">
              <Upload className="h-4 w-4" /> Monthly Excel import
            </Link>
          ) : null
        }
      />

      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}

      <section aria-label="Key figures" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {k ? (
          (() => {
            const totalPortfolio = k.totalOutstanding + k.principalRecovered;
            const outstandingPct = totalPortfolio > 0 ? (k.totalOutstanding / totalPortfolio) * 100 : 0;
            const recoveredPct = totalPortfolio > 0 ? (k.principalRecovered / totalPortfolio) * 100 : 0;
            const duePct = collectionRate ?? (k.dueThisMonth > 0 ? 100 : 0);
            const overduePct = k.totalOutstanding > 0 ? (k.overdueAmount / k.totalOutstanding) * 100 : 0;
            return (
              <>
                <button
                  type="button"
                  onClick={() => patch({ state: "", sort: "overdue" })}
                  aria-pressed={!filters.state}
                  className={cn(
                    "card card-interactive animate-card-in flex flex-col justify-between p-4 text-left",
                    !filters.state && "border-brand-300 ring-2 ring-brand-500/25",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[13px] font-medium text-slate-600">Employees with loans</span>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100">
                      <Users className="h-4 w-4" />
                    </span>
                  </div>
                  <div className="mt-2">
                    <p className="text-2xl font-semibold tracking-tight text-slate-900">
                      <AnimatedNumber value={k.employeesWithLoans} />
                    </p>
                    <p className="mt-3 text-xs text-slate-500">{k.activeLoans} active · {k.closedLoans} closed</p>
                  </div>
                </button>
                <LiquidWaveCard
                  label="Total Loan Amount"
                  amount={k.totalDisbursed / 100}
                  currency
                  percent={100}
                  hint={`${k.activeLoans + k.closedLoans} total loans disbursed`}
                  tone="indigo"
                  active={filters.sort === "amount"}
                  onClick={() => patch({ state: "", sort: "amount" })}
                />
                <LiquidWaveCard
                  label="Total Amount Recovered"
                  amount={k.totalRecovered / 100}
                  currency
                  percent={recoveredPct}
                  hint={`Principal ${money(k.principalRecovered)} · Interest ${money(k.interestRecovered)}`}
                  tone="emerald"
                  active={filters.state === "CLOSED"}
                  onClick={() => patch({ state: filters.state === "CLOSED" ? "" : "CLOSED" })}
                />
                <LiquidWaveCard
                  label="Total Outstanding Balance"
                  amount={k.totalOutstanding / 100}
                  currency
                  percent={outstandingPct}
                  hint={`${k.activeLoans} active loans · ${k.employeesWithLoans} employees`}
                  tone="brand"
                  active={filters.state === "ACTIVE"}
                  onClick={() => patch({ state: filters.state === "ACTIVE" ? "" : "ACTIVE" })}
                />
                <LiquidWaveCard
                  label="Overdue Amount"
                  amount={k.overdueAmount / 100}
                  currency
                  percent={overduePct}
                  hint={`${k.overdueLoans} loans overdue`}
                  tone={k.overdueAmount > 0 ? "rose" : "emerald"}
                  active={filters.state === "OVERDUE"}
                  onClick={() => patch({ state: filters.state === "OVERDUE" ? "" : "OVERDUE", sort: "overdue" })}
                />
                <LiquidWaveCard
                  label="Upcoming EMI Payments"
                  amount={k.dueThisMonth / 100}
                  currency
                  percent={duePct}
                  hint={collectionRate === null ? `${k.dueSoonLoans} due soon` : `${money(k.collectedThisMonth)} collected (${collectionRate}%)`}
                  tone="amber"
                  active={filters.state === "DUE_SOON"}
                  onClick={() => patch({ state: filters.state === "DUE_SOON" ? "" : "DUE_SOON", sort: "nextDue" })}
                />
              </>
            );
          })()
        ) : (
          Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="card space-y-2 px-4 py-3">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-3 w-40" />
            </div>
          ))
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Monthly recovery" description="Last 12 months: principal and interest recovered against the scheduled EMI" />
          <CardBody>{data ? <RecoveryChart data={data.charts.monthly} /> : <Skeleton className="h-60 w-full" />}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Employees by status" description="Select a status to filter the list" />
          <CardBody>
            {data ? <StateBars counts={data.charts.states} active={filters.state || null} onSelect={(s) => patch({ state: s ?? "" })} /> : <Skeleton className="h-48 w-full" />}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Location-wise Loan Overview"
          description="Click a location card to filter employee loan records"
          action={
            filters.locationId ? (
              <button type="button" onClick={() => patch({ locationId: "" })} className="text-xs font-medium text-brand-600 hover:underline">
                Clear location filter
              </button>
            ) : null
          }
        />
        <CardBody className="space-y-4">
          {data ? (
            <>
              {data.charts.locations.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {data.charts.locations.map((loc) => {
                    const matched = meta.data?.locations.find(
                      (m) => m.code.toLowerCase() === loc.location.toLowerCase() || m.name.toLowerCase() === loc.location.toLowerCase(),
                    );
                    const locIdStr = matched ? String(matched.id) : "";
                    const isSelected = Boolean(locIdStr && filters.locationId === locIdStr);
                    const totalLoc = loc.outstanding + loc.recovered;
                    const recPct = totalLoc > 0 ? Math.round((loc.recovered / totalLoc) * 100) : 0;
                    return (
                      <button
                        key={loc.location}
                        type="button"
                        disabled={!matched}
                        onClick={() => matched && patch({ locationId: isSelected ? "" : locIdStr })}
                        className={cn(
                          "rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-left transition hover:border-brand-300 hover:shadow-sm",
                          isSelected && "border-brand-500 ring-2 ring-brand-500/30",
                          !matched && "cursor-default",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                            <MapPin className="h-4 w-4 text-brand-600" />
                            {matched ? `${matched.code} — ${matched.name}` : loc.location}
                          </span>
                          <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                            {loc.employees} employees
                          </span>
                        </div>
                        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <dt className="text-slate-500">Total loans</dt>
                            <dd className="font-semibold tabular-nums text-slate-900">{money(totalLoc)}</dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Recovered ({recPct}%)</dt>
                            <dd className="font-semibold tabular-nums text-emerald-600">{money(loc.recovered)}</dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Outstanding</dt>
                            <dd className="font-semibold tabular-nums text-slate-900">{money(loc.outstanding)}</dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Overdue</dt>
                            <dd className={cn("font-semibold tabular-nums", loc.overdue > 0 ? "text-red-600" : "text-slate-600")}>
                              {money(loc.overdue)}
                            </dd>
                          </div>
                        </dl>
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <LocationBars data={data.charts.locations} />
            </>
          ) : (
            <Skeleton className="h-32 w-full" />
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Employees with loans"
          description={data ? `${data.total} employee${data.total === 1 ? "" : "s"}` : undefined}
          action={
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 p-0.5">
              <button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")} className={cn("rounded-md p-1.5", view === "cards" ? "bg-slate-100 text-slate-900" : "text-slate-400")} aria-label="Card view">
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")} className={cn("rounded-md p-1.5", view === "table" ? "bg-slate-100 text-slate-900" : "text-slate-400")} aria-label="Table view">
                <List className="h-4 w-4" />
              </button>
            </div>
          }
        />
        <div className="border-b border-slate-100 px-5 py-3">
          <FilterBar meta={meta.data} q={filters.q} locationId={filters.locationId} departmentId={filters.departmentId} onChange={patch}>
            <select aria-label="Status" className={selectClass} value={filters.state} onChange={(e) => patch({ state: e.target.value })}>
              <option value="">All statuses</option>
              <option value="ACTIVE">Active loans</option>
              <option value="OVERDUE">Overdue</option>
              <option value="PARTIAL">Partially paid</option>
              <option value="DUE_TODAY">Due today</option>
              <option value="DUE_SOON">Due soon</option>
              <option value="UPCOMING">Upcoming</option>
              <option value="CLOSED">Closed</option>
            </select>
            <select aria-label="Sort by" className={selectClass} value={filters.sort} onChange={(e) => patch({ sort: e.target.value })}>
              <option value="overdue">Most overdue first</option>
              <option value="balance">Highest balance</option>
              <option value="nextDue">Next due date</option>
              <option value="amount">Loan amount</option>
              <option value="name">Name</option>
            </select>
          </FilterBar>
        </div>

        {!data && loading ? (
          <TableSkeleton />
        ) : data && data.employees.length === 0 ? (
          <EmptyState
            icon={<Wallet className="h-10 w-10" />}
            title="No employee loans found"
            description={filters.q || filters.locationId || filters.departmentId || filters.state ? "Try clearing the filters." : "Loans appear here once they are created or imported from the monthly Excel sheet."}
          />
        ) : data ? (
          <div className={cn(loading && "opacity-60 transition-opacity")}>
            {view === "cards" ? (
              <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-3">
                {data.employees.map((s) => (
                  <EmployeeLoanCard key={s.employee.id} s={s} />
                ))}
              </div>
            ) : (
              <EmployeeLoanTable rows={data.employees} />
            )}
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function EmployeeLoanCard({ s }: { s: Summary }) {
  const e = s.employee;
  const pct = s.totalLoanAmount > 0 ? Math.min(100, Math.round((s.principalRecovered / s.totalLoanAmount) * 100)) : 0;
  return (
    <Link href={profileHref(e.id)} prefetch={false} className={cn("card group block border-l-4 p-4 transition-colors duration-150 hover:border-brand-300", RAIL[s.colour])}>
      <div className="flex items-start gap-3">
        <EmployeeAvatar employee={e} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-900 group-hover:text-brand-600">{e.fullName}</p>
              <p className="truncate text-xs font-medium text-slate-500">{e.employeeCode}</p>
            </div>
            <StateBadge state={s.dueState} colour={s.colour} />
          </div>
          <p className="mt-1 truncate text-xs text-slate-500">
            {[e.locationCode, e.departmentName, e.designationName].filter(Boolean).join(" · ") || "—"}
          </p>
          <p className="truncate text-xs text-slate-500">{e.mobile}</p>
        </div>
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
        <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-2 text-xs">
          <Item label="Total loan" value={money(s.totalLoanAmount)} />
          <Item label="Remaining" value={money(s.balance)} strong />
          <Item label="Recovered" value={money(s.totalRecovered)} />
          <Item label="Monthly EMI" value={money(s.monthlyEmi)} />
        </dl>
        <ProgressRing percent={pct} size={56} strokeWidth={5} color={s.overdueAmount > 0 ? "#FF526B" : "#18C99A"} />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs sm:grid-cols-4">
        <Item label="Next due" value={shortDate(s.nextDueDate)} />
        <Item label="Due month" value={money(s.amountDueThisMonth)} />
        <Item label="Pending" value={money(s.totalPending)} red={s.overdueAmount > 0} />
        <Item label="Closing" value={shortDate(s.expectedClosingDate)} />
      </dl>

      <div className="mt-3">
        <AnimatedBar percent={pct} colorClass={s.overdueAmount > 0 ? "bg-rose-500" : "bg-emerald-500"} />
        <p className="mt-1.5 flex justify-between text-[11px] text-slate-500">
          <span>{pct}% principal recovered</span>
          {s.overdueDays > 0 ? <span className="font-semibold text-red-600">{s.overdueDays} days overdue</span> : <span>Since {shortDate(s.loanStartDate)}</span>}
        </p>
      </div>
    </Link>
  );
}

function Item({ label, value, strong, red }: { label: string; value: string; strong?: boolean; red?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className={cn("truncate tabular-nums text-slate-800", strong && "font-semibold text-slate-900", red && "font-semibold text-red-700")}>{value}</dd>
    </div>
  );
}

function EmployeeLoanTable({ rows }: { rows: Summary[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-100">
        <thead className="table-head">
          <tr>
            <th className="px-4 py-2.5">Employee</th>
            <th className="px-4 py-2.5">Dept / Designation</th>
            <th className="px-4 py-2.5 text-right">Total loan</th>
            <th className="px-4 py-2.5 text-right">Recovered</th>
            <th className="px-4 py-2.5 text-right">Remaining</th>
            <th className="px-4 py-2.5 text-right">EMI</th>
            <th className="px-4 py-2.5">Next due</th>
            <th className="px-4 py-2.5 text-right">Due this month</th>
            <th className="px-4 py-2.5 text-right">Total pending</th>
            <th className="px-4 py-2.5">Start</th>
            <th className="px-4 py-2.5">Expected closing</th>
            <th className="px-4 py-2.5">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {rows.map((s) => (
            <tr key={s.employee.id} className="hover:bg-slate-50">
              <td className="px-4 py-2.5">
                <EmployeeCell employee={s.employee} href={profileHref(s.employee.id)} />
              </td>
              <td className="max-w-[12rem] truncate px-4 py-2.5 text-xs text-slate-600">
                {[s.employee.departmentName, s.employee.designationName].filter(Boolean).join(" / ") || "—"}
              </td>
              <td className="table-cell text-right tabular-nums">{money(s.totalLoanAmount)}</td>
              <td className="table-cell text-right tabular-nums">{money(s.totalRecovered)}</td>
              <td className="table-cell text-right font-semibold tabular-nums">{money(s.balance)}</td>
              <td className="table-cell text-right tabular-nums">{money(s.monthlyEmi)}</td>
              <td className="table-cell">{shortDate(s.nextDueDate)}</td>
              <td className="table-cell text-right tabular-nums">{money(s.amountDueThisMonth)}</td>
              <td className={cn("table-cell text-right tabular-nums", s.overdueAmount > 0 && "font-semibold text-red-700")}>{money(s.totalPending)}</td>
              <td className="table-cell">{shortDate(s.loanStartDate)}</td>
              <td className="table-cell">{shortDate(s.expectedClosingDate)}</td>
              <td className="table-cell">
                <StateBadge state={s.dueState} colour={s.colour} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
