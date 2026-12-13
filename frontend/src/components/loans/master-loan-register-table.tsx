"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Printer, RefreshCw, Search } from "lucide-react";

export type MasterRegisterCell = number | "CLEAR" | null;

export type MasterRegisterRow = {
  month: string; // YYYY-MM
  empNo: string;
  name: string;
  loanAmt: number;
  emiAmt: number;
  deductions: MasterRegisterCell[]; // 21 entries (F..Z)
  priorRecovered?: number;
  remarks?: string;
};

type RegisterJsonResponse = {
  startYear: number;
  headers: string[];
  monthNames: string[];
  rows: MasterRegisterRow[];
  totals: {
    count: number;
    loanAmt: number;
    emiAmt: number;
    deduction: number;
    balance: number;
  };
};

const MASTER_MONTH_HEADERS = [
  "FEB", "MAR", "APRIL", "MAY", "JUN", "JULY", "AUG", "SEP", "OCT",
  "NOV", "DEC", "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT",
] as const;

const fmtInr = (n: number) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(n));

function fmtSectionMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  const abbr = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1] ?? "";
  return `${abbr}-${String(y).slice(-2)}`;
}

export function MasterLoanRegisterTable({
  title = "BSC Textiles — 29-Column Master Loan Register",
  defaultCycle = 2026,
  employeeId,
  remarkFilterDefault = "ALL",
  compact = false,
  refreshKey = 0,
}: {
  title?: string;
  defaultCycle?: number;
  employeeId?: number;
  remarkFilterDefault?: "ALL" | "CLEAR LOAN" | "NOT CLEAR";
  compact?: boolean;
  refreshKey?: number;
}) {
  const [cycle, setCycle] = useState(defaultCycle);
  const [q, setQ] = useState("");
  const [remarkFilter, setRemarkFilter] = useState<"ALL" | "CLEAR LOAN" | "NOT CLEAR">(remarkFilterDefault);
  const [data, setData] = useState<RegisterJsonResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ format: "register-json", cycle: String(cycle) });
      if (q.trim()) params.set("q", q.trim());
      if (employeeId) params.set("employeeId", String(employeeId));
      const res = await fetch(`/api/loans/excel?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load master register");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load master register");
    } finally {
      setLoading(false);
    }
  }, [cycle, q, employeeId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const filteredRows = useMemo(() => {
    if (!data?.rows) return [];
    if (remarkFilter === "ALL") return data.rows;
    return data.rows.filter((r) => (r.remarks ?? "").toUpperCase().includes(remarkFilter));
  }, [data, remarkFilter]);

  const groupedSections = useMemo(() => {
    const sections: Array<{ month: string; rows: MasterRegisterRow[] }> = [];
    for (const row of filteredRows) {
      const last = sections[sections.length - 1];
      if (!last || last.month !== row.month) {
        sections.push({ month: row.month, rows: [row] });
      } else {
        last.rows.push(row);
      }
    }
    return sections;
  }, [filteredRows]);

  const exportUrl = useMemo(() => {
    const params = new URLSearchParams({ cycle: String(cycle) });
    if (q.trim()) params.set("q", q.trim());
    return `/api/loans/excel?${params.toString()}`;
  }, [cycle, q]);

  return (
    <div className="rounded-xl border border-slate-300 bg-white shadow-sm print:border-0 print:shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 print:hidden">
        <div>
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">
            Exact 29-column BSC master layout (A: MONTHS → AC: REMARKS) • {filteredRows.length} record(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!employeeId && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Emp No or Name..."
                className="h-8 rounded-md border border-slate-300 bg-white pl-8 pr-2.5 text-xs focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          <select
            value={cycle}
            onChange={(e) => setCycle(Number(e.target.value))}
            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium"
          >
            {[2024, 2025, 2026, 2027, 2028].map((y) => (
              <option key={y} value={y}>
                Feb-{String(y).slice(-2)} to Oct-{String(y + 1).slice(-2)}
              </option>
            ))}
          </select>

          <select
            value={remarkFilter}
            onChange={(e) => setRemarkFilter(e.target.value as "ALL" | "CLEAR LOAN" | "NOT CLEAR")}
            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium"
          >
            <option value="ALL">All Statuses</option>
            <option value="NOT CLEAR">NOT CLEAR</option>
            <option value="CLEAR LOAN">CLEAR LOAN</option>
          </select>

          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <a
            href={exportUrl}
            className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export Master Excel
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
        </div>
      </div>

      {error && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</div>
      )}

      <div className={`theme-light overflow-x-auto bg-white ${compact ? "max-h-[420px]" : "max-h-[680px]"}`}>
        <table className="w-full border-collapse text-[11px] leading-tight text-black">
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="sticky left-0 z-30 min-w-[76px] border border-slate-400 bg-[#F2F2F2] px-2 py-2 text-center font-bold">
                MONTHS
              </th>
              <th className="sticky left-[76px] z-30 min-w-[74px] border border-slate-400 bg-[#F2F2F2] px-2 py-2 text-center font-bold">
                EMP NO
              </th>
              <th className="sticky left-[150px] z-30 min-w-[165px] border border-slate-400 bg-[#F2F2F2] px-2 py-2 text-left font-bold">
                NAME
              </th>
              <th className="min-w-[92px] border border-slate-400 bg-[#F2F2F2] px-2 py-2 text-center font-bold">
                LOAN AMT
              </th>
              <th className="min-w-[82px] border border-slate-400 bg-[#F2F2F2] px-2 py-2 text-center font-bold">
                EMI AMT
              </th>
              {MASTER_MONTH_HEADERS.map((label, idx) => (
                <th
                  key={`${label}-${idx}`}
                  className={`min-w-[72px] border border-slate-400 px-1.5 py-2 text-center font-bold ${
                    idx < 9 ? "bg-[#FFFF00] text-black" : "bg-[#A6A6A6] text-black"
                  }`}
                >
                  {label}
                </th>
              ))}
              <th className="min-w-[92px] border border-slate-400 bg-[#00B0F0] px-2 py-2 text-center font-bold text-black">
                DEDUCTION
              </th>
              <th className="min-w-[92px] border border-slate-400 bg-[#FF0000] px-2 py-2 text-center font-bold text-white">
                BALANCE
              </th>
              <th className="min-w-[110px] border border-slate-400 bg-[#F2F2F2] px-2 py-2 text-center font-bold">
                REMARKS
              </th>
            </tr>
          </thead>

          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={29} className="border border-slate-300 py-10 text-center text-xs text-slate-500">
                  Loading 29-column master loan register...
                </td>
              </tr>
            ) : groupedSections.length === 0 ? (
              <tr>
                <td colSpan={29} className="border border-slate-300 py-10 text-center text-xs text-slate-500">
                  No loan records found for this cycle / filter.
                </td>
              </tr>
            ) : (
              groupedSections.map((section) => (
                <SectionBlock key={section.month} section={section} />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SectionBlock({ section }: { section: { month: string; rows: MasterRegisterRow[] } }) {
  return (
    <>
      <tr className="font-bold">
        <td className="sticky left-0 z-10 border border-slate-400 bg-[#FF0000] px-2 py-1 text-left text-black">
          {fmtSectionMonth(section.month)}
        </td>
        <td colSpan={25} className="border border-slate-400 bg-[#FFFF00] px-2 py-1" />
        <td className="border border-slate-400 bg-white px-2 py-1 text-right">0</td>
        <td className="border border-slate-400 bg-white px-2 py-1 text-right">0</td>
        <td className="border border-slate-400 bg-white px-2 py-1 text-left">CLEAR LOAN</td>
      </tr>
      {section.rows.map((row, idx) => {
        const deduction =
          row.deductions.reduce<number>((sum, v) => sum + (typeof v === "number" ? v : 0), 0) +
          (row.priorRecovered ?? 0);
        const balance = deduction - row.loanAmt;
        const remarkText =
          row.remarks && row.remarks.trim()
            ? row.remarks.trim()
            : deduction >= row.loanAmt && row.loanAmt > 0
              ? "CLEAR LOAN"
              : "NOT CLEAR";

        return (
          <tr key={`${section.month}-${row.empNo}-${idx}`} className="bg-white hover:bg-slate-50">
            <td className="sticky left-0 z-10 border border-slate-300 bg-white px-2 py-1" />
            <td className="sticky left-[76px] z-10 border border-slate-300 bg-white px-2 py-1 text-center font-medium">
              {row.empNo}
            </td>
            <td className="sticky left-[150px] z-10 border border-slate-300 bg-white px-2 py-1 text-left font-medium">
              {row.name}
            </td>
            <td className="border border-slate-300 bg-[#FFC000] px-2 py-1 text-right font-bold text-black">
              {fmtInr(row.loanAmt)}
            </td>
            <td className="border border-slate-300 bg-white px-2 py-1 text-right font-medium">
              {fmtInr(row.emiAmt)}
            </td>
            {MASTER_MONTH_HEADERS.map((_, mIdx) => {
              const cell = row.deductions[mIdx] ?? null;
              if (cell === "CLEAR") {
                return (
                  <td
                    key={mIdx}
                    className="border border-slate-300 bg-[#FFC000] px-1.5 py-1 text-center font-bold text-black"
                  >
                    CLEAR
                  </td>
                );
              }
              if (typeof cell === "number") {
                return (
                  <td
                    key={mIdx}
                    className="border border-slate-300 bg-white px-1.5 py-1 text-right font-semibold text-[#008000]"
                  >
                    {fmtInr(cell)}
                  </td>
                );
              }
              return <td key={mIdx} className="border border-slate-300 bg-white px-1.5 py-1" />;
            })}
            <td className="border border-slate-300 bg-white px-2 py-1 text-right font-bold text-[#0070C0]">
              {fmtInr(deduction)}
            </td>
            <td
              className={`border border-slate-300 bg-white px-2 py-1 text-right font-bold ${
                balance < 0 ? "text-[#FF0000]" : "text-black"
              }`}
            >
              {fmtInr(balance)}
            </td>
            <td className="border border-slate-300 bg-white px-2 py-1 text-left font-bold text-black">
              {remarkText}
            </td>
          </tr>
        );
      })}
    </>
  );
}
