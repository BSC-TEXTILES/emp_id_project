"use client";

import { useEffect, useState } from "react";
import {
  Banknote,
  Users,
  CheckCircle2,
  Clock,
  AlertCircle,
  TrendingUp,
  CreditCard,
  UserCheck,
  ShieldCheck,
  Layers,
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

type AnalyticsData = {
  totals: {
    employeesTakenLoan: number;
    totalDisbursed: number;
    totalRepaid: number;
    outstanding: number;
    monthlyRecovery: number;
    pendingInstallments: number;
    overdueInstallments: number;
    fullyRepaidLoans: number;
    activeLoans: number;
    employeesWithLoans: number;
  };
  months: MonthData[];
  statuses: Record<string, number>;
};

const STAT_CONFIG: {
  key: keyof AnalyticsData["totals"];
  label: string;
  icon: React.ElementType;
  color: string;
  isCurrency: boolean;
}[] = [
  { key: "employeesTakenLoan", label: "Total Borrowers", icon: Users, color: "text-blue-600 bg-blue-50 border-blue-200", isCurrency: false },
  { key: "totalDisbursed", label: "Total Disbursed", icon: Banknote, color: "text-indigo-600 bg-indigo-50 border-indigo-200", isCurrency: true },
  { key: "totalRepaid", label: "Total Repaid", icon: CheckCircle2, color: "text-emerald-600 bg-emerald-50 border-emerald-200", isCurrency: true },
  { key: "outstanding", label: "Total Outstanding", icon: TrendingUp, color: "text-rose-600 bg-rose-50 border-rose-200", isCurrency: true },
  { key: "monthlyRecovery", label: "Current Month Recovery", icon: CreditCard, color: "text-amber-600 bg-amber-50 border-amber-200", isCurrency: true },
  { key: "pendingInstallments", label: "Pending Installments", icon: Clock, color: "text-slate-600 bg-slate-50 border-slate-200", isCurrency: false },
  { key: "overdueInstallments", label: "Overdue Installments", icon: AlertCircle, color: "text-red-700 bg-red-50 border-red-200", isCurrency: false },
  { key: "fullyRepaidLoans", label: "Fully Repaid Loans", icon: ShieldCheck, color: "text-teal-600 bg-teal-50 border-teal-200", isCurrency: false },
  { key: "activeLoans", label: "Active Loans", icon: Layers, color: "text-cyan-600 bg-cyan-50 border-cyan-200", isCurrency: false },
  { key: "employeesWithLoans", label: "Active Borrowers", icon: UserCheck, color: "text-purple-600 bg-purple-50 border-purple-200", isCurrency: false },
];

const money = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n / 100);

