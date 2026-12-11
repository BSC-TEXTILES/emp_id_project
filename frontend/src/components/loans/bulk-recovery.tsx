"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Loader2, RefreshCw, Save, Wallet } from "lucide-react";

type RecoveryStatus = "PAID" | "PARTIAL" | "PENDING" | "OVERDUE" | "NOT_DUE";

type RecoveryRow = {
  loanId: number;
  loanReference: string;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  photoPath: string | null;
  department: string | null;
  designation: string | null;
  location: string | null;
  monthlyEmi: number;
  previousOutstanding: number;
  amountDue: number;
  amountRecovered: number;
  remainingOutstanding: number;
  remainingInstallments: number;
  paymentMode: string | null;
  paymentReference: string | null;
  recoveryDate: string | null;
  status: RecoveryStatus;
  remarks: string | null;
};

type Register = {
  month: string;
  label: string;
  rows: RecoveryRow[];
  summary: {
    employees: number;
    loans: number;
    totalDue: number;
    totalRecovered: number;
    totalOutstanding: number;
    paid: number;
    partial: number;
    pending: number;
    overdue: number;
  };
};

type Draft = { amount: string; date: string; mode: string; reference: string; remarks: string };

const MODES = [
  { value: "CASH", label: "Cash" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
  { value: "SALARY_DEDUCTION", label: "Salary Deduction" },
  { value: "UPI", label: "UPI" },
  { value: "CHEQUE", label: "Cheque" },
  { value: "OTHER", label: "Other" },
];

const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(paise / 100);

const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );

const currentMonth = () => todayIST().slice(0, 7);

function monthOptions(count = 30) {
  const [year, month] = currentMonth().split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const d = new Date(Date.UTC(year, month - 1 - index, 1));
    const value = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const label = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
    return { value, label };
  });
}

const STATUS_STYLE: Record<RecoveryStatus, string> = {
  PAID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PARTIAL: "bg-amber-50 text-amber-700 border-amber-200",
  PENDING: "bg-slate-50 text-slate-600 border-slate-200",
  OVERDUE: "bg-red-50 text-red-700 border-red-200",
  NOT_DUE: "bg-slate-50 text-slate-400 border-slate-200",
};

function emptyDraft(date: string): Draft {
  return { amount: "", date, mode: "SALARY_DEDUCTION", reference: "", remarks: "" };
}

