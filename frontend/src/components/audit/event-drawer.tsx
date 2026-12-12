"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { formatIst } from "@/lib/audit-client";
import { ResultBadge } from "./result-badge";

type Detail = {
  event: Record<string, unknown> & {
    id: number;
    eventType: string;
    description: string;
    occurredAt: string;
    result: string;
    previousData: unknown;
    updatedData: unknown;
  };
  metadata: Record<string, unknown>;
  locations: Record<string, unknown>[];
  export: Record<string, unknown> | null;
  import: Record<string, unknown> | null;
  related: { id: number; eventType: string; description: string; occurredAt: string; result: string }[];
};

const LABELS: [string, string][] = [
  ["transactionId", "Transaction ID"],
  ["category", "Category"],
  ["actorName", "Performed by"],
  ["actorRole", "Role"],
  ["actorPermissions", "Authorised by permission"],
  ["employeeCode", "Employee ID"],
  ["employeeName", "Employee"],
  ["locationCode", "Employee location"],
  ["registrationId", "Registration #"],
  ["entity", "Entity"],
  ["entityId", "Entity ID"],
  ["ip", "IP address"],
  ["deviceType", "Device"],
  ["browser", "Browser"],
  ["os", "Operating system"],
  ["httpMethod", "Method"],
  ["requestPath", "Endpoint"],
  ["locationCaptureStatus", "Location capture"],
  ["remarks", "Remarks"],
  ["eventUid", "Event UID"],
  ["hash", "Chain hash"],
];

function Json({ value }: { value: unknown }) {
  if (value == null || (typeof value === "object" && Object.keys(value as object).length === 0)) return <span className="text-slate-400">—</span>;
  return <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md bg-slate-50 p-2 text-[11px] text-slate-700">{JSON.stringify(value, null, 2)}</pre>;
}

/** Side drawer with the full record of one audit event. */
export function EventDrawer({ eventId, onClose, onOpenEvent }: { eventId: number | null; onClose: () => void; onOpenEvent?: (id: number) => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!eventId) return;
    let active = true;
    setDetail(null);
    setError(null);
    fetch(`/api/audit/events/${eventId}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? "Could not load the event");
        if (active) setDetail(body);
      })
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [eventId]);

  return (
    <Dialog open={eventId != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={detail ? detail.event.eventType.replace(/_/g, " ") : "Audit event"}
        description={detail ? `${formatIst(detail.event.occurredAt, true)} IST` : undefined}
        className="left-auto right-0 top-0 h-full max-h-screen w-full max-w-xl translate-x-0 translate-y-0 rounded-none sm:rounded-l-xl"
      >
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {!detail && !error ? (
          <div className="space-y-2" aria-busy>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-5 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : null}
        {detail ? (
          <div className="space-y-5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <p className="text-slate-800">{detail.event.description}</p>
              <ResultBadge result={detail.event.result} />
            </div>
            <dl className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-3 gap-y-1.5 text-xs">
              {LABELS.filter(([k]) => detail.event[k] != null && detail.event[k] !== "").map(([k, label]) => (
                <div key={k} className="contents">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="break-all font-medium text-slate-800">{String(detail.event[k])}</dd>
                </div>
              ))}
            </dl>
            <section>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Previous value</h3>
              <Json value={detail.event.previousData} />
            </section>
            <section>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Updated value</h3>
              <Json value={detail.event.updatedData} />
            </section>
            {Object.keys(detail.metadata).length ? (
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Details</h3>
                <Json value={detail.metadata} />
              </section>
            ) : null}
            {detail.export ? (
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Export</h3>
                <Json value={detail.export} />
              </section>
            ) : null}
            {detail.import ? (
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Import</h3>
                <Json value={detail.import} />
              </section>
            ) : null}
            {detail.locations.length ? (
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Location</h3>
                <Json value={detail.locations} />
              </section>
            ) : null}
            {detail.related.length ? (
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Same transaction</h3>
                <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
                  {detail.related.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => onOpenEvent?.(r.id)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50"
                      >
                        <span>
                          <span className="font-mono text-[11px] text-slate-500">{formatIst(r.occurredAt, true)}</span>{" "}
                          <span className="font-medium text-slate-800">{r.eventType}</span>
                        </span>
                        <ResultBadge result={r.result} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
