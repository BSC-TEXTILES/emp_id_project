"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LoanExcel } from "./loan-excel";
import { BulkRecovery } from "./bulk-recovery";
import { LoanAnalyticsPanel } from "./loan-analytics-panel";
import { EmployeePicker, type PickedEmployee } from "@/components/employees/employee-picker";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Employee = { id: number; fullName: string; employeeCode: string; mobile: string };
type AuditEvent = { id: number; action: string; details: string; createdAt: string; actorId: number };
type Loan = {
  id: number;
  reference: string;
  status: string;
  principal: string;
  category: string;
  purpose: string;
  tenure: number;
  applicationDate: string;
  disbursementDate: string | null;
  firstRepaymentDate: string;
  remarks: string | null;
  employee: Employee;
  events?: AuditEvent[];
  summary: {
    outstanding: number;
    totalRepaid: number;
    pendingInstallments: number;
    overdueInstallments: number;
    nextRepaymentDate: string | null;
    installments: { number: number; dueDate: string; due: number; paid: number; remaining: number; status: string }[];
  };
  repayments: { id: number; amount: string; paymentDate: string; reference: string; reversedAt: string | null; remarks?: string }[];
};

const money = (value: number | string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(value) / 100);
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );

export function LoanManager({ permissions }: { permissions: string[] }) {
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<Loan[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<Loan | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Edit modals state
  const [editAppOpen, setEditAppOpen] = useState(false);
  const [editDisburseOpen, setEditDisburseOpen] = useState(false);
  const [editScheduleOpen, setEditScheduleOpen] = useState(false);
  const [adjustPaymentOpen, setAdjustPaymentOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<{ id: number; amount: string; paymentDate: string; reference: string } | null>(null);
  const [selectedInstallment, setSelectedInstallment] = useState<{ number: number; dueDate: string; due: number; paid: number; remaining: number; status: string } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [employee, setEmployee] = useState<PickedEmployee | null>(null);
  const [newLoanAmount, setNewLoanAmount] = useState<string>("");
  const [newLoanTenure, setNewLoanTenure] = useState<string>("8");
  const [repayRef, setRepayRef] = useState<string>("");

  const allowed = (key: string) => permissions.includes(key);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/loans?${new URLSearchParams({ q, status, page: String(page) })}`);
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      setRows(data.loans);
      setTotal(data.total);
      setSelected((old) => (old ? data.loans.find((l: Loan) => l.id === old.id) ?? null : null));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [q, status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await fetch("/api/loans", {
        method: "POST",
        headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      toast.success("Loan operation recorded successfully");
      setRevision((r) => r + 1);
      await load();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }



  return (
    <div className="space-y-6">
      <header>
        <h1 className="page-title">Loan Management</h1>
        <p className="text-sm text-slate-500">
          Enterprise loan portfolio, approval workflows, schedule management, and audited repayments
        </p>
      </header>

      <LoanAnalyticsPanel query={new URLSearchParams({ q, status }).toString()} revision={revision} />

      {error && (
        <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}

      <div className="card flex flex-wrap gap-3 p-4">
        <input
          aria-label="Search loans"
          placeholder="Employee ID, name or mobile"
          className="rounded border p-2"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Loan status"
          className="rounded border p-2"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {["PENDING", "APPROVED", "ACTIVE", "CLOSED", "REJECTED"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button className="rounded border px-3 hover:bg-slate-50" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {(allowed("loans.export") || allowed("loans.repay")) && (
        <LoanExcel
          permissions={permissions}
          query={new URLSearchParams({ q, status }).toString()}
          onSaved={() => {
            setRevision((r) => r + 1);
            void load();
          }}
        />
      )}

      {allowed("loans.repay") && (
        <BulkRecovery
          onSaved={() => {
            setRevision((r) => r + 1);
            void load();
          }}
        />
      )}

      {allowed("loans.create") && (
        <details className="card p-5 border border-brand-200 shadow-xs">
          <summary className="cursor-pointer font-bold text-brand-900 text-base">
            + Add New Loan Application
          </summary>
          <div className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Select Employee <span className="text-rose-500">*</span>
              </label>
              <EmployeePicker
                selectedId={employee?.id ?? null}
                selectedDisplay={employee ? `${employee.fullName} (${employee.employeeCode})` : null}
                onSelect={setEmployee}
                label=""
                placeholder="Search employee by name, ID (e.g. BSC-DVG-0001), or mobile..."
              />
            </div>

            <form
              className="grid gap-3 sm:grid-cols-2 pt-2 border-t"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!employee) {
                  toast.error("Please select an employee first");
                  return;
                }
                const form = e.currentTarget;
                const f = new FormData(form);
                const body = {
                  ...Object.fromEntries(f),
                  action: "CREATE",
                  employeeId: employee.id,
                  tenure: Number(f.get("tenure")),
                };
                if (await send(body)) {
                  form.reset();
                  setEmployee(null);
                  setNewLoanAmount("");
                  setNewLoanTenure("8");
                }
              }}
            >
              <label className="text-xs font-semibold text-slate-700">
                Loan Category <span className="text-rose-500">*</span>
                <select name="category" className="block w-full rounded border p-2 mt-1 font-medium">
                  {[
                    "PERSONAL",
                    "EMERGENCY",
                    "MEDICAL",
                    "SALARY_ADVANCE",
                    "FESTIVAL_ADVANCE",
                    "EDUCATION",
                    "HOME",
                    "VEHICLE",
                    "OTHER",
                  ].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-semibold text-slate-700">
                Purpose of Loan <span className="text-rose-500">*</span>
                <input
                  required
                  minLength={3}
                  maxLength={2000}
                  name="purpose"
                  placeholder="e.g. Medical emergency or household repair"
                  className="block w-full rounded border p-2 mt-1"
                />
              </label>

              <label className="text-xs font-semibold text-slate-700">
                Loan Amount (₹) <span className="text-rose-500">*</span>
                <input
                  required
                  name="amount"
                  type="number"
                  min="1"
                  step="0.01"
                  value={newLoanAmount}
                  onChange={(e) => setNewLoanAmount(e.target.value)}
                  placeholder="e.g. 50000"
                  className="block w-full rounded border p-2 mt-1 font-semibold"
                />
              </label>

              <label className="text-xs font-semibold text-slate-700">
                Tenure in Months <span className="text-rose-500">*</span>
                <input
                  required
                  name="tenure"
                  type="number"
                  min="1"
                  max="600"
                  value={newLoanTenure}
                  onChange={(e) => setNewLoanTenure(e.target.value)}
                  className="block w-full rounded border p-2 mt-1 font-semibold"
                />
              </label>

              {/* Automatic Installment Calculation Preview */}
              <div className="rounded-lg bg-blue-50/70 border border-blue-200 p-3 text-xs text-blue-900 flex flex-wrap justify-between items-center sm:col-span-2">
                <span className="font-semibold">Automatic Equal Installment Calculation:</span>
                <span className="font-bold text-sm text-blue-800">
                  {Number(newLoanAmount) > 0 && Number(newLoanTenure) > 0
                    ? `~ ${money(Math.round((Number(newLoanAmount) * 100) / Number(newLoanTenure)))} / month (${newLoanTenure} months, final month absorbs rounding)`
                    : "Enter loan amount and tenure to view calculated installment"}
                </span>
              </div>

              <label className="text-xs font-semibold text-slate-700">
                Application Date <span className="text-rose-500">*</span>
                <input
                  required
                  name="applicationDate"
                  type="date"
                  defaultValue={today()}
                  className="block w-full rounded border p-2 mt-1"
                />
              </label>

              <label className="text-xs font-semibold text-slate-700">
                First Repayment Date <span className="text-rose-500">*</span>
                <input
                  required
                  name="firstDate"
                  type="date"
                  defaultValue={today()}
                  className="block w-full rounded border p-2 mt-1"
                />
              </label>

              <label className="sm:col-span-2 text-xs font-semibold text-slate-700">
                Remarks / Notes
                <textarea
                  name="remarks"
                  maxLength={2000}
                  placeholder="Additional context or sanction conditions..."
                  className="block w-full rounded border p-2 mt-1"
                  rows={2}
                />
              </label>

              <div className="sm:col-span-2 flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-brand-700 px-6 py-2.5 text-white font-semibold hover:bg-brand-800 shadow-sm transition disabled:opacity-50"
                >
                  Submit Application (Pending Approval)
                </button>
              </div>
            </form>
          </div>
        </details>
      )}

      {/* Loans Table - Exact 9 Specified Columns */}
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="bg-slate-50 border-b">
              {[
                "Employee Name",
                "Employee ID",
                "Category",
                "Principal ₹",
                "Repaid ₹",
                "Outstanding ₹",
                "Next Due",
                "Status",
                "Actions",
              ].map((h) => (
                <th className="p-3 font-semibold text-slate-700 whitespace-nowrap" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className="border-t hover:bg-slate-50/50">
                <td className="p-3 font-semibold text-slate-900 whitespace-nowrap">
                  {l.employee.fullName}
                </td>
                <td className="p-3 font-mono font-bold text-brand-900 whitespace-nowrap">
                  {l.employee.employeeCode}
                </td>
                <td className="p-3 text-xs font-medium text-slate-600 whitespace-nowrap">
                  {l.category}
                </td>
                <td className="p-3 font-semibold text-slate-900 whitespace-nowrap">
                  {money(l.principal)}
                </td>
                <td className="p-3 text-emerald-700 font-medium whitespace-nowrap">
                  {money(l.summary.totalRepaid)}
                </td>
                <td className="p-3 font-bold text-rose-700 whitespace-nowrap">
                  {money(l.summary.outstanding)}
                </td>
                <td className="p-3 text-xs text-slate-600 whitespace-nowrap">
                  {l.summary.nextRepaymentDate ? l.summary.nextRepaymentDate.slice(0, 10) : "—"}
                </td>
                <td className="p-3 whitespace-nowrap">
                  <span
                    className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      l.status === "ACTIVE"
                        ? "bg-emerald-100 text-emerald-800"
                        : l.status === "APPROVED"
                        ? "bg-blue-100 text-blue-800"
                        : l.status === "CLOSED"
                        ? "bg-slate-100 text-slate-700"
                        : l.status === "PENDING"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {l.status}
                  </span>
                </td>
                <td className="p-3 whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <button
                      className="rounded border border-brand-200 bg-brand-50/60 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100 transition"
                      onClick={() => {
                        setSelected(l);
                        setRepayRef(`PAY-${today().replace(/-/g, "")}-${String(Math.floor(Math.random() * 9000 + 1000))}`);
                      }}
                    >
                      Manage
                    </button>
                    <Link
                      href={`/dashboard/loan-documents?employeeId=${l.employee.id}&loanId=${l.id}`}
                      className="rounded border border-indigo-200 bg-indigo-50/60 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 transition"
                    >
                      Attach Doc
                    </Link>
                    {l.status === "PENDING" && allowed("loans.approve") && (
                      <>
                        <button
                          type="button"
                          className="rounded bg-emerald-600 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                          onClick={() => {
                            if (window.confirm(`Approve loan for ${l.employee.fullName}?`)) {
                              void send({
                                action: "APPROVE",
                                loanId: l.id,
                                date: today(),
                                remarks: "Approved via quick action",
                              });
                            }
                          }}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="rounded bg-rose-600 px-2 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                          onClick={() => {
                            const rem = window.prompt(`Enter rejection remarks for ${l.employee.fullName}:`);
                            if (rem?.trim()) {
                              void send({
                                action: "REJECT",
                                loanId: l.id,
                                date: today(),
                                remarks: rem.trim(),
                              });
                            }
                          }}
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading ? (
          <p className="p-4 text-slate-500">Loading loans…</p>
        ) : rows.length === 0 ? (
          <p className="p-4 text-slate-500">No matching loans found.</p>
        ) : null}
      </div>

      <div className="flex items-center justify-between">
        <button disabled={page === 1 || loading} className="rounded border px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50" onClick={() => setPage((p) => p - 1)}>
          Previous
        </button>
        <span className="text-xs text-slate-600 font-medium">
          Page {page} · {total} total loans
        </span>
        <button disabled={page * 25 >= total || loading} className="rounded border px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50" onClick={() => setPage((p) => p + 1)}>
          Next
        </button>
      </div>

      {/* Selected Loan Detailed Management & Editing */}
      {selected && (
        <section className="card space-y-5 p-6 border-2 border-brand-100">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                {selected.employee.fullName} — <span className="font-mono text-brand-700">{selected.reference}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Category: <b>{selected.category}</b> · Purpose: {selected.purpose} · Application Date: {selected.applicationDate.slice(0, 10)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* Full Edit Application Button */}
              {allowed("loans.edit") && ["PENDING", "APPROVED"].includes(selected.status) && (
                <Button size="sm" variant="outline" onClick={() => setEditAppOpen(true)}>
                  Edit Application
                </Button>
              )}
              {/* Full Edit Disbursement Button */}
              {allowed("loans.approve") && ["APPROVED", "ACTIVE"].includes(selected.status) && (
                <Button size="sm" variant="outline" onClick={() => setEditDisburseOpen(true)}>
                  Edit Disbursement
                </Button>
              )}
              {/* Audit History Button */}
              <Button size="sm" variant="outline" onClick={() => setHistoryOpen(true)}>
                Audit History
              </Button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4 bg-slate-50 p-4 rounded-xl text-center">
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Principal</div>
              <div className="text-lg font-bold text-slate-900">{money(selected.principal)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Total Repaid</div>
              <div className="text-lg font-bold text-emerald-700">{money(selected.summary.totalRepaid)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Outstanding</div>
              <div className="text-lg font-bold text-rose-700">{money(selected.summary.outstanding)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Next Installment Due</div>
              <div className="text-lg font-bold text-slate-800">{selected.summary.nextRepaymentDate ?? "None"}</div>
            </div>
          </div>

          {/* Workflow Transitions (Approve / Reject / Disburse) */}
          {allowed("loans.approve") && ["PENDING", "APPROVED"].includes(selected.status) && (
            <form
              className="flex flex-wrap items-center gap-3 bg-blue-50/50 p-4 rounded-lg border border-blue-100"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void send({ ...Object.fromEntries(f), loanId: selected.id });
              }}
            >
              <span className="text-xs font-bold uppercase text-slate-600">Workflow Action:</span>
              <select name="action" className="rounded border bg-white p-2 text-sm font-semibold">
                {(selected.status === "PENDING" ? ["APPROVE", "REJECT"] : ["DISBURSE"]).map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
              <input name="date" aria-label="Action date" required type="date" defaultValue={today()} className="rounded border p-2 text-sm" />
              <input name="remarks" required placeholder="Mandatory approval / disbursement remarks" className="rounded border p-2 text-sm flex-1" />
              <button disabled={busy} className="rounded bg-brand-800 px-4 py-2 text-white font-medium hover:bg-brand-900 text-sm">
                Confirm Action
              </button>
            </form>
          )}

          {/* Repayment Recording */}
          {allowed("loans.repay") && selected.status === "ACTIVE" && (
            <div className="bg-emerald-50/70 p-4 rounded-xl border border-emerald-200 space-y-3">
              <div className="flex flex-wrap justify-between items-center text-xs">
                <span className="font-bold uppercase text-emerald-900 tracking-wide">
                  Record Repayment for {selected.employee.fullName} ({selected.employee.employeeCode})
                </span>
                <span className="font-medium text-emerald-800">
                  Current Outstanding: <b>{money(selected.summary.outstanding)}</b>
                </span>
              </div>
              <form
                className="flex flex-wrap items-center gap-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const f = new FormData(form);
                  const amt = Number(f.get("amount"));
                  if (amt > selected.summary.outstanding / 100) {
                    toast.error(`Repayment cannot exceed outstanding balance of ${money(selected.summary.outstanding)}`);
                    return;
                  }
                  if (await send({ ...Object.fromEntries(f), loanId: selected.id, action: "REPAY" })) {
                    form.reset();
                    setRepayRef(`PAY-${today().replace(/-/g, "")}-${String(Math.floor(Math.random() * 9000 + 1000))}`);
                  }
                }}
              >
                <div>
                  <label className="block text-[11px] font-semibold text-emerald-900 mb-0.5">Amount (₹)</label>
                  <input
                    required
                    name="amount"
                    type="number"
                    min="1"
                    max={selected.summary.outstanding / 100}
                    step="0.01"
                    placeholder="Amount ₹"
                    className="rounded border border-emerald-300 p-2 text-sm w-36 font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-emerald-900 mb-0.5">Payment Date</label>
                  <input required name="date" type="date" defaultValue={today()} className="rounded border border-emerald-300 p-2 text-sm" />
                </div>
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-[11px] font-semibold text-emerald-900 mb-0.5">Payment Reference</label>
                  <input
                    required
                    name="reference"
                    maxLength={100}
                    value={repayRef}
                    onChange={(e) => setRepayRef(e.target.value)}
                    placeholder="e.g. PAY-20261201-1001"
                    className="rounded border border-emerald-300 p-2 text-sm w-full font-mono text-xs"
                  />
                </div>
                <div className="pt-4">
                  <button
                    disabled={busy}
                    className="rounded-lg bg-emerald-700 px-5 py-2 text-white font-semibold hover:bg-emerald-800 text-sm shadow-xs transition"
                  >
                    Save Repayment
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Repayment Schedule with Installment Edit option */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-bold text-slate-800 text-sm">Repayment Schedule ({selected.summary.installments.length} installments)</h3>
            </div>
            <div className="overflow-x-auto border rounded-lg">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b">
                    {["#", "Due Date", "Due (₹)", "Paid (₹)", "Remaining (₹)", "Status", "Action"].map((h) => (
                      <th className="p-2.5 font-semibold text-slate-700" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selected.summary.installments.map((i) => (
                    <tr key={i.number} className="border-t hover:bg-slate-50/50">
                      <td className="p-2.5 font-mono">{i.number}</td>
                      <td className="p-2.5 font-medium">{i.dueDate}</td>
                      <td className="p-2.5">{money(i.due)}</td>
                      <td className="p-2.5 text-emerald-700">{money(i.paid)}</td>
                      <td className="p-2.5 font-bold">{money(i.remaining)}</td>
                      <td className="p-2.5">
                        <span className={`px-1.5 py-0.5 rounded font-bold ${i.status === "PAID" ? "bg-emerald-100 text-emerald-800" : i.status === "PARTIAL" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>
                          {i.status}
                        </span>
                      </td>
                      <td className="p-2.5">
                        {allowed("loans.edit") && i.paid === 0 && (
                          <button
                            type="button"
                            className="text-brand-700 hover:underline font-semibold"
                            onClick={() => {
                              setSelectedInstallment(i);
                              setEditScheduleOpen(true);
                            }}
                          >
                            Edit Date
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Repayments History with Correction & Reversal options */}
          <div>
            <h3 className="font-bold text-slate-800 text-sm mb-2">Repayment Transactions History</h3>
            {selected.repayments.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No repayments recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {selected.repayments.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-3 bg-white text-xs">
                    <div>
                      <span className="font-bold">{p.paymentDate.slice(0, 10)}</span> · Ref:{" "}
                      <span className="font-mono font-medium">{p.reference}</span> · Amount:{" "}
                      <span className="font-bold text-emerald-800">{money(p.amount)}</span>
                      {p.reversedAt && <span className="ml-2 text-rose-700 font-bold">(REVERSED)</span>}
                    </div>
                    {!p.reversedAt && (
                      <div className="flex items-center gap-2">
                        {allowed("loans.reverse") && (
                          <>
                            <button
                              type="button"
                              className="text-amber-800 hover:underline font-medium"
                              onClick={() => {
                                setSelectedPayment(p);
                                setAdjustPaymentOpen(true);
                              }}
                            >
                              Correct / Adjust
                            </button>
                            <button
                              disabled={busy}
                              type="button"
                              className="text-rose-700 hover:underline font-medium"
                              onClick={() => {
                                const reason = window.prompt("Reason for repayment reversal:");
                                if (reason?.trim() && window.confirm("Reverse this repayment? Transaction will be recorded in audit log.")) {
                                  void send({ action: "REVERSE", loanId: selected.id, repaymentId: p.id, reason });
                                }
                              }}
                            >
                              Reverse
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Modal: Edit Loan Application */}
      {selected && (
        <Dialog open={editAppOpen} onOpenChange={setEditAppOpen}>
          <DialogContent title={`Edit Application — ${selected.reference}`} className="max-w-xl">
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const ok = await send({
                  action: "EDIT_APPLICATION",
                  loanId: selected.id,
                  category: f.get("category"),
                  purpose: f.get("purpose"),
                  amount: Number(f.get("amount")),
                  tenure: Number(f.get("tenure")),
                  applicationDate: f.get("applicationDate"),
                  firstDate: f.get("firstDate"),
                  remarks: f.get("remarks"),
                });
                if (ok) setEditAppOpen(false);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold">
                  Category
                  <select name="category" defaultValue={selected.category} className="block w-full rounded border p-2 mt-1">
                    {["PERSONAL", "EMERGENCY", "MEDICAL", "SALARY_ADVANCE", "FESTIVAL_ADVANCE", "OTHER"].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold">
                  Principal Amount (₹)
                  <input
                    required
                    name="amount"
                    type="number"
                    step="0.01"
                    defaultValue={Number(selected.principal) / 100}
                    className="block w-full rounded border p-2 mt-1"
                  />
                </label>
                <label className="text-xs font-semibold">
                  Tenure (Months)
                  <input required name="tenure" type="number" min="1" max="600" defaultValue={selected.tenure} className="block w-full rounded border p-2 mt-1" />
                </label>
                <label className="text-xs font-semibold">
                  Application Date
                  <input required name="applicationDate" type="date" defaultValue={selected.applicationDate.slice(0, 10)} className="block w-full rounded border p-2 mt-1" />
                </label>
                <label className="text-xs font-semibold sm:col-span-2">
                  First Repayment Date
                  <input required name="firstDate" type="date" defaultValue={selected.firstRepaymentDate.slice(0, 10)} className="block w-full rounded border p-2 mt-1" />
                </label>
                <label className="text-xs font-semibold sm:col-span-2">
                  Purpose
                  <textarea required name="purpose" defaultValue={selected.purpose} className="block w-full rounded border p-2 mt-1" rows={2} />
                </label>
                <label className="text-xs font-semibold sm:col-span-2">
                  Remarks / Revision Reason
                  <textarea name="remarks" defaultValue={selected.remarks ?? ""} placeholder="Reason for editing application details..." className="block w-full rounded border p-2 mt-1" rows={2} />
                </label>
              </div>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" type="button" onClick={() => setEditAppOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Save Changes
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal: Edit Disbursement Details */}
      {selected && (
        <Dialog open={editDisburseOpen} onOpenChange={setEditDisburseOpen}>
          <DialogContent title={`Edit Disbursement — ${selected.reference}`} className="max-w-md">
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const ok = await send({
                  action: "EDIT_DISBURSEMENT",
                  loanId: selected.id,
                  disbursementDate: f.get("disbursementDate"),
                  remarks: f.get("remarks"),
                });
                if (ok) setEditDisburseOpen(false);
              }}
            >
              <label className="block text-xs font-semibold">
                Disbursement Date
                <input
                  required
                  name="disbursementDate"
                  type="date"
                  defaultValue={selected.disbursementDate ? selected.disbursementDate.slice(0, 10) : today()}
                  className="block w-full rounded border p-2 mt-1"
                />
              </label>
              <label className="block text-xs font-semibold">
                Remarks
                <textarea name="remarks" defaultValue={selected.remarks ?? ""} placeholder="Disbursement notes or reference..." className="block w-full rounded border p-2 mt-1" rows={3} />
              </label>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" type="button" onClick={() => setEditDisburseOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Save Disbursement
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal: Edit Installment Due Date */}
      {selected && selectedInstallment && (
        <Dialog open={editScheduleOpen} onOpenChange={setEditScheduleOpen}>
          <DialogContent title={`Reschedule Installment #${selectedInstallment.number}`} className="max-w-sm">
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const ok = await send({
                  action: "UPDATE_SCHEDULE",
                  loanId: selected.id,
                  installments: [
                    {
                      number: selectedInstallment.number,
                      dueDate: f.get("dueDate"),
                    },
                  ],
                  remarks: f.get("remarks"),
                });
                if (ok) setEditScheduleOpen(false);
              }}
            >
              <label className="block text-xs font-semibold">
                New Due Date
                <input required name="dueDate" type="date" defaultValue={selectedInstallment.dueDate} className="block w-full rounded border p-2 mt-1" />
              </label>
              <label className="block text-xs font-semibold">
                Remarks / Reschedule Reason
                <input name="remarks" placeholder="Reason for moving due date" className="block w-full rounded border p-2 mt-1" />
              </label>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" type="button" onClick={() => setEditScheduleOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Update Due Date
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal: Correct / Adjust Repayment */}
      {selected && selectedPayment && (
        <Dialog open={adjustPaymentOpen} onOpenChange={setAdjustPaymentOpen}>
          <DialogContent title={`Audited Correction — ${selectedPayment.reference}`} className="max-w-md">
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const ok = await send({
                  action: "ADJUST_REPAYMENT",
                  loanId: selected.id,
                  repaymentId: selectedPayment.id,
                  newAmount: Number(f.get("newAmount")),
                  newDate: f.get("newDate"),
                  reason: f.get("reason"),
                });
                if (ok) setAdjustPaymentOpen(false);
              }}
            >
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 p-2.5 rounded">
                This operation reverses original transaction <b>{selectedPayment.reference}</b> and posts a new corrected entry in the immutable audit trail.
              </p>
              <label className="block text-xs font-semibold">
                Corrected Amount (₹)
                <input
                  required
                  name="newAmount"
                  type="number"
                  step="0.01"
                  defaultValue={Number(selectedPayment.amount) / 100}
                  className="block w-full rounded border p-2 mt-1"
                />
              </label>
              <label className="block text-xs font-semibold">
                Corrected Date
                <input required name="newDate" type="date" defaultValue={selectedPayment.paymentDate.slice(0, 10)} className="block w-full rounded border p-2 mt-1" />
              </label>
              <label className="block text-xs font-semibold">
                Mandatory Correction Reason
                <textarea required name="reason" placeholder="Audit justification for financial adjustment..." className="block w-full rounded border p-2 mt-1" rows={3} />
              </label>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" type="button" onClick={() => setAdjustPaymentOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Post Correction
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal: Full Audit History */}
      {selected && (
        <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
          <DialogContent title={`Complete Audit History — ${selected.reference}`} className="max-w-2xl max-h-[80vh] overflow-y-auto">
            <div className="space-y-3">
              {(!selected.events || selected.events.length === 0) ? (
                <p className="text-sm text-slate-500 italic">No audit records logged yet.</p>
              ) : (
                selected.events.map((ev) => (
                  <div key={ev.id} className="border-l-4 border-brand-700 bg-slate-50 p-3 rounded-r text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-brand-900 uppercase">{ev.action}</span>
                      <span className="text-slate-400 font-mono">{new Date(ev.createdAt).toLocaleString("en-IN")}</span>
                    </div>
                    <pre className="text-[11px] text-slate-700 bg-white p-2 rounded border overflow-x-auto">
                      {JSON.stringify(ev.details, null, 2)}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