export function LoanAnalyticsPanel({ query, revision }: { query: string; revision: number }) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState("");
  const [activeMonth, setActiveMonth] = useState<MonthData | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    fetch("/api/loans/analytics?" + query, { signal: controller.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        setData(d);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, [query, revision]);

  if (error) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Loan Analytics Error: {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 animate-pulse">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl bg-slate-100 border border-slate-200" />
        ))}
      </div>
    );
  }

  const maxMonthValue = Math.max(1, ...data.months.flatMap((m) => [m.disbursed, m.recovered]));

  return (
    <section className="space-y-6">
      {/* 10 Live Dynamic Statistics Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {STAT_CONFIG.map(({ key, label, icon: Icon, color, isCurrency }) => {
          const val = data.totals[key] ?? 0;
          return (
            <div
              key={key}
              className="group relative flex flex-col justify-between overflow-hidden rounded-xl border bg-white p-4 shadow-sm transition hover:shadow-md"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{label}</span>
                <span className={`inline-flex rounded-lg p-2 border ${color}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-3">
                <p className="text-xl font-bold tracking-tight text-slate-900">
                  {isCurrency ? money(val) : val.toLocaleString("en-IN")}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* 12-Month Disbursement & Recovery Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">12-Month Disbursement & Recovery Analysis</h3>
            <p className="text-xs text-slate-500">
              Interactive timeline. Hover or click on any month to inspect individual employee transactions.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-medium">
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-blue-600 inline-block" /> Disbursed
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-emerald-600 inline-block" /> Recovered
            </span>
          </div>
        </div>

        {data.months.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">No monthly disbursement data recorded.</p>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
              {data.months.map((m) => {
                const isSelected = activeMonth?.month === m.month;
                return (
                  <button
                    key={m.month}
                    type="button"
                    onClick={() => setActiveMonth(isSelected ? null : m)}
                    className={`flex flex-col text-left p-3 rounded-lg border transition ${
                      isSelected
                        ? "border-brand-600 bg-brand-50/50 ring-2 ring-brand-500/20"
                        : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex justify-between items-center text-xs font-bold text-slate-700">
                      <span>{m.month}</span>
                      {(m.disbursementDetails?.length || m.recoveryDetails?.length) ? (
                        <span className="text-[10px] px-1 rounded bg-slate-200 text-slate-700">
                          {(m.disbursementDetails?.length || 0) + (m.recoveryDetails?.length || 0)}
                        </span>
                      ) : null}
                    </div>
                    {/* Bars */}
                    <div className="mt-2 space-y-1.5">
                      <div>
                        <div className="flex justify-between text-[11px] text-blue-700 font-medium">
                          <span>Disb</span>
                          <span>{money(m.disbursed)}</span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mt-0.5">
                          <div
                            className="h-full bg-blue-600 rounded-full transition-all"
                            style={{ width: `${Math.min(100, (m.disbursed / maxMonthValue) * 100)}%` }}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-emerald-700 font-medium">
                          <span>Rec</span>
                          <span>{money(m.recovered)}</span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mt-0.5">
                          <div
                            className="h-full bg-emerald-600 rounded-full transition-all"
                            style={{ width: `${Math.min(100, (m.recovered / maxMonthValue) * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Drilldown details on active month */}
            {activeMonth && (
              <div className="mt-4 rounded-lg border border-brand-200 bg-brand-50/30 p-4 animate-in fade-in">
                <div className="flex items-center justify-between border-b border-brand-200 pb-2">
                  <h4 className="text-sm font-bold text-brand-900">
                    Transaction Breakdown for {activeMonth.month}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveMonth(null)}
                    className="text-xs text-brand-700 hover:underline"
                  >
                    Close
                  </button>
                </div>
                <div className="mt-3 grid gap-4 md:grid-cols-2 text-xs">
                  <div>
                    <h5 className="font-semibold text-blue-800 mb-1 flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-blue-600" /> Disbursements ({activeMonth.disbursementDetails?.length || 0})
                    </h5>
                    {!activeMonth.disbursementDetails?.length ? (
                      <p className="text-slate-400 italic py-1">No disbursements this month.</p>
                    ) : (
                      <ul className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {activeMonth.disbursementDetails.map((d, i) => (
                          <li key={i} className="flex justify-between items-center rounded bg-white p-2 border shadow-xs">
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
                    <h5 className="font-semibold text-emerald-800 mb-1 flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-600" /> Recoveries / Repayments ({activeMonth.recoveryDetails?.length || 0})
                    </h5>
                    {!activeMonth.recoveryDetails?.length ? (
                      <p className="text-slate-400 italic py-1">No recoveries this month.</p>
                    ) : (
                      <ul className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {activeMonth.recoveryDetails.map((r, i) => (
                          <li key={i} className="flex justify-between items-center rounded bg-white p-2 border shadow-xs">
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

        {/* Status Breakdown Pills */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
          <span className="font-semibold text-slate-500">Portfolio Statuses:</span>
          {Object.entries(data.statuses).map(([st, count]) => (
            <span
              key={st}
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
              }`}
            >
              {st}: {count}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
