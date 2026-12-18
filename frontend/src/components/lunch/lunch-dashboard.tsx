"use client";

import { useMemo } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarCheck, CalendarClock, FileSpreadsheet, IndianRupee, Plus, Upload, Users } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { GroupedColumns, HorizontalBars, TrendLine } from "./charts";
import {
  ErrorBanner,
  KpiCard,
  LunchFilterBar,
  PageHeader,
  Skeleton,
  StateBadge,
  STATUS_COLOUR,
  dateTime,
  filterQuery,
  money,
  useLunchData,
  useLunchMeta,
  useUrlFilters,
  type LunchFilterState,
  type Totals,
} from "./shared";
import type { RecordStatus } from "@bsc/backend/lib/lunch/constants";

type Dashboard = {
  today: string;
  currentPeriod: { year: number; month: number; label: string };
  previousPeriod: { year: number; month: number; label: string };
  kpis: {
    employees: number;
    totalAmount: number;
    amountPaid: number;
    remainingAmount: number;
    records: number;
    currentMonthAmount: number;
    currentMonthRecords: number;
    previousMonthAmount: number;
    previousMonthRecords: number;
    pendingRecords: number;
    pendingAmount: number;
  };
  charts: {
    monthly: ({ key: string; label: string } & Totals)[];
    comparison: { year: number; previousYear: number; months: { label: string; current: number; previous: number }[] };
    trend: { key: string; label: string; lunchAmount: number; employees: number; average: number }[];
    locations: ({ locationId: number | null; name: string; code: string | null } & Totals)[];
    employees: ({ employeeId: number; employeeCode: string; fullName: string } & Totals)[];
    statuses: { status: RecordStatus; label: string; records: number; amount: number }[];
  };
  lastImport: { importCode: string; fileName: string; committedAt: string; inserted: number; updated: number } | null;
};

const linkButton = "inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium";

