"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, RotateCcw, Wallet } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, EmptyState } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AnimatedNumber, LiquidWaveCard } from "@/components/ui/animated-metrics";
import {
  apiSend,
  EmployeeAvatar,
  ErrorBanner,
  money,
  RAIL,
  shortDate,
  Skeleton,
  StateBadge,
  useLoanData,
  type Colour,
  type DueState,
  type EmployeeInfo,
} from "./shared";

type Position = {
  principal: number;
  totalInterest: number;
  totalPayable: number;
  principalRecovered: number;
  interestRecovered: number;
  totalRecovered: number;
  principalOutstanding: number;
  interestOutstanding: number;
  balance: number;
  emi: number;
  totalInstallments: number;
  installmentsPaid: number;
  installmentsPartial: number;
  installmentsPending: number;
  overdueInstallments: number;
  overdueAmount: number;
  overdueDays: number;
  nextDueDate: string | null;
  nextDueAmount: number;
  amountDueThisMonth: number;
  totalPending: number;
  advanceAmount: number;
  expectedClosingDate: string | null;
  dueState: DueState;
  installments: { number: number; dueDate: string; due: number; paid: number; remaining: number; status: string; overdue: boolean; overdueDays: number }[];
};

type MonthRow = { period: string; label: string; scheduled: number; received: number; principal: number; interest: number; balanceAfter: number; status: string; source: string | null };

type RecordRow = {
  id: number;
  periodYear: number;
  periodMonth: number;
  scheduledAmount: number;
  totalRecovered: number;
  principalRecovered: number;
  interestRecovered: number;
  shortfall: number;
  advanceAmount: number;
  outstandingAfter: number;
  status: string;
  source: string;
  recoveryDate: string;
  remarks: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  importCode: string | null;
};

type Txn = { id: number; amount: number; paymentDate: string; reference: string; paymentMode: string; principal: number; interest: number; reversedAt: string | null; recordedBy: string | null };

type Loan = {
  id: number;
  reference: string;
  category: string;
  purpose: string;
  status: string;
  principal: number;
  tenure: number;
  monthlyInstallment: number;
  interestRate: number | null;
  disbursementDate: string | null;
  firstRepaymentDate: string | null;
  expectedCompletionDate: string | null;
  actualCompletionDate: string | null;
  lastRecoveryDate: string | null;
  position: Position | null;
  colour: Colour;
  monthly: MonthRow[];
  records: RecordRow[];
  transactions: Txn[];
};

type Profile = { today: string; employee: EmployeeInfo; loans: Loan[] };

export function EmployeeLoanProfile({ employeeId, canRecord, canReverse }: { employeeId: number; canRecord: boolean; canReverse: boolean }) {
  const { data, error, loading, reload } = useLoanData<Profile>(`/api/loan-recovery/employees/${employeeId}`);
  const [recordFor, setRecordFor] = useState<Loan | null>(null);
  const [reverse, setReverse] = useState<RecordRow | null>(null);

  if (error && !data) return <ErrorBanner message={error} onRetry={reload} />;
  if (!data || loading && !data) return <ProfileSkeleton />;

  const e = data.employee;
  const active = data.loans.filter((l) => l.status === "ACTIVE");
  const sum = (f: (p: Position) => number) => data.loans.reduce((s, l) => s + (l.position ? f(l.position) : 0), 0);

  return (
    <div className="space-y-6">
      <Link href="/dashboard/loan-management" prefetch={false} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Loan dashboard
      </Link>

      <Card>
        <CardBody className="flex flex-wrap items-center gap-5">
          <EmployeeAvatar employee={e} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="page-title">{e.fullName}</h1>
            <p className="text-sm text-slate-500">
              {e.employeeCode} · {e.mobile || "No mobile"}
            </p>
            <p className="text-sm text-slate-500">{[e.locationName, e.departmentName, e.designationName].filter(Boolean).join(" · ") || "—"}</p>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
            <Fig label="Total loans" value={<AnimatedNumber value={sum((p) => p.principal) / 100} currency />} />
            <Fig label="Recovered" value={<AnimatedNumber value={sum((p) => p.totalRecovered) / 100} currency />} />
            <Fig label="Remaining" value={<AnimatedNumber value={active.reduce((s, l) => s + Math.max(0, l.position?.balance ?? 0), 0) / 100} currency />} strong />
            <Fig label="Overdue" value={<AnimatedNumber value={active.reduce((s, l) => s + (l.position?.overdueAmount ?? 0), 0) / 100} currency />} red />
          </dl>
        </CardBody>
      </Card>

      {data.loans.length === 0 ? (
        <Card>
          <EmptyState icon={<Wallet className="h-10 w-10" />} title="No loans for this employee" description="Loans are created in Employee Loan Records or from the monthly Excel import." />
        </Card>
      ) : (
        data.loans.map((loan) => (
          <LoanPanel
            key={loan.id}
            loan={loan}
            canRecord={canRecord && loan.status === "ACTIVE"}
            canReverse={canReverse}
            onRecord={() => setRecordFor(loan)}
            onReverse={setReverse}
          />
        ))
      )}

      {recordFor ? <RecordDialog loan={recordFor} today={data.today} onClose={() => setRecordFor(null)} onSaved={reload} /> : null}
      {reverse ? <ReverseDialog record={reverse} onClose={() => setReverse(null)} onDone={reload} /> : null}
    </div>
  );
}

