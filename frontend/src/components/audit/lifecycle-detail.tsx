"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BadgeCheck, Ban, CreditCard, Printer, RefreshCcw, ThumbsDown, ThumbsUp, Undo2, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { auditedFetch, formatIst } from "@/lib/audit-client";
import { LifecycleFlow, type FlowDiagram, type FlowNode } from "./lifecycle-flow";
import { EventDrawer } from "./event-drawer";
import { ResultBadge } from "./result-badge";
import { useLiveAudit } from "./use-live-audit";

type TimelineEvent = {
  id: number;
  occurredAt: string;
  eventType: string;
  description: string;
  result: string;
  actorName: string | null;
  actorRole: string | null;
  locationCode: string | null;
  remarks: string | null;
  transactionId: string;
  step: string | null;
  previousData?: unknown;
  updatedData?: unknown;
  ip?: string | null;
  locationCaptureStatus?: string;
};
type Timeline = {
  subject: {
    employeeId: number | null;
    registrationIds: number[];
    profile: Record<string, string | number | null> | null;
    registration: { referenceNo: string; statusCode: string } | null;
  };
  diagram: FlowDiagram;
  events: TimelineEvent[];
  limited: boolean;
};

type Perms = { approve: boolean; issue: boolean; manage: boolean; print: boolean; viewAudit: boolean };

const ACTIONS: {
  action: string;
  label: string;
  perm: keyof Perms;
  icon: typeof ThumbsUp;
  variant: "success" | "danger" | "outline" | "primary";
  remarks: "required" | "optional";
  sensitive?: boolean;
}[] = [
  { action: "MANAGEMENT_APPROVE", label: "Management approve", perm: "approve", icon: ThumbsUp, variant: "success", remarks: "optional", sensitive: true },
  { action: "MANAGEMENT_REQUEST_CHANGES", label: "Request changes", perm: "approve", icon: Undo2, variant: "outline", remarks: "required" },
  { action: "MANAGEMENT_REJECT", label: "Management reject", perm: "approve", icon: ThumbsDown, variant: "danger", remarks: "required", sensitive: true },
  { action: "PRINT", label: "Record card printed", perm: "print", icon: Printer, variant: "outline", remarks: "optional" },
  { action: "ISSUE", label: "Issue ID card", perm: "issue", icon: BadgeCheck, variant: "primary", remarks: "optional", sensitive: true },
  { action: "ACKNOWLEDGE", label: "Employee acknowledged receipt", perm: "issue", icon: UserCheck, variant: "outline", remarks: "optional" },
  { action: "REQUEST_REPLACEMENT", label: "Request replacement", perm: "manage", icon: RefreshCcw, variant: "outline", remarks: "required" },
  { action: "DEACTIVATE_CARD", label: "Deactivate card", perm: "manage", icon: Ban, variant: "danger", remarks: "required", sensitive: true },
];

const OVERALL: Record<FlowDiagram["overallStatus"], { tone: "green" | "red" | "amber" | "blue"; label: string }> = {
  COMPLETED: { tone: "green", label: "Completed" },
  REJECTED: { tone: "red", label: "Rejected" },
  ACTION_REQUIRED: { tone: "amber", label: "Action required" },
  IN_PROGRESS: { tone: "blue", label: "In progress" },
};

