"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatedBar, AnimatedNumber, LiquidWaveCard, type LiquidTone } from "@/components/ui/animated-metrics";
import {
  Banknote,
  Users,
  Clock,
  AlertCircle,
  TrendingUp,
  CreditCard,
  ShieldCheck,
  Layers,
  FileText,
  ThumbsUp,
  ThumbsDown,
  Coins,
} from "lucide-react";

type Detail = {
  employeeName: string;
  employeeCode: string;
  amount: number;
  reference: string;
};

type MonthData = {
  month: string;
  disbursed: number;
  recovered: number;
  disbursementDetails?: Detail[];
  recoveryDetails?: Detail[];
};

type Totals = {
  employeesTakenLoan: number;
  totalLoans: number;
  pendingLoans: number;
  approvedLoans: number;
  rejectedLoans: number;
  totalDisbursed: number;
  totalRepaid: number;
  principalRecovered: number;
  interestRecovered: number;
  outstanding: number;
  monthlyRecovery: number;
  pendingInstallments: number;
  overdueInstallments: number;
  fullyRepaidLoans: number;
  activeLoans: number;
  employeesWithLoans: number;
};

type AnalyticsData = {
  totals: Totals;
  months: MonthData[];
  statuses: Record<string, number>;
};

type Card = {
  key: keyof Totals;
  label: string;
  icon: React.ElementType;
  color: string;
  isCurrency: boolean;
  filter?: string;
};

const CARDS: Card[] = [
  { key: "employeesTakenLoan", label: "Total Borrowers", icon: Users, color: "text-blue-600 bg-blue-50 border-blue-200", isCurrency: false },
  { key: "totalLoans", label: "Total Loans Applied", icon: FileText, color: "text-slate-700 bg-slate-50 border-slate-200", isCurrency: false },
  { key: "pendingLoans", label: "Pending Applications", icon: Clock, color: "text-amber-600 bg-amber-50 border-amber-200", isCurrency: false, filter: "PENDING" },
  { key: "approvedLoans", label: "Approved Loans", icon: ThumbsUp, color: "text-blue-700 bg-blue-50 border-blue-200", isCurrency: false, filter: "APPROVED" },
  { key: "rejectedLoans", label: "Rejected Applications", icon: ThumbsDown, color: "text-rose-700 bg-rose-50 border-rose-200", isCurrency: false, filter: "REJECTED" },
  { key: "totalDisbursed", label: "Total Amount Disbursed", icon: Banknote, color: "text-indigo-600 bg-indigo-50 border-indigo-200", isCurrency: true },
  { key: "principalRecovered", label: "Principal Recovered", icon: Coins, color: "text-emerald-700 bg-emerald-50 border-emerald-200", isCurrency: true },
  { key: "interestRecovered", label: "Interest Recovered", icon: TrendingUp, color: "text-teal-700 bg-teal-50 border-teal-200", isCurrency: true },
  { key: "outstanding", label: "Total Outstanding", icon: AlertCircle, color: "text-rose-600 bg-rose-50 border-rose-200", isCurrency: true },
  { key: "monthlyRecovery", label: "Current Month Recovery", icon: CreditCard, color: "text-amber-600 bg-amber-50 border-amber-200", isCurrency: true },
  { key: "pendingInstallments", label: "Pending Installments", icon: Clock, color: "text-slate-600 bg-slate-50 border-slate-200", isCurrency: false },
  { key: "overdueInstallments", label: "Overdue Installments", icon: AlertCircle, color: "text-red-700 bg-red-50 border-red-200", isCurrency: false },
  { key: "fullyRepaidLoans", label: "Fully Repaid Loans", icon: ShieldCheck, color: "text-teal-600 bg-teal-50 border-teal-200", isCurrency: false, filter: "CLOSED" },
  { key: "activeLoans", label: "Active Loans", icon: Layers, color: "text-cyan-600 bg-cyan-50 border-cyan-200", isCurrency: false, filter: "ACTIVE" },
];

const money = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n / 100);

const istToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );

function shift(date: string, days: number) {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function monthFirst(date: string, offset = 0) {
  const d = new Date(`${date}T00:00:00.000Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
}

function monthLast(date: string, offset = 0) {
  const d = new Date(`${date}T00:00:00.000Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset + 1, 0)).toISOString().slice(0, 10);
}