function Fig({ label, value, strong, red }: { label: string; value: ReactNode; strong?: boolean; red?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={cn("font-medium tabular-nums text-slate-800", strong && "font-semibold text-slate-900", red && "text-red-700")}>{value}</dd>
    </div>
  );
}

function LoanPanel({ loan, canRecord, canReverse, onRecord, onReverse }: { loan: Loan; canRecord: boolean; canReverse: boolean; onRecord: () => void; onReverse: (r: RecordRow) => void }) {
  const p = loan.position;
  const live = loan.status === "ACTIVE" || loan.status === "CLOSED";
  const totalPayable = p ? (p.totalPayable > 0 ? p.totalPayable : loan.principal) : loan.principal;
  const recoveredPct = p && totalPayable > 0 ? Math.min(100, Math.round((p.totalRecovered / totalPayable) * 100)) : 0;
  const remainingAmt = p ? Math.max(0, p.balance) : 0;
  const remainingPct = p && totalPayable > 0 ? Math.min(100, Math.round((remainingAmt / totalPayable) * 100)) : 0;
  const overduePct = p && totalPayable > 0 ? Math.min(100, Math.round((p.overdueAmount / totalPayable) * 100)) : 0;
  return (
    <Card className={cn("border-l-4", RAIL[loan.colour])}>
      <CardHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            Loan {loan.reference}
            {live && p ? <StateBadge state={p.dueState} colour={loan.colour} /> : <StateBadge state={loan.status} />}
          </span>
        }
        description={`${loan.category.replace(/_/g, " ").toLowerCase()} · ${loan.purpose || "—"}${loan.interestRate ? ` · ${loan.interestRate}% interest` : " · interest free"}`}
        action={
          canRecord ? (
            <Button size="sm" onClick={onRecord}>
              <Plus className="h-4 w-4" /> Record recovery
            </Button>
          ) : null
        }
      />
      <CardBody className="space-y-5">
        {p ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <LiquidWaveCard
                label="Recovered"
                amount={p.totalRecovered / 100}
                currency
                percent={recoveredPct}
                tone="emerald"
                hint={`${recoveredPct}% of ${money(totalPayable)}`}
              />
              <LiquidWaveCard
                label="Remaining balance"
                amount={remainingAmt / 100}
                currency
                percent={remainingPct}
                tone="brand"
                hint={`${p.installmentsPaid} of ${p.totalInstallments} EMIs paid`}
              />
              <LiquidWaveCard
                label={p.overdueAmount > 0 ? "Overdue" : "Monthly EMI"}
                amount={(p.overdueAmount > 0 ? p.overdueAmount : p.emi) / 100}
                currency
                percent={p.overdueAmount > 0 ? overduePct : 100}
                tone={p.overdueAmount > 0 ? "rose" : "amber"}
                hint={p.overdueAmount > 0 ? `${p.overdueDays} days overdue` : p.nextDueDate ? `Next: ${shortDate(p.nextDueDate)}` : "Current"}
              />
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
            <Fig label="Loan amount" value={money(loan.principal)} />
            <Fig label="Interest / charges" value={money(p.totalInterest)} />
            <Fig label="Principal recovered" value={money(p.principalRecovered)} />
            <Fig label="Interest recovered" value={money(p.interestRecovered)} />
            <Fig label="Remaining balance" value={money(Math.max(0, p.balance))} strong />
            <Fig label="Monthly EMI" value={money(p.emi)} />
            <Fig label="Loan start" value={shortDate(loan.disbursementDate)} />
            <Fig label="Expected closing" value={shortDate(loan.actualCompletionDate ?? p.expectedClosingDate)} />
            <Fig label="Next due" value={p.nextDueDate ? `${shortDate(p.nextDueDate)} · ${money(p.nextDueAmount)}` : "—"} />
            <Fig label="Due this month" value={money(p.amountDueThisMonth)} />
            <Fig label="Overdue" value={p.overdueAmount ? `${money(p.overdueAmount)} · ${p.overdueDays} days` : money(0)} red={p.overdueAmount > 0} />
            <Fig label="Installments paid" value={`${p.installmentsPaid} of ${p.totalInstallments}${p.installmentsPartial ? ` (+${p.installmentsPartial} partial)` : ""}`} />
            {p.advanceAmount > 0 ? <Fig label="Advance paid" value={money(p.advanceAmount)} /> : null}
            <Fig label="Last recovery" value={shortDate(loan.lastRecoveryDate)} />
          </dl>
          </>
        ) : null}

        <Tabs defaultValue="months">
          <TabsList className="px-0">
            <TabsTrigger value="months">Month-wise history</TabsTrigger>
            <TabsTrigger value="schedule">Schedule</TabsTrigger>
            <TabsTrigger value="records">Recovery records</TabsTrigger>
            <TabsTrigger value="transactions">Transactions</TabsTrigger>
          </TabsList>
          <TabsContent value="months" className="pt-3">
            <ScrollTable
              empty="No months to show yet"
              head={["Month", "Scheduled", "Received", "Principal", "Interest", "Balance after", "Status", "Source"]}
              rows={loan.monthly.map((m) => [
                m.label,
                money(m.scheduled),
                money(m.received),
                money(m.principal),
                money(m.interest),
                money(m.balanceAfter),
                <StateBadge key="s" state={m.status} />,
                m.source ? m.source.replace(/_/g, " ").toLowerCase() : "—",
              ])}
            />
          </TabsContent>
          <TabsContent value="schedule" className="pt-3">
            <ScrollTable
              empty="No installment schedule"
              head={["#", "Due date", "Due", "Paid", "Remaining", "Status"]}
              rows={(p?.installments ?? []).map((i) => [
                i.number,
                shortDate(i.dueDate),
                money(i.due),
                money(i.paid),
                money(i.remaining),
                <StateBadge key="s" state={i.overdue ? "OVERDUE" : i.status} label={i.overdue ? `Overdue ${i.overdueDays}d` : undefined} />,
              ])}
            />
          </TabsContent>
          <TabsContent value="records" className="pt-3">
            <ScrollTable
              empty="No recovery records yet"
              head={["Month", "Date", "Scheduled", "Recovered", "Principal", "Interest", "Short / advance", "Balance after", "Status", "Source", ""]}
              rows={loan.records.map((r) => [
                `${r.periodMonth}/${r.periodYear}`,
                shortDate(r.recoveryDate),
                money(r.scheduledAmount),
                money(r.totalRecovered),
                money(r.principalRecovered),
                money(r.interestRecovered),
                r.shortfall ? `−${money(r.shortfall)}` : r.advanceAmount ? `+${money(r.advanceAmount)}` : "—",
                money(r.outstandingAfter),
                r.reversedAt ? <StateBadge key="s" state="CANCELLED" label="Reversed" /> : <StateBadge key="s" state={r.status} />,
                r.source === "EXCEL_IMPORT" ? r.importCode ?? "Excel import" : r.source.toLowerCase(),
                canReverse && r.source === "MANUAL" && !r.reversedAt ? (
                  <button key="r" type="button" onClick={() => onReverse(r)} className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline">
                    <RotateCcw className="h-3 w-3" /> Reverse
                  </button>
                ) : (
                  ""
                ),
              ])}
            />
          </TabsContent>
          <TabsContent value="transactions" className="pt-3">
            <ScrollTable
              empty="No payments recorded"
              head={["Date", "Reference", "Mode", "Amount", "Principal", "Interest", "Recorded by", "State"]}
              rows={loan.transactions.map((t) => [
                shortDate(t.paymentDate),
                t.reference,
                t.paymentMode.replace(/_/g, " ").toLowerCase(),
                money(t.amount),
                money(t.principal),
                money(t.interest),
                t.recordedBy ?? "—",
                t.reversedAt ? <StateBadge key="s" state="CANCELLED" label="Reversed" /> : <StateBadge key="s" state="PAID" label="Posted" />,
              ])}
            />
          </TabsContent>
        </Tabs>
      </CardBody>
    </Card>
  );
}

