"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { formatIst } from "@/lib/audit-client";
import { useLiveAudit } from "./use-live-audit";

type Row = {
  kind: "EMPLOYEE" | "REGISTRATION";
  id: number;
  code: string;
  fullName: string;
  locationCode: string | null;
  status: string;
  updatedAt: string;
  lastStep: string | null;
  lastStepStatus: string | null;
  lastStepAt: string | null;
  completed: boolean;
};

const STEPS: [string, string][] = [
  ["REGISTRATION_INITIATED", "Registration initiated"],
  ["DETAILS_SUBMITTED", "Details submitted"],
  ["HR_VERIFICATION", "HR verification"],
  ["CORRECTION_REQUIRED", "Correction required"],
  ["DETAILS_UPDATED", "Details updated"],
  ["RESUBMITTED", "Resubmitted"],
  ["HR_APPROVAL", "HR approval"],
  ["MANAGEMENT_APPROVAL", "Management approval"],
  ["ID_CARD_GENERATION", "ID card generation"],
  ["QR_CODE_GENERATION", "QR code generation"],
  ["ID_CARD_PREVIEW", "ID card preview"],
  ["ID_CARD_DOWNLOAD_PRINT", "Download / print"],
  ["ID_CARD_ISSUED", "ID card issued"],
];
const stepLabel = Object.fromEntries(STEPS);
const tone = (s: string | null): BadgeTone => (s === "DONE" ? "green" : s === "REJECTED" ? "red" : s ? "amber" : "slate");

export function LifecycleList({ locations }: { locations: { id: number; code: string; name: string }[] }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState({ q: "", locationId: "", stage: "" });
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(() => {
    const sp = new URLSearchParams({ page: String(page) });
    if (applied.q) sp.set("q", applied.q);
    if (applied.locationId) sp.set("locationId", applied.locationId);
    if (applied.stage) sp.set("stage", applied.stage);
    fetch(`/api/audit/subjects?${sp}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Could not load"))))
      .then((body) => {
        setRows(body.rows);
        setHasMore(body.hasMore);
      })
      .catch(() => setRows([]));
  }, [applied, page]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveAudit(load, (e) => e.payload?.employeeId != null || e.payload?.registrationId != null, 1200);

  return (
    <div className="space-y-4">
      <form
        className="card flex flex-wrap gap-2 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied((a) => ({ ...a, q: q.trim() }));
        }}
      >
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Employee ID, reference or name" className="pl-9" />
        </div>
        <Select value={applied.locationId} onChange={(e) => { setPage(1); setApplied((a) => ({ ...a, locationId: e.target.value })); }} className="w-44" aria-label="Location">
          <option value="">All locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>{l.code} – {l.name}</option>
          ))}
        </Select>
        <Select value={applied.stage} onChange={(e) => { setPage(1); setApplied((a) => ({ ...a, stage: e.target.value })); }} className="w-52" aria-label="Latest stage">
          <option value="">Any latest stage</option>
          <option value="COMPLETED">Lifecycle completed</option>
          <option value="IN_PROGRESS">Lifecycle not completed</option>
          {STEPS.map(([k, l]) => (
            <option key={k} value={k}>{l}</option>
          ))}
        </Select>
        <Button type="submit">Search</Button>
      </form>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="table-head">
              <tr>
                <th className="px-4 py-3">Employee / registration</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Record status</th>
                <th className="px-4 py-3">Latest tracked stage</th>
                <th className="px-4 py-3">When (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!rows
                ? Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i}>
                      {Array.from({ length: 5 }).map((__, j) => (
                        <td key={j} className="px-4 py-3"><div className="h-4 animate-pulse rounded bg-slate-100" /></td>
                      ))}
                    </tr>
                  ))
                : rows.map((r) => (
                    <tr key={`${r.kind}-${r.id}`} className="hover:bg-slate-50">
                      <td className="table-cell">
                        <Link href={`/dashboard/lifecycle/${r.kind === "EMPLOYEE" ? "e" : "r"}-${r.id}`} className="font-medium text-brand-700 hover:underline">
                          {r.fullName}
                        </Link>
                        <span className="block font-mono text-[11px] text-slate-500">
                          {r.kind === "EMPLOYEE" ? r.code : `Registration ${r.code}`}
                        </span>
                      </td>
                      <td className="table-cell text-xs">{r.locationCode ?? "—"}</td>
                      <td className="table-cell"><Badge tone={r.status === "REJECTED" ? "red" : r.status === "ACTIVE" || r.status === "APPROVED" ? "green" : "amber"}>{r.status.replace(/_/g, " ")}</Badge></td>
                      <td className="table-cell">
                        {r.completed ? (
                          <>
                            <Badge tone="green">Completed</Badge>
                            {r.lastStep && r.lastStep !== "ID_CARD_ISSUED" ? <span className="mt-0.5 block text-[11px] text-slate-500">Latest: {stepLabel[r.lastStep] ?? r.lastStep}</span> : null}
                          </>
                        ) : r.lastStep ? (
                          <Badge tone={tone(r.lastStepStatus)}>{stepLabel[r.lastStep] ?? r.lastStep}</Badge>
                        ) : (
                          <span className="text-xs text-slate-400">Not tracked yet</span>
                        )}
                      </td>
                      <td className="table-cell font-mono text-xs">{r.lastStepAt ? formatIst(r.lastStepAt) : "—"}</td>
                    </tr>
                  ))}
              {rows && !rows.length ? (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">No employees or registrations match.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm">
          <span className="text-slate-500">Page {page}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={!hasMore} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
