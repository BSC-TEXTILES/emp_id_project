"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Mail, RefreshCw, RotateCcw, Search, Send, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, EmptyState } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { AnimatedNumber } from "@/components/ui/animated-metrics";
import { api, formatDateTime, qs } from "@/lib/api-client";

type Row = {
  id: number;
  template: string;
  toEmail: string;
  toName: string | null;
  subject: string;
  status: "QUEUED" | "SENDING" | "SENT" | "FAILED" | "CANCELLED";
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
};

type Res = { rows: Row[]; total: number; page: number; pageSize: number; counts: Record<string, number>; smtp: { configured: boolean; host: string | null; from: string | null } };

const STATUS: Record<Row["status"], { tone: "green" | "amber" | "red" | "slate" | "blue"; icon: React.ElementType }> = {
  SENT: { tone: "green", icon: CheckCircle2 },
  QUEUED: { tone: "amber", icon: Clock },
  SENDING: { tone: "blue", icon: Send },
  FAILED: { tone: "red", icon: XCircle },
  CANCELLED: { tone: "slate", icon: XCircle },
};

const TEMPLATE_LABEL: Record<string, string> = {
  DOCUMENT_SHARED: "Document shared",
  PAYSLIP_SHARED: "Payslip shared",
  LOAN_REPAYMENT_REMINDER: "Loan reminder",
  APPROVAL_NOTIFICATION: "Approval",
  ACCOUNT_CREATED: "Account created",
  PASSWORD_RESET: "Password reset",
  TEST: "Test",
};

export function EmailCenter({ canManage }: { canManage: boolean }) {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Res | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testTo, setTestTo] = useState("");
  const [busy, setBusy] = useState<number | "test" | null>(null);

  const url = useMemo(() => `/api/email/outbox${qs({ status, search: search.trim(), page, pageSize: 25 })}`, [status, search, page]);
  const load = useCallback(async () => {
    try {
      setData(await api<Res>(url));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [url]);

  useEffect(() => {
    const t = setTimeout(() => void load(), search ? 300 : 0);
    // Delivery happens in the background; refresh while anything is pending.
    const poll = setInterval(() => void load(), 15_000);
    return () => {
      clearTimeout(t);
      clearInterval(poll);
    };
  }, [load, search]);

  async function act(id: number, action: "retry" | "cancel") {
    setBusy(id);
    try {
      await api(`/api/email/outbox/${id}`, { body: { action } });
      toast.success(action === "retry" ? "Queued for another attempt" : "Email cancelled");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function sendTest(e: React.FormEvent) {
    e.preventDefault();
    setBusy("test");
    try {
      const res = await api<{ connection: { ok: boolean; error?: string }; queuedId: number | null }>("/api/email/test", { body: { to: testTo || undefined } });
      if (res.connection.ok) toast.success("SMTP connection works. Test email queued.");
      else toast.error(`SMTP check failed: ${res.connection.error}`);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const c = data?.counts;
  const total = c ? Object.values(c).reduce((a, b) => a + b, 0) : 0;
  const delivered = c && total ? (c.SENT / total) * 100 : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Email Notifications</h1>
          <p className="page-subtitle">Every email the HRMS sends: document shares, payslips, reminders and account messages. Failed emails retry automatically.</p>
        </div>
        <Button variant="outline" onClick={() => void load()}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </div>

      {data && !data.smtp.configured ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-medium">Email delivery is not configured</p>
            <p className="mt-0.5">Emails are queued and kept, but nothing is sent until the server has SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and MAIL_FROM set. Queued emails go out automatically once it is configured.</p>
          </div>
        </div>
      ) : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Delivery summary">
        {(["SENT", "QUEUED", "SENDING", "FAILED", "CANCELLED"] as const).map((s) => {
          const Icon = STATUS[s].icon;
          return (
            <button
              key={s}
              onClick={() => { setStatus(status === s ? "" : s); setPage(1); }}
              className={cn("animate-card-in rounded-xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md", status === s ? "border-brand-400 ring-2 ring-brand-500/30" : "border-slate-200")}
            >
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><Icon className="h-3.5 w-3.5" /> {s.toLowerCase()}</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{c ? <AnimatedNumber value={c[s] ?? 0} /> : "—"}</p>
              {s === "SENT" && total ? (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-700 ease-out" style={{ width: `${delivered}%` }} />
                </div>
              ) : null}
            </button>
          );
        })}
      </section>

      {canManage ? (
        <Card>
          <CardHeader title="Test delivery" description={data?.smtp.configured ? `SMTP server ${data.smtp.host} · sender ${data.smtp.from}` : "Checks the SMTP connection and queues a test message."} />
          <CardBody>
            <form onSubmit={sendTest} className="flex flex-wrap gap-2">
              <Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="Recipient (defaults to your own email)" className="max-w-sm" />
              <Button type="submit" loading={busy === "test"}><Send className="h-4 w-4" /> Send test email</Button>
            </form>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-4">
          <div className="relative min-w-[14rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search recipient or subject" className="pl-9" aria-label="Search emails" />
          </div>
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-auto" aria-label="Status">
            <option value="">All statuses</option>
            {Object.keys(STATUS).map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
          </Select>
        </div>
        {error ? <p className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
        {!data && !error ? <div className="space-y-2 p-4">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}</div> : null}
        {data && data.rows.length === 0 ? <EmptyState icon={<Mail className="h-10 w-10" />} title="No emails" description="Emails appear here as soon as they are queued." /> : null}
        {data && data.rows.length > 0 ? (
          <ul className="divide-y divide-slate-100">
            {data.rows.map((r) => {
              const st = STATUS[r.status];
              return (
                <li key={r.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{r.subject}</p>
                    <p className="text-xs text-slate-500">
                      To {r.toName ? `${r.toName} <${r.toEmail}>` : r.toEmail} · {TEMPLATE_LABEL[r.template] ?? r.template} · queued {formatDateTime(r.createdAt)}
                      {r.sentAt ? ` · delivered ${formatDateTime(r.sentAt)}` : ""}
                    </p>
                    {r.lastError && r.status !== "SENT" ? (
                      <p className="mt-1 text-xs text-red-700">
                        Attempt {r.attempts}/{r.maxAttempts}: {r.lastError}
                        {r.status === "QUEUED" ? ` · next try ${formatDateTime(r.nextAttemptAt)}` : ""}
                      </p>
                    ) : null}
                  </div>
                  <Badge tone={st.tone === "blue" ? "blue" : st.tone}>{r.status.toLowerCase()}</Badge>
                  {canManage && (r.status === "FAILED" || r.status === "CANCELLED") ? (
                    <Button size="sm" variant="outline" loading={busy === r.id} onClick={() => void act(r.id, "retry")}><RotateCcw className="h-4 w-4" /> Retry</Button>
                  ) : null}
                  {canManage && r.status === "QUEUED" ? (
                    <Button size="sm" variant="ghost" loading={busy === r.id} onClick={() => void act(r.id, "cancel")}>Cancel</Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {data && data.total > data.pageSize ? (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            <span>{(page - 1) * data.pageSize + 1}–{Math.min(page * data.pageSize, data.total)} of {data.total}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page * data.pageSize >= data.total} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
