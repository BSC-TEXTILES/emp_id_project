"use client";

import { CheckCircle2, CircleDashed, CornerDownRight, Loader2, RotateCcw, XCircle, AlertTriangle } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { formatIst } from "@/lib/audit-client";

export type FlowNode = {
  key: string;
  label: string;
  stage: string;
  branch: boolean;
  status: "DONE" | "IN_PROGRESS" | "ACTION_REQUIRED" | "REJECTED" | "PENDING";
  current: boolean;
  source: "audit" | "record" | null;
  at: string | null;
  by: string | null;
  byRole: string | null;
  remarks: string | null;
  description: string | null;
  transactionId: string | null;
  eventCount: number;
  events: { id: number; eventType: string; at: string; by: string | null; status: string | null; description: string }[];
};

export type FlowDiagram = {
  nodes: FlowNode[];
  currentStep: string | null;
  overallStatus: "IN_PROGRESS" | "ACTION_REQUIRED" | "REJECTED" | "COMPLETED";
};

const STYLE: Record<FlowNode["status"], { box: string; dot: string; text: string; label: string; Icon: typeof CheckCircle2 }> = {
  DONE: { box: "border-emerald-200 bg-emerald-50/70", dot: "bg-emerald-600 text-white", text: "text-emerald-800", label: "Completed", Icon: CheckCircle2 },
  REJECTED: { box: "border-red-200 bg-red-50/70", dot: "bg-red-500 text-white", text: "text-red-800", label: "Rejected", Icon: XCircle },
  ACTION_REQUIRED: { box: "border-amber-300 bg-amber-50", dot: "bg-orange-600 text-white", text: "text-amber-900", label: "Action required", Icon: AlertTriangle },
  IN_PROGRESS: { box: "border-amber-200 bg-amber-50/70", dot: "bg-amber-600 text-white", text: "text-amber-900", label: "In progress", Icon: Loader2 },
  PENDING: { box: "border-amber-100 bg-amber-50/30", dot: "bg-amber-100 text-amber-600", text: "text-slate-600", label: "Pending", Icon: CircleDashed },
};

/**
 * Vertical workflow diagram generated from the employee's recorded events.
 * Green = completed, red = rejected, amber = pending / in progress; the
 * current stage is ringed. Clicking a stage opens its details.
 */
export function LifecycleFlow({ diagram, onSelect }: { diagram: FlowDiagram; onSelect?: (node: FlowNode) => void }) {
  const main = diagram.nodes.filter((n) => !n.branch);
  const branch = diagram.nodes.filter((n) => n.branch);

  return (
    <ol className="relative" aria-label="Employee lifecycle workflow">
      {main.map((node, i) => {
        const s = STYLE[node.status];
        const last = i === main.length - 1;
        return (
          <li key={node.key} className="relative pb-3 pl-11">
            {!last ? (
              <span
                aria-hidden
                className={cn("absolute left-[15px] top-8 h-[calc(100%-1.25rem)] w-0.5", node.status === "DONE" ? "bg-emerald-300" : "bg-slate-200")}
              />
            ) : null}
            <span className={cn("absolute left-0 top-1 flex h-8 w-8 items-center justify-center rounded-full shadow-sm", s.dot, node.current && "ring-4 ring-brand-200")}>
              <s.Icon className={cn("h-4 w-4", node.status === "IN_PROGRESS" && "animate-spin [animation-duration:2.5s]")} aria-hidden />
            </span>
            <NodeCard node={node} onSelect={onSelect} />

            {node.key === "HR_VERIFICATION" && branch.length ? (
              <div className="mt-2 space-y-2 border-l-2 border-dashed border-amber-300 pl-4 sm:ml-6">
                <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                  <RotateCcw className="h-3 w-3" aria-hidden /> Correction loop
                </p>
                {branch.map((b) => (
                  <div key={b.key} className="flex items-start gap-2">
                    <CornerDownRight className="mt-3 h-4 w-4 shrink-0 text-amber-400" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <NodeCard node={b} onSelect={onSelect} compact />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function NodeCard({ node, onSelect, compact }: { node: FlowNode; onSelect?: (n: FlowNode) => void; compact?: boolean }) {
  const s = STYLE[node.status];
  return (
    <button
      type="button"
      onClick={() => onSelect?.(node)}
      className={cn(
        "w-full rounded-lg border px-3 text-left transition hover:shadow-raised focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400",
        compact ? "py-2" : "py-2.5",
        s.box,
        node.current && "border-brand-400 shadow-raised ring-1 ring-brand-300",
      )}
      aria-current={node.current ? "step" : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className={cn("text-sm font-semibold uppercase tracking-wide", s.text)}>{node.label}</span>
        <span className="flex items-center gap-1.5">
          {node.current ? <span className="rounded-full bg-brand-700 px-2 py-0.5 text-[10px] font-semibold text-white">Current stage</span> : null}
          <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ring-current/20", s.text)}>{s.label}</span>
        </span>
      </div>
      {node.at || node.by ? (
        <p className="mt-1 text-xs text-slate-600">
          {node.by ? <span className="font-medium text-slate-800">{node.by}</span> : null}
          {node.byRole ? <span className="text-slate-400"> · {node.byRole}</span> : null}
          {node.at ? <span className="tabular-nums"> · {formatIst(node.at)} IST</span> : null}
        </p>
      ) : null}
      {node.remarks ? <p className="mt-1 line-clamp-2 text-xs italic text-slate-600">“{node.remarks}”</p> : null}
      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-400">
        {node.eventCount > 1 ? <span>{node.eventCount} events</span> : null}
        {node.source === "record" ? <span title="No audit event exists for this step; the value comes from the stored record">from stored record (before tracking)</span> : null}
      </div>
    </button>
  );
}