export function LunchDashboard({ initialFilters }: { initialFilters?: Partial<LunchFilterState> }) {
  const meta = useLunchMeta();
  const { filters, patch, reset } = useUrlFilters(initialFilters);
  const url = useMemo(() => `/api/lunch/dashboard${filterQuery(filters)}`, [filters]);
  const { data, error, loading, reload } = useLunchData<Dashboard>(url);
  const perms = meta.data?.permissions;
  const k = data?.kpis;
  const change = k && k.previousMonthAmount > 0 ? Math.round(((k.currentMonthAmount - k.previousMonthAmount) / k.previousMonthAmount) * 100) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lunch Amount Dashboard"
        subtitle={
          data?.lastImport
            ? `Last Excel import ${data.lastImport.importCode} on ${dateTime(data.lastImport.committedAt)} — ${data.lastImport.inserted} added, ${data.lastImport.updated} updated`
            : "Employee lunch amounts from manual entries and Excel imports"
        }
        actions={
          <>
            {perms?.create ? (
              <Link href="/dashboard/lunch-amount/new" prefetch={false} className={`${linkButton} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
                <Plus className="h-4 w-4" /> Add lunch amount
              </Link>
            ) : null}
            {perms?.import ? (
              <Link href="/dashboard/lunch-amount/import" prefetch={false} className={`${linkButton} bg-brand-700 text-white hover:bg-brand-800`}>
                <Upload className="h-4 w-4" /> Upload Excel
              </Link>
            ) : null}
          </>
        }
      />

      <LunchFilterBar meta={meta.data} filters={filters} onChange={patch} onReset={reset} show={{ status: true, department: true }} />

      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}

      <section aria-label="Summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy={loading}>
        {!k ? (
          Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[88px]" />)
        ) : (
          <>
            <KpiCard icon={Users} label="Employees with lunch records" value={k.employees.toLocaleString("en-IN")} hint="Distinct employees in the filtered records" />
            <KpiCard icon={IndianRupee} label="Total lunch amount" value={money(k.totalAmount)} hint={`Paid ${money(k.amountPaid)} · remaining ${money(k.remainingAmount)}`} tone="emerald" />
            <KpiCard
              icon={CalendarCheck}
              label={`Current month (${data!.currentPeriod.label})`}
              value={money(k.currentMonthAmount)}
              hint={`${k.currentMonthRecords} record(s)${change !== null ? ` · ${change >= 0 ? "+" : ""}${change}% vs previous month` : ""}`}
              tooltip="Calendar month; location, department, employee and status filters apply, date filters do not"
            />
            <KpiCard
              icon={CalendarClock}
              label={`Previous month (${data!.previousPeriod.label})`}
              value={money(k.previousMonthAmount)}
              hint={`${k.previousMonthRecords} record(s)`}
              tone="slate"
              tooltip="Calendar month; location, department, employee and status filters apply, date filters do not"
            />
            <KpiCard icon={FileSpreadsheet} label="Total records" value={k.records.toLocaleString("en-IN")} hint="Saved lunch records matching the filters" tone="slate" />
            <KpiCard
              icon={AlertTriangle}
              label="Pending or incomplete records"
              value={k.pendingRecords.toLocaleString("en-IN")}
              hint={`${money(k.pendingAmount)} not yet paid (pending, partially paid or on hold)`}
              tone="amber"
            />
          </>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Monthly lunch amount summary" description="Lunch amount and amount paid for the 12 months shown" />
          <CardBody>
            {data ? (
              <GroupedColumns
                ariaLabel="Monthly lunch amount and amount paid"
                labels={["Lunch amount", "Amount paid"]}
                data={data.charts.monthly.map((m) => ({ label: m.label, a: m.lunchAmount, b: m.amountPaid, meta: `${m.records} record(s), ${m.employees} employee(s)` }))}
              />
            ) : (
              <Skeleton className="h-64" />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Monthly comparison"
            description={data ? `${data.charts.comparison.year} compared with ${data.charts.comparison.previousYear}, month by month` : "Year on year"}
          />
          <CardBody>
            {data ? (
              <GroupedColumns
                ariaLabel="Lunch amount by month, this year compared with last year"
                labels={[String(data.charts.comparison.year), String(data.charts.comparison.previousYear)]}
                data={data.charts.comparison.months.map((m) => ({ label: m.label, a: m.current, b: m.previous }))}
              />
            ) : (
              <Skeleton className="h-64" />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Location-wise lunch amount" description="Total lunch amount per store location" />
          <CardBody>
            {data ? (
              <HorizontalBars
                ariaLabel="Lunch amount by location"
                data={data.charts.locations.map((l) => ({
                  key: String(l.locationId ?? "none"),
                  label: l.name,
                  sublabel: l.code,
                  value: l.lunchAmount,
                  detail: `${l.employees} employee(s), ${l.records} record(s)`,
                }))}
              />
            ) : (
              <Skeleton className="h-64" />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Employee-wise lunch amount"
            description="Top 10 employees by total lunch amount"
            action={
              <Link href={`/dashboard/lunch-amount/reports/employee${filterQuery(filters)}`} prefetch={false} className="text-xs font-medium text-brand-700 hover:underline">
                Full report
              </Link>
            }
          />
          <CardBody>
            {data ? (
              <HorizontalBars
                ariaLabel="Top employees by lunch amount"
                data={data.charts.employees.map((e) => ({
                  key: String(e.employeeId),
                  label: e.fullName,
                  sublabel: e.employeeCode,
                  value: e.lunchAmount,
                  detail: `${e.records} month(s) recorded`,
                }))}
              />
            ) : (
              <Skeleton className="h-64" />
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Lunch amount trend" description="Total monthly lunch amount over the last 24 months, with employees and average per employee in the tooltip" />
        <CardBody>
          {data ? (
            <TrendLine
              ariaLabel="Monthly lunch amount trend over 24 months"
              data={data.charts.trend.map((t) => ({ key: t.key, label: t.label, value: t.lunchAmount, employees: t.employees, average: t.average }))}
            />
          ) : (
            <Skeleton className="h-56" />
          )}
        </CardBody>
      </Card>

      {data && data.charts.statuses.length ? (
        <Card>
          <CardHeader title="Records by status" description="Payment status of the filtered records" />
          <CardBody className="flex flex-wrap gap-3">
            {data.charts.statuses.map((s) => (
              <Link
                key={s.status}
                href={`/dashboard/lunch-amount/records${filterQuery({ ...filters, status: s.status })}`}
                prefetch={false}
                className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"
              >
                <StateBadge state={s.status} colour={STATUS_COLOUR[s.status]} label={s.label} />
                <span className="text-sm tabular-nums text-slate-700">
                  {s.records} · {money(s.amount)}
                </span>
              </Link>
            ))}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