export function BulkRecovery({ onSaved }: { onSaved: () => void }) {
  const months = useMemo(() => monthOptions(), []);
  const [month, setMonth] = useState(currentMonth());
  const [data, setData] = useState<Register | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [onlyPending, setOnlyPending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/loans/recovery?month=${month}`);
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Could not load the recovery register");
      setData(d);
      setDrafts(Object.fromEntries((d.rows as RecoveryRow[]).map((row) => [row.loanId, emptyDraft(todayIST())])));
      setSelected(new Set());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = data?.rows ?? [];
  const visible = onlyPending ? rows.filter((row) => row.status !== "PAID" && row.status !== "NOT_DUE") : rows;

  function update(loanId: number, patch: Partial<Draft>) {
    setDrafts((old) => ({ ...old, [loanId]: { ...old[loanId], ...patch } }));
  }

  function toggle(loanId: number) {
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(loanId)) next.delete(loanId);
      else next.add(loanId);
      return next;
    });
  }

  function fillEmi(row: RecoveryRow) {
    const amount = Math.min(row.amountDue > 0 ? row.amountDue : row.monthlyEmi, row.remainingOutstanding);
    update(row.loanId, { amount: (amount / 100).toFixed(2) });
    setSelected((old) => new Set(old).add(row.loanId));
  }

  function fillAll() {
    const nextDrafts = { ...drafts };
    const nextSelected = new Set(selected);
    for (const row of visible) {
      if (row.status === "PAID" || row.status === "NOT_DUE") continue;
      const amount = Math.min(row.amountDue > 0 ? row.amountDue : row.monthlyEmi, row.remainingOutstanding);
      nextDrafts[row.loanId] = {
        ...(nextDrafts[row.loanId] ?? emptyDraft(todayIST())),
        amount: (amount / 100).toFixed(2),
        reference:
          nextDrafts[row.loanId]?.reference || `REC-${month.replace("-", "")}-${row.employeeCode}-${row.loanId}`,
      };
      nextSelected.add(row.loanId);
    }
    setDrafts(nextDrafts);
    setSelected(nextSelected);
  }

  async function save(loanIds: number[]) {
    const payload = loanIds
      .map((loanId) => {
        const draft = drafts[loanId];
        if (!draft || !draft.amount.trim()) return null;
        return {
          loanId,
          amount: draft.amount.trim(),
          date: draft.date,
          reference: draft.reference.trim(),
          paymentMode: draft.mode,
          remarks: draft.remarks.trim() || undefined,
        };
      })
      .filter(Boolean) as {
      loanId: number;
      amount: string;
      date: string;
      reference: string;
      paymentMode: string;
      remarks?: string;
    }[];

    if (payload.length === 0) {
      toast.error("Enter at least one recovery amount");
      return;
    }

    if (payload.some((item) => !item.reference)) {
      toast.error("A transaction reference is required so the same recovery cannot be recorded twice");
      return;
    }

    setBusy(true);
    try {
      const r = await fetch("/api/loans/bulk", {
        method: "POST",
        headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({ rows: payload }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Could not save the recoveries");
      const failed = (d.results as { success: boolean; error?: string }[]).filter((x) => !x.success);
      if (failed.length > 0) {
        toast.error(`${failed.length} recovery row(s) failed: ${failed[0].error ?? "validation error"}`);
      } else {
        toast.success(`Saved ${d.successful} recovery record(s) for ${data?.label ?? month}`);
      }
      await load();
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const summary = data?.summary;

  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-brand-900">
            <Wallet className="h-5 w-5 text-brand-700" /> Bulk Monthly Recovery
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Record the month&apos;s loan recoveries against each employee&apos;s live outstanding balance. A transaction reference can
            only be saved once, so re-submitting the same sheet never duplicates a payment.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            Month
            <select
              className="rounded border border-slate-300 px-2 py-1.5 text-sm"
              value={month}
              disabled={busy}
              onChange={(e) => setMonth(e.target.value)}
            >
              {months.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || busy}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <a
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            href={`/api/loans/recovery?month=${month}&format=xlsx`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
          </a>
          <a
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            href={`/api/loans/recovery?month=${month}&format=pdf`}
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </a>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {summary && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Employees", value: String(summary.employees), tone: "text-slate-900" },
            { label: "Amount Due", value: money(summary.totalDue), tone: "text-brand-800" },
            { label: "Recovered", value: money(summary.totalRecovered), tone: "text-emerald-700" },
            { label: "Outstanding", value: money(summary.totalOutstanding), tone: "text-rose-700" },
            { label: "Paid / Partial", value: `${summary.paid} / ${summary.partial}`, tone: "text-slate-900" },
            { label: "Pending / Overdue", value: `${summary.pending} / ${summary.overdue}`, tone: "text-amber-700" },
          ].map((stat) => (
            <div key={stat.label} className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{stat.label}</p>
              <p className={`mt-0.5 text-sm font-bold ${stat.tone}`}>{stat.value}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-y border-slate-200 py-2 text-xs">
        <button
          type="button"
          onClick={fillAll}
          disabled={busy || visible.length === 0}
          className="rounded border border-brand-300 bg-brand-50 px-2.5 py-1.5 font-medium text-brand-800 hover:bg-brand-100 disabled:opacity-50"
        >
          Fill EMI for visible rows
        </button>
        <button
          type="button"
          onClick={() => void save([...selected])}
          disabled={busy || selected.size === 0}
          className="inline-flex items-center gap-1.5 rounded bg-brand-700 px-2.5 py-1.5 font-medium text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save selected ({selected.size})
        </button>
        <label className="ml-auto flex items-center gap-1.5 text-slate-600">
          <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} /> Show only unpaid
        </label>
        <span className="text-slate-500">{visible.length} loan(s)</span>
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse rounded bg-slate-100" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <p className="rounded border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
          No active loans match this recovery month. Disburse a loan or choose another month.
        </p>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  {["", "Employee", "Loan No", "EMI", "Previous Out.", "Due", "Recovered", "Recovery", "Mode", "Reference", "Status"].map(
                    (h) => (
                      <th key={h} className="whitespace-nowrap px-2 py-2 font-semibold">
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const draft = drafts[row.loanId] ?? emptyDraft(todayIST());
                  const settled = row.status === "PAID" || row.status === "NOT_DUE";
                  return (
                    <tr key={row.loanId} className="border-t border-slate-100 align-top hover:bg-slate-50/60">
                      <td className="px-2 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.employeeCode}`}
                          checked={selected.has(row.loanId)}
                          onChange={() => toggle(row.loanId)}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-2">
                          <EmployeeAvatar row={row} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900">{row.employeeName}</p>
                            <p className="truncate text-[11px] text-slate-500">
                              {row.employeeCode} · {row.location ?? "—"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 font-mono text-[11px] text-slate-600">
                        {row.loanReference}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2">{money(row.monthlyEmi)}</td>
                      <td className="whitespace-nowrap px-2 py-2">{money(row.previousOutstanding)}</td>
                      <td className="whitespace-nowrap px-2 py-2 font-medium">{money(row.amountDue)}</td>
                      <td className="whitespace-nowrap px-2 py-2 text-emerald-700">{money(row.amountRecovered)}</td>
                      <td className="px-2 py-2">
                        <div className="flex flex-col gap-1">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            max={row.remainingOutstanding / 100}
                            value={draft.amount}
                            disabled={busy || settled}
                            placeholder="Amount"
                            aria-label={`Recovery amount ${row.employeeCode}`}
                            onChange={(e) => {
                              update(row.loanId, { amount: e.target.value });
                              setSelected((old) => new Set(old).add(row.loanId));
                            }}
                            className="w-24 rounded border border-slate-300 px-2 py-1"
                          />
                          <input
                            type="date"
                            value={draft.date}
                            disabled={busy || settled}
                            aria-label={`Recovery date ${row.employeeCode}`}
                            onChange={(e) => update(row.loanId, { date: e.target.value })}
                            className="w-32 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          {!settled && (
                            <button
                              type="button"
                              className="text-left text-[11px] text-brand-700 hover:underline"
                              onClick={() => fillEmi(row)}
                            >
                              Fill EMI
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={draft.mode}
                          disabled={busy || settled}
                          aria-label={`Payment mode ${row.employeeCode}`}
                          onChange={(e) => update(row.loanId, { mode: e.target.value })}
                          className="w-32 rounded border border-slate-300 px-1.5 py-1 text-xs"
                        >
                          {MODES.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          value={draft.reference}
                          disabled={busy || settled}
                          maxLength={100}
                          placeholder="Txn reference"
                          aria-label={`Transaction reference ${row.employeeCode}`}
                          onChange={(e) => update(row.loanId, { reference: e.target.value })}
                          className="w-36 rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLE[row.status]}`}
                        >
                          {row.status.replace("_", " ")}
                        </span>
                        <p className="mt-1 text-[11px] text-slate-500">Bal {money(row.remainingOutstanding)}</p>
                        <p className="text-[11px] text-slate-500">{row.remainingInstallments} left</p>
                        {!settled && (
                          <button
                            type="button"
                            onClick={() => void save([row.loanId])}
                            disabled={busy || !draft.amount.trim()}
                            className="mt-1 inline-flex items-center gap-1 rounded bg-brand-700 px-2 py-1 text-[11px] font-medium text-white disabled:opacity-40"
                          >
                            <Save className="h-3 w-3" /> Save
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden">
            {visible.map((row) => {
              const draft = drafts[row.loanId] ?? emptyDraft(todayIST());
              const settled = row.status === "PAID" || row.status === "NOT_DUE";
              return (
                <article key={row.loanId} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center gap-2">
                    <EmployeeAvatar row={row} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">{row.employeeName}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {row.employeeCode} · {row.loanReference}
                      </p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLE[row.status]}`}
                    >
                      {row.status.replace("_", " ")}
                    </span>
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    <div className="flex justify-between">
                      <dt>EMI</dt>
                      <dd className="font-medium">{money(row.monthlyEmi)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Due</dt>
                      <dd className="font-medium">{money(row.amountDue)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Recovered</dt>
                      <dd>{money(row.amountRecovered)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Balance</dt>
                      <dd>{money(row.remainingOutstanding)}</dd>
                    </div>
                  </dl>
                  {!settled && (
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        max={row.remainingOutstanding / 100}
                        value={draft.amount}
                        disabled={busy}
                        placeholder="Amount"
                        aria-label={`Recovery amount ${row.employeeCode}`}
                        onChange={(e) => update(row.loanId, { amount: e.target.value })}
                        className="rounded border border-slate-300 px-2 py-2 text-sm"
                      />
                      <input
                        type="date"
                        value={draft.date}
                        disabled={busy}
                        aria-label={`Recovery date ${row.employeeCode}`}
                        onChange={(e) => update(row.loanId, { date: e.target.value })}
                        className="rounded border border-slate-300 px-2 py-2 text-sm"
                      />
                      <select
                        value={draft.mode}
                        disabled={busy}
                        aria-label={`Payment mode ${row.employeeCode}`}
                        onChange={(e) => update(row.loanId, { mode: e.target.value })}
                        className="rounded border border-slate-300 px-2 py-2 text-sm"
                      >
                        {MODES.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <input
                        value={draft.reference}
                        disabled={busy}
                        maxLength={100}
                        placeholder="Txn reference"
                        aria-label={`Transaction reference ${row.employeeCode}`}
                        onChange={(e) => update(row.loanId, { reference: e.target.value })}
                        className="rounded border border-slate-300 px-2 py-2 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => fillEmi(row)}
                        className="rounded border border-brand-300 bg-brand-50 px-2 py-2 text-xs font-medium text-brand-800"
                      >
                        Fill EMI
                      </button>
                      <button
                        type="button"
                        onClick={() => void save([row.loanId])}
                        disabled={busy || !draft.amount.trim()}
                        className="rounded bg-brand-700 px-2 py-2 text-xs font-semibold text-white disabled:opacity-40"
                      >
                        Save repayment
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function EmployeeAvatar({ row }: { row: RecoveryRow }) {
  const [failed, setFailed] = useState(false);
  if (!failed) {
    return (
      <img
        src={`/api/employees/${row.employeeId}/photo`}
        alt=""
        onError={() => setFailed(true)}
        className="h-8 w-8 shrink-0 rounded-full border border-slate-200 object-cover"
      />
    );
  }
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[11px] font-bold text-brand-800">
      {row.employeeName
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join("")}
    </span>
  );
}
