"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BellOff, Check, CheckCheck, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { apiGet, apiSend, buildQuery, dateTime, EmployeeAvatar, ErrorBanner, money, PageHeader, Pagination, selectClass, shortDate, StateBadge, TableSkeleton, useLoanData, type Colour } from "./shared";

type Item = {
  id: number;
  type: string;
  severity: "INFO" | "SUCCESS" | "WARNING" | "CRITICAL";
  title: string;
  message: string;
  employeeId: number | null;
  loanId: number | null;
  importId: number | null;
  employeeCode: string | null;
  employeeName: string | null;
  employeeMobile: string | null;
  locationName: string | null;
  amountDue: number | null;
  dueDate: string | null;
  outstandingBalance: number | null;
  paymentStatus: string | null;
  link: string | null;
  isRead: boolean;
  readAt: string | null;
  acknowledgedAt: string | null;
  acknowledgementNote: string | null;
  createdAt: string;
};

type Data = { items: Item[]; total: number; page: number; pageSize: number; counts: { unread: number; unacknowledged: number; all: number }; unreadByType: Record<string, number> };

const TYPES: Record<string, string> = {
  DUE_SOON: "EMI due soon",
  OVERDUE: "Overdue",
  IMPORT_COMPLETED: "Import completed",
  IMPORT_INVALID_ROWS: "Import has invalid rows",
  IMPORT_REVERSED: "Import reversed",
  BALANCE_UPDATED: "Balance updated",
  RECOVERY_RECORDED: "Recovery recorded",
  LOAN_COMPLETED: "Loan completed",
  PARTIAL_RECOVERY: "Partial recovery",
  MISSING_UPLOAD: "Monthly upload missing",
};

const SEVERITY: Record<Item["severity"], { colour: Colour; rail: string }> = {
  INFO: { colour: "blue", rail: "border-l-brand-500" },
  SUCCESS: { colour: "green", rail: "border-l-emerald-500" },
  WARNING: { colour: "orange", rail: "border-l-orange-500" },
  CRITICAL: { colour: "red", rail: "border-l-red-600" },
};