function financialYearStart(date: string) {
  const d = new Date(`${date}T00:00:00.000Z`);
  const year = d.getUTCMonth() + 1 >= 4 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${year}-04-01`;
}

type Preset = "all" | "today" | "yesterday" | "week" | "month" | "prev_month" | "last_3" | "last_6" | "fy" | "custom";

const PRESETS: { key: Preset; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "This Week" },
  { key: "month", label: "This Month" },
  { key: "prev_month", label: "Previous Month" },
  { key: "last_3", label: "Last 3 Months" },
  { key: "last_6", label: "Last 6 Months" },
  { key: "fy", label: "Current Financial Year" },
  { key: "custom", label: "Custom Range" },
];

function rangeFor(preset: Preset, today: string, customFrom: string, customTo: string): { from: string; to: string } | null {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = shift(today, -1);
      return { from: y, to: y };
    }
    case "week": {
      const day = new Date(`${today}T00:00:00.000Z`).getUTCDay();
      const monday = shift(today, -((day + 6) % 7));
      return { from: monday, to: today };
    }
    case "month":
      return { from: monthFirst(today), to: today };
    case "prev_month":
      return { from: monthFirst(today, -1), to: monthLast(today, -1) };
    case "last_3":
      return { from: monthFirst(today, -2), to: today };
    case "last_6":
      return { from: monthFirst(today, -5), to: today };
    case "fy": {
      const start = financialYearStart(today);
      const end = `${Number(start.slice(0, 4)) + 1}-03-31`;
      return { from: start, to: end };
    }
    case "custom":
      return customFrom && customTo ? { from: customFrom, to: customTo } : null;
    default:
      return null;
  }
}

export function LoanAnalyticsPanel({
  query,
  revision,
  activeStatus = "",
  onFilterStatus,
}: {
  query: string;
  revision: number;
  activeStatus?: string;
  onFilterStatus?: (status: string) => void;
}) {
  const today = useMemo(istToday, []);
  const [preset, setPreset] = useState<Preset>("all");
  const [customFrom, setCustomFrom] = useState(monthFirst(today));
  const [customTo, setCustomTo] = useState(today);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState("");
  const [activeMonth, setActiveMonth] = useState<MonthData | null>(null);

  const range = rangeFor(preset, today, customFrom, customTo);
  const rangeFrom = range?.from;
  const rangeTo = range?.to;
  const analyticsQuery = useMemo(() => {
    const params = new URLSearchParams(query);
    if (rangeFrom && rangeTo) {
      params.set("from", rangeFrom);
      params.set("to", rangeTo);
    }
    return params.toString();
  }, [query, rangeFrom, rangeTo]);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    fetch("/api/loans/analytics?" + analyticsQuery, { signal: controller.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        setData(d);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, [analyticsQuery, revision]);

  const maxMonthValue = Math.max(1, ...(data?.months ?? []).flatMap((m) => [m.disbursed, m.recovered]));

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Period</span>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setPreset(item.key)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                preset === item.key
                  ? "border-brand-600 bg-brand-700 text-white"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {preset === "custom" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="date"
              aria-label="From date"
              value={customFrom}
              max={customTo}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="rounded border border-slate-300 px-2 py-1 text-xs"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              aria-label="To date"
              value={customTo}
              min={customFrom}
              onChange={(e) => setCustomTo(e.target.value)}
              className="rounded border border-slate-300 px-2 py-1 text-xs"
            />
          </div>
        )}
        {range && (
          <span className="text-[11px] text-slate-500">
            {range.from} → {range.to}
          </span>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Loan analytics error: {error}
        </div>
      )}

      {!data ? (
        <div className="grid animate-pulse gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {Array.from({ length: 14 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 bg-slate-100" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {CARDS.map(({ key, label, icon: Icon, color, isCurrency, filter }) => {
            const value = data.totals[key] ?? 0;
            const isActive = Boolean(filter) && filter === activeStatus;
            const clickable = Boolean(filter && onFilterStatus);
            if (isCurrency) {
              const base = data.totals.totalDisbursed || value || 1;
              const pct =
                key === "totalDisbursed"
                  ? value > 0
                    ? 100
                    : 0
                  : key === "monthlyRecovery"
                    ? data.totals.totalRepaid > 0
                      ? (value / data.totals.totalRepaid) * 100
                      : 0
                    : (value / base) * 100;
              const tone: LiquidTone =
                key === "totalRepaid" || key === "principalRecovered"
                  ? "emerald"
                  : key === "interestRecovered"
                    ? "indigo"
                    : key === "outstanding"
                      ? "amber"
                      : "brand";
              return (
                <LiquidWaveCard
                  key={key}
                  label={label}
                  amount={value / 100}
                  percent={pct}
                  tone={tone}
                  active={isActive}
                  onClick={clickable ? () => filter && onFilterStatus?.(isActive ? "" : filter) : undefined}
                  icon={
                    <span className={`inline-flex shrink-0 rounded-lg border p-1 ${color}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                  }
                />
              );
            }
            return (
              <button
                key={key}
                type="button"
                disabled={!clickable}
                onClick={() => filter && onFilterStatus?.(isActive ? "" : filter)}
                title={clickable ? `Show ${label.toLowerCase()} in the loan register` : undefined}
                className={`animate-card-in group relative flex flex-col justify-between overflow-hidden rounded-xl border bg-white p-4 text-left shadow-sm transition-colors hover:border-brand-300 ${
                  isActive ? "border-brand-500 ring-2 ring-brand-500/30" : "hover:shadow-raised"
                } ${clickable ? "cursor-pointer" : "cursor-default"}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-medium leading-tight text-slate-500">{label}</span>
                  <span className={`inline-flex shrink-0 rounded-lg border p-1.5 ${color}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <p className="mt-2 text-lg font-bold tracking-tight text-slate-900">
                  <AnimatedNumber value={value} />
                </p>
              </button>
            );
          })}
        </div>
      )}

      {data && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Disbursement &amp; Recovery Timeline</h3>
              <p className="text-xs text-slate-500">
                Every figure comes from recorded disbursements and repayments. Select a month to inspect transactions.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-sm bg-blue-600" /> Disbursed
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-sm bg-emerald-600" /> Recovered
              </span>
            </div>
          </div>

          {data.months.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No loan activity recorded for this period. Adjust the filters or record a disbursement.
            </p>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {data.months.map((m) => {
                  const isSelected = activeMonth?.month === m.month;
                  return (
                    <button
                      key={m.month}
                      type="button"
                      onClick={() => setActiveMonth(isSelected ? null : m)}
                      className={`flex flex-col rounded-lg border p-3 text-left transition ${
                        isSelected
                          ? "border-brand-600 bg-brand-50/50 ring-2 ring-brand-500/20"
                          : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                        <span>{m.month}</span>
                        {(m.disbursementDetails?.length || m.recoveryDetails?.length) ? (
                          <span className="rounded bg-slate-200 px-1 text-[10px] text-slate-700">
                            {(m.disbursementDetails?.length || 0) + (m.recoveryDetails?.length || 0)}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-2 space-y-1.5">
                        <div>
                          <div className="flex justify-between text-[11px] font-medium text-blue-700">
                            <span>Disb</span>
                            <span>{money(m.disbursed)}</span>
                          </div>
                          <div className="mt-0.5">
                            <AnimatedBar percent={(m.disbursed / maxMonthValue) * 100} colorClass="bg-blue-600" />
                          </div>
                        </div>
                        <div>
                          <div className="flex justify-between text-[11px] font-medium text-emerald-700">
                            <span>Rec</span>
                            <span>{money(m.recovered)}</span>
                          </div>
                          <div className="mt-0.5">
                            <AnimatedBar percent={(m.recovered / maxMonthValue) * 100} colorClass="bg-emerald-600" />
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {activeMonth && (
                <div className="mt-4 rounded-lg border border-brand-200 bg-brand-50/30 p-4">
                  <div className="flex items-center justify-between border-b border-brand-200 pb-2">
                    <h4 className="text-sm font-bold text-brand-900">Transaction breakdown for {activeMonth.month}</h4>
                    <button type="button" onClick={() => setActiveMonth(null)} className="text-xs text-brand-700 hover:underline">
                      Close
                    </button>
                  </div>
                  <div className="mt-3 grid gap-4 text-xs md:grid-cols-2">
                    <div>
                      <h5 className="mb-1 flex items-center gap-1.5 font-semibold text-blue-800">
                        <span className="h-2 w-2 rounded-full bg-blue-600" /> Disbursements (
                        {activeMonth.disbursementDetails?.length || 0})
                      </h5>
                      {!activeMonth.disbursementDetails?.length ? (
                        <p className="py-1 italic text-slate-400">No disbursements this month.</p>
                      ) : (
                        <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                          {activeMonth.disbursementDetails.map((d, i) => (
                            <li key={i} className="flex items-center justify-between rounded border bg-white p-2">
                              <span className="font-medium text-slate-800">
                                {d.employeeName} <span className="font-mono text-slate-500">({d.employeeCode})</span>
                              </span>
                              <span className="font-bold text-blue-700">{money(d.amount)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div>
                      <h5 className="mb-1 flex items-center gap-1.5 font-semibold text-emerald-800">
                        <span className="h-2 w-2 rounded-full bg-emerald-600" /> Recoveries (
                        {activeMonth.recoveryDetails?.length || 0})
                      </h5>
                      {!activeMonth.recoveryDetails?.length ? (
                        <p className="py-1 italic text-slate-400">No recoveries this month.</p>
                      ) : (
                        <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                          {activeMonth.recoveryDetails.map((r, i) => (
                            <li key={i} className="flex items-center justify-between rounded border bg-white p-2">
                              <span className="font-medium text-slate-800">
                                {r.employeeName} <span className="font-mono text-slate-500">({r.employeeCode})</span>
                              </span>
                              <span className="font-bold text-emerald-700">{money(r.amount)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
            <span className="font-semibold text-slate-500">Portfolio statuses:</span>
            {Object.entries(data.statuses).map(([st, count]) => (
              <button
                key={st}
                type="button"
                onClick={() => onFilterStatus?.(activeStatus === st ? "" : st)}
                className={`rounded-full px-2.5 py-0.5 font-bold ${
                  st === "ACTIVE"
                    ? "bg-emerald-100 text-emerald-800"
                    : st === "APPROVED"
                      ? "bg-blue-100 text-blue-800"
                      : st === "CLOSED"
                        ? "bg-slate-100 text-slate-700"
                        : st === "PENDING"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-rose-100 text-rose-800"
                } ${activeStatus === st ? "ring-2 ring-brand-500/40" : ""}`}
              >
                {st}: {count}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