export function LifecycleDetail({ subject, perms }: { subject: { employeeId?: number; registrationId?: number }; perms: Perms }) {
  const [data, setData] = useState<Timeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [node, setNode] = useState<FlowNode | null>(null);
  const [eventId, setEventId] = useState<number | null>(null);
  const [pending, setPending] = useState<(typeof ACTIONS)[number] | null>(null);
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);

  const query = subject.employeeId ? `employeeId=${subject.employeeId}` : `registrationId=${subject.registrationId}`;
  const load = useCallback(() => {
    fetch(`/api/audit/timeline?${query}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? "Could not load the lifecycle");
        setData(body);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [query]);

  useEffect(() => {
    load();
  }, [load]);

  useLiveAudit(load, (e) => {
    const p = e.payload ?? {};
    const empId = data?.subject.employeeId ?? subject.employeeId;
    return (empId != null && p.employeeId === empId) || (p.registrationId != null && (data?.subject.registrationIds ?? [subject.registrationId]).includes(p.registrationId));
  });

  const run = async () => {
    if (!pending || !data?.subject.employeeId) return;
    if (pending.remarks === "required" && !remarks.trim()) {
      toast.error("Please enter remarks");
      return;
    }
    setBusy(true);
    try {
      const res = await auditedFetch(
        "/api/audit/lifecycle",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ employeeId: data.subject.employeeId, action: pending.action, remarks: remarks.trim() || undefined }),
        },
        { sensitive: pending.sensitive, purpose: `${pending.label} for ${String(data.subject.profile?.employeeCode ?? "employee")}` },
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Action failed");
      toast.success(`${pending.label}: recorded`);
      setPending(null);
      setRemarks("");
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="card p-6">
        <p className="text-sm text-red-600">{error}</p>
        <Link href="/dashboard/lifecycle" className="mt-3 inline-block text-sm text-brand-700 hover:underline">
          Back to lifecycle tracking
        </Link>
      </div>
    );
  }

  const p = data?.subject.profile ?? {};
  const overall = data ? OVERALL[data.diagram.overallStatus] : null;
  const available = data?.subject.employeeId && !data.limited ? ACTIONS.filter((a) => perms[a.perm]) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/dashboard/lifecycle" className="no-print mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700">
            <ArrowLeft className="h-4 w-4" /> Lifecycle tracking
          </Link>
          <h1 className="page-title">{data ? String(p.fullName ?? "Employee") : <span className="inline-block h-7 w-48 animate-pulse rounded bg-slate-100" />}</h1>
          <p className="page-subtitle flex flex-wrap items-center gap-x-3 gap-y-1">
            {p.employeeCode ? <span className="font-mono">{String(p.employeeCode)}</span> : null}
            {data?.subject.registration ? <span>Registration {data.subject.registration.referenceNo}</span> : null}
            {p.locationCode ? <span>Location: {String(p.locationCode)}{p.locationName ? ` – ${String(p.locationName)}` : ""}</span> : null}
            {p.departmentName ? <span>{String(p.departmentName)}</span> : null}
            {p.designationName ? <span>{String(p.designationName)}</span> : null}
          </p>
        </div>
        {overall ? (
          <div className="text-right">
            <Badge tone={overall.tone} className="text-sm">{overall.label}</Badge>
            {data?.diagram.currentStep ? (
              <p className="mt-1 text-xs text-slate-500">
                Current stage: <strong>{data.diagram.nodes.find((n) => n.key === data.diagram.currentStep)?.label}</strong>
              </p>
            ) : null}
            {p.employeeCode && data?.subject.employeeId ? (
              <Link href={`/dashboard/employees/${data.subject.employeeId}`} className="mt-1 block text-xs text-brand-700 hover:underline">
                Open employee profile
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      {available.length ? (
        <div className="card flex flex-wrap gap-2 p-3">
          {available.map((a) => (
            <Button key={a.action} variant={a.variant} size="sm" onClick={() => setPending(a)}>
              <a.icon className="h-4 w-4" /> {a.label}
            </Button>
          ))}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
        <section className="card p-4" aria-label="Workflow diagram">
          <h2 className="section-title mb-3 flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-brand-700" /> ID card workflow
          </h2>
          {data ? (
            <LifecycleFlow diagram={data.diagram} onSelect={setNode} />
          ) : (
            <div className="space-y-3">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </div>
          )}
          <p className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Completed</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Pending / in progress</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Rejected</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-brand-300" /> Current stage</span>
          </p>
        </section>

        <section className="card overflow-hidden" aria-label="Activity timeline">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="section-title">Activity timeline</h2>
            <span className="text-xs text-slate-500">{data ? `${data.events.length} event(s) · IST` : ""}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Date &amp; time</th>
                  <th className="px-4 py-2.5">Activity</th>
                  <th className="px-4 py-2.5">Performed by</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.events.map((e) => (
                  <tr
                    key={e.id}
                    className={perms.viewAudit ? "cursor-pointer hover:bg-slate-50" : undefined}
                    onClick={perms.viewAudit ? () => setEventId(e.id) : undefined}
                  >
                    <td className="table-cell font-mono text-xs tabular-nums">{formatIst(e.occurredAt)}</td>
                    <td className="table-cell max-w-[360px] whitespace-normal text-xs">
                      <span className="font-medium text-slate-800">{e.description}</span>
                      {e.remarks ? <span className="block italic text-slate-500">“{e.remarks}”</span> : null}
                      <span className="block font-mono text-[10px] text-slate-400">{e.eventType} · {e.transactionId}</span>
                    </td>
                    <td className="table-cell text-xs">
                      {e.actorName ?? <span className="text-slate-400">System / public form</span>}
                      {e.actorRole ? <span className="block text-[11px] text-slate-400">{e.actorRole}</span> : null}
                    </td>
                    <td className="table-cell">
                      <ResultBadge result={e.result} />
                    </td>
                  </tr>
                ))}
                {data && !data.events.length ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-500">
                      No tracked activity yet. Steps completed before tracking began are shown in the diagram from the stored record.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <Dialog open={node != null} onOpenChange={(o) => !o && setNode(null)}>
        <DialogContent title={node?.label} description={node ? `Status: ${node.status.replace(/_/g, " ").toLowerCase()}` : undefined}>
          {node ? (
            <div className="space-y-3 text-sm">
              <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-xs">
                <dt className="text-slate-500">Responsible</dt>
                <dd className="font-medium">{node.by ?? "—"}{node.byRole ? ` (${node.byRole})` : ""}</dd>
                <dt className="text-slate-500">Date &amp; time</dt>
                <dd className="font-medium">{node.at ? `${formatIst(node.at, true)} IST` : "—"}</dd>
                <dt className="text-slate-500">Source</dt>
                <dd>{node.source === "audit" ? "Audit event" : node.source === "record" ? "Stored record (before tracking)" : "Not reached yet"}</dd>
                {node.transactionId ? (
                  <>
                    <dt className="text-slate-500">Transaction</dt>
                    <dd className="font-mono text-[11px]">{node.transactionId}</dd>
                  </>
                ) : null}
              </dl>
              {node.description ? <p className="text-slate-700">{node.description}</p> : null}
              {node.remarks ? <p className="rounded-md bg-slate-50 p-2 italic text-slate-700">“{node.remarks}”</p> : null}
              {node.events.length ? (
                <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
                  {node.events.map((ev) => (
                    <li key={ev.id}>
                      <button
                        type="button"
                        disabled={!perms.viewAudit}
                        onClick={() => {
                          setNode(null);
                          setEventId(ev.id);
                        }}
                        className="w-full px-3 py-2 text-left text-xs enabled:hover:bg-slate-50"
                      >
                        <span className="font-mono text-slate-500">{formatIst(ev.at)}</span> · <span className="font-medium">{ev.description}</span>
                        {ev.by ? <span className="text-slate-500"> · {ev.by}</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={pending != null} onOpenChange={(o) => !o && !busy && setPending(null)}>
        <DialogContent title={pending?.label} description={`${String(p.fullName ?? "")} ${p.employeeCode ? `(${String(p.employeeCode)})` : ""}`}>
          <label className="field-label" htmlFor="lc-remarks">
            Remarks {pending?.remarks === "required" ? <span className="text-red-600">*</span> : <span className="text-slate-400">(optional)</span>}
          </label>
          <Textarea id="lc-remarks" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={1000} />
          <p className="field-hint">This action, your name, the exact time and your remarks are permanently recorded.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant={pending?.variant === "danger" ? "danger" : "primary"} onClick={run} loading={busy}>
              Confirm
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <EventDrawer eventId={eventId} onClose={() => setEventId(null)} onOpenEvent={setEventId} />
    </div>
  );
}