export function LoanNotifications() {
  const [filter, setFilter] = useState("all");
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [scanning, setScanning] = useState(false);
  const [ack, setAck] = useState<Item | null>(null);
  const url = useMemo(() => `/api/loan-recovery/notifications${buildQuery({ filter, type, page })}`, [filter, type, page]);
  const { data, error, reload } = useLoanData<Data>(url, ["LOAN_NOTIFICATION", "LOAN_UPDATED"]);

  async function scan() {
    setScanning(true);
    try {
      await apiGet("/api/loan-recovery/notifications?scan=1&pageSize=1");
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setScanning(false);
    }
  }

  async function mark(action: "read" | "unread" | "read_all", ids?: number[]) {
    try {
      await apiSend("/api/loan-recovery/notifications", "POST", ids ? { action, ids } : { action });
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Loan Notifications"
        subtitle="Generated from real loan events: due dates, overdue EMIs, imports, recoveries and completed loans"
        actions={
          <>
            <Button variant="outline" onClick={scan} loading={scanning}>
              <RefreshCw className="h-4 w-4" /> Check due dates now
            </Button>
            <Button variant="secondary" onClick={() => mark("read_all")} disabled={!data?.counts.unread}>
              <CheckCheck className="h-4 w-4" /> Mark all read
            </Button>
          </>
        }
      />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}

      <div className="flex flex-wrap items-center gap-2">
        {[
          ["all", "All", data?.counts.all],
          ["unread", "Unread", data?.counts.unread],
          ["unacknowledged", "Not acknowledged", data?.counts.unacknowledged],
        ].map(([key, label, count]) => (
          <button
            key={key as string}
            type="button"
            aria-pressed={filter === key}
            onClick={() => {
              setFilter(key as string);
              setPage(1);
            }}
            className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", filter === key ? "border-brand-600 bg-brand-50 text-brand-800" : "border-slate-200 bg-white text-slate-600")}
          >
            {label as string} {typeof count === "number" ? <span className="tabular-nums">({count})</span> : null}
          </button>
        ))}
        <select
          aria-label="Notification type"
          className={cn(selectClass, "ml-auto")}
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All types</option>
          {Object.entries(TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
              {data?.unreadByType[k] ? ` (${data.unreadByType[k]} unread)` : ""}
            </option>
          ))}
        </select>
      </div>

      <Card>
        {!data ? (
          <TableSkeleton rows={5} cols={3} />
        ) : data.items.length === 0 ? (
          <EmptyState icon={<BellOff className="h-10 w-10" />} title="No notifications" description="You will be notified about due and overdue EMIs, imports and recoveries for employees in your scope." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.items.map((n) => {
              const sev = SEVERITY[n.severity] ?? SEVERITY.INFO;
              return (
                <li key={n.id} className={cn("flex gap-4 border-l-4 px-5 py-4", sev.rail, !n.isRead && "bg-brand-50/30")}>
                  {n.employeeId ? <EmployeeAvatar employee={{ id: n.employeeId, fullName: n.employeeName ?? "", hasPhoto: true }} /> : null}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StateBadge state={n.type} colour={sev.colour} label={TYPES[n.type] ?? n.type} />
                      {!n.isRead ? <span className="h-2 w-2 rounded-full bg-brand-600" aria-label="Unread" /> : null}
                      <span className="text-xs text-slate-500">{dateTime(n.createdAt)}</span>
                    </div>
                    <p className={cn("mt-1 text-sm text-slate-900", !n.isRead && "font-semibold")}>{n.title}</p>
                    <p className="text-sm text-slate-600">{n.message}</p>
                    {n.employeeCode ? (
                      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
                        <span>
                          <dt className="inline text-slate-400">ID </dt>
                          <dd className="inline">{n.employeeCode}</dd>
                        </span>
                        {n.employeeMobile ? (
                          <span>
                            <dt className="inline text-slate-400">Mobile </dt>
                            <dd className="inline">{n.employeeMobile}</dd>
                          </span>
                        ) : null}
                        {n.locationName ? (
                          <span>
                            <dt className="inline text-slate-400">Location </dt>
                            <dd className="inline">{n.locationName}</dd>
                          </span>
                        ) : null}
                        {n.amountDue !== null ? (
                          <span>
                            <dt className="inline text-slate-400">Amount </dt>
                            <dd className="inline font-medium">{money(n.amountDue)}</dd>
                          </span>
                        ) : null}
                        {n.dueDate ? (
                          <span>
                            <dt className="inline text-slate-400">Due </dt>
                            <dd className="inline">{shortDate(n.dueDate)}</dd>
                          </span>
                        ) : null}
                        {n.outstandingBalance !== null ? (
                          <span>
                            <dt className="inline text-slate-400">Outstanding </dt>
                            <dd className="inline">{money(n.outstandingBalance)}</dd>
                          </span>
                        ) : null}
                        {n.paymentStatus ? <StateBadge state={n.paymentStatus} /> : null}
                      </dl>
                    ) : null}
                    {n.acknowledgedAt ? (
                      <p className="mt-2 text-xs text-emerald-700">
                        Acknowledged {dateTime(n.acknowledgedAt)}
                        {n.acknowledgementNote ? ` — ${n.acknowledgementNote}` : ""}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    {n.link ? (
                      <Link href={n.link} prefetch={false} onClick={() => !n.isRead && mark("read", [n.id])} className="text-xs font-medium text-brand-700 hover:underline">
                        Open
                      </Link>
                    ) : null}
                    <button type="button" onClick={() => mark(n.isRead ? "unread" : "read", [n.id])} className="text-xs text-slate-500 hover:text-slate-800">
                      {n.isRead ? "Mark unread" : "Mark read"}
                    </button>
                    {!n.acknowledgedAt ? (
                      <button type="button" onClick={() => setAck(n)} className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline">
                        <Check className="h-3 w-3" /> Acknowledge
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {data ? <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /> : null}
      </Card>

      {ack ? <AckDialog item={ack} onClose={() => setAck(null)} onDone={reload} /> : null}
    </div>
  );
}

function AckDialog({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  async function submit() {
    setSaving(true);
    try {
      await apiSend("/api/loan-recovery/notifications", "POST", { action: "acknowledge", ids: [item.id], note: note.trim() || undefined });
      toast.success("Acknowledged");
      onDone();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Acknowledge notification" description={item.title}>
        <Field label="Note (action taken)">
          <Textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="success" loading={saving} onClick={submit}>
            Acknowledge
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