function ScrollTable({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <div className="max-h-96 overflow-auto rounded-lg border border-slate-100">
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="table-head sticky top-0">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-2">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white tabular-nums">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="whitespace-nowrap px-3 py-2 text-slate-700">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecordDialog({ loan, today, onClose, onSaved }: { loan: Loan; today: string; onClose: () => void; onSaved: () => void }) {
  const [split, setSplit] = useState(false);
  const [form, setForm] = useState({ total: loan.position ? String((loan.position.nextDueAmount || loan.position.emi) / 100) : "", principal: "", interest: "", date: today, paymentMode: "SALARY_DEDUCTION", reference: "", remarks: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await apiSend<{ status: string; balance: number; closed: boolean }>("/api/loan-recovery/recoveries", "POST", {
        loanId: loan.id,
        total: split ? null : form.total,
        principal: split ? form.principal || "0" : null,
        interest: split ? form.interest || "0" : null,
        date: form.date,
        paymentMode: form.paymentMode,
        reference: form.reference || null,
        remarks: form.remarks || null,
      });
      toast.success(res.closed ? "Recovery recorded — the loan is now fully recovered" : `Recovery recorded. Balance ${money(res.balance)}`);
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Record recovery — ${loan.reference}`} description="Payments are allocated to the oldest pending installment first. The same reference can't be posted twice.">
        <form onSubmit={submit} className="space-y-4">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />
            Enter principal and interest separately
          </label>
          {split ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Principal (₹)" required>
                <Input inputMode="decimal" value={form.principal} onChange={(e) => setForm({ ...form, principal: e.target.value })} />
              </Field>
              <Field label="Interest (₹)" required>
                <Input inputMode="decimal" value={form.interest} onChange={(e) => setForm({ ...form, interest: e.target.value })} />
              </Field>
            </div>
          ) : (
            <Field label="Amount received (₹)" required>
              <Input inputMode="decimal" value={form.total} onChange={(e) => setForm({ ...form, total: e.target.value })} required />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Payment date" required>
              <Input type="date" max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
            </Field>
            <Field label="Mode" required>
              <Select value={form.paymentMode} onChange={(e) => setForm({ ...form, paymentMode: e.target.value })}>
                <option value="SALARY_DEDUCTION">Salary deduction</option>
                <option value="CASH">Cash</option>
                <option value="BANK_TRANSFER">Bank transfer</option>
                <option value="UPI">UPI</option>
                <option value="CHEQUE">Cheque</option>
                <option value="OTHER">Other</option>
              </Select>
            </Field>
          </div>
          <Field label="Reference / receipt no.">
            <Input value={form.reference} maxLength={100} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
          </Field>
          <Field label="Remarks">
            <Textarea value={form.remarks} maxLength={500} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
          </Field>
          {error ? <ErrorBanner message={error} /> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save recovery
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReverseDialog({ record, onClose, onDone }: { record: RecordRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiSend(`/api/loan-recovery/recoveries/${record.id}`, "POST", { action: "reverse", reason });
      toast.success("Recovery reversed");
      onDone();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Reverse recovery" description={`${money(record.totalRecovered)} recorded on ${shortDate(record.recoveryDate)}. The reversal is logged with your name and reason.`}>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Reason" required>
            <Textarea value={reason} minLength={5} maxLength={500} onChange={(e) => setReason(e.target.value)} required />
          </Field>
          {error ? <ErrorBanner message={error} /> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={saving} disabled={reason.trim().length < 5}>
              Reverse
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProfileSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="card flex items-center gap-5 p-5">
        <Skeleton className="h-20 w-16" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-64" />
        </div>
      </div>
      <div className="card space-y-3 p-5">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    </div>
  );
}
