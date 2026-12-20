"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Clock, FileSpreadsheet, LogOut, UserCog } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmploymentStatusChip } from "@/components/employees/employment-status-chip";
import { ScanTable, StatusDialog } from "./attendance-dashboard";
import {
  CountCard,
  EmployeeAvatar,
  ErrorBanner,
  RangeFilter,
  Skeleton,
  WorkingBadge,
  apiSend,
  buildQuery,
  dateTimeSec,
  day,
  download,
  minutesLabel,
  rangeQuery,
  rangeValid,
  time,
  useLiveData,
  type RangeState,
  type ScanRow,
  type TrackingRow,
} from "./shared";

type Detail = {
  employee: TrackingRow;
  range: { from: string; to: string };
  stats: { daysPresent: number; daysInRange: number; minutesWorked: number; refusedScans: number };
  attendance: {
    id: number;
    date: string;
    status: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    storeCode: string | null;
    checkOutStoreCode: string | null;
    closedBy: string | null;
    remarks: string | null;
    minutes: number | null;
  }[];
  scans: ScanRow[];
  statusHistory: {
    id: number;
    fromStatus: string | null;
    toStatus: string | null;
    fromStore: string | null;
    toStore: string | null;
    source: string;
    reason: string | null;
    changedBy: string | null;
    createdAt: string | null;
  }[];
};

export function EmployeeAttendanceDetail({ employeeId, canEdit, canExport }: { employeeId: number; canEdit: boolean; canExport: boolean }) {
  const [range, setRange] = useState<RangeState>({ preset: "last30", from: "", to: "" });
  const [tab, setTab] = useState<"attendance" | "scans" | "status">("attendance");
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState<Detail["attendance"][number] | null>(null);
  const url = rangeValid(range) ? `/api/attendance/employees/${employeeId}${buildQuery(rangeQuery(range))}` : null;
  const { data, error, loading, reload } = useLiveData<Detail>(url);

  if (error) return <ErrorBanner message={error} onRetry={reload} />;
  if (!data) return loading ? <Skeleton className="h-96 w-full" /> : null;
  const e = data.employee;

  return (
    <div className="space-y-4">
      <Link href="/dashboard/attendance?tab=employees" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> Attendance &amp; live status
      </Link>

      <div className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
        <EmployeeAvatar employee={e} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-slate-900">{e.fullName}</h1>
          <p className="font-mono text-sm text-slate-600">{e.employeeCode}</p>
          <p className="mt-1 text-sm text-slate-600">
            {[e.designation, e.department, e.section].filter(Boolean).join(" · ") || "—"} · Store {e.storeCode ? `${e.storeCode} – ${e.storeName}` : "not assigned"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <EmploymentStatusChip statusCode={e.statusCode} workingStatus={e.workingStatus} prominent />
            <WorkingBadge status={e.workingStatus} />
            <Badge tone={e.qrActive ? "green" : "amber"}>{e.qrActive ? "ID card QR active" : "No active ID card QR"}</Badge>
            {e.today ? (
              <span className="font-mono text-xs tabular-nums text-slate-600">
                Today: in {time(e.today.checkInAt)} · out {time(e.today.checkOutAt)}
              </span>
            ) : null}
            {e.lastScan ? <span className="text-xs text-slate-500">Last scan {dateTimeSec(e.lastScan.scannedAt)}</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <UserCog className="h-3.5 w-3.5" /> Change status
            </Button>
          ) : null}
          {canExport ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                download(`/api/attendance/reports${buildQuery({ type: "employee", format: "xlsx", ...rangeQuery(range), employeeId })}`).catch((err) =>
                  toast.error(err instanceof Error ? err.message : "Download failed"),
                )
              }
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Scan history
            </Button>
          ) : null}
          <Link href={`/dashboard/employees/${employeeId}`} className={buttonClass({ variant: "ghost", size: "sm" })}>
            Full profile
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <RangeFilter value={range} onChange={setRange} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CountCard label="Days present" value={`${data.stats.daysPresent} / ${data.stats.daysInRange}`} tone="green" />
        <CountCard label="Time worked (closed days)" value={minutesLabel(data.stats.minutesWorked)} tone="blue" />
        <CountCard label="Scans in period" value={data.scans.length} />
        <CountCard label="Refused scans" value={data.stats.refusedScans} tone="red" />
      </div>

      <div className="card overflow-hidden">
        <div className="flex gap-1 border-b border-slate-100 px-3 py-2" role="tablist">
          {(
            [
              ["attendance", "Date-wise attendance"],
              ["scans", "Scan history"],
              ["status", "Status history"],
            ] as const
          ).map(([t, label]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={tab === t ? "rounded-md bg-slate-100 px-3 py-1.5 text-sm font-medium text-slate-900" : "rounded-md px-3 py-1.5 text-sm text-slate-600 hover:text-slate-900"}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "attendance" ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Date</th>
                  <th className="px-3 py-2 text-left font-medium">Store</th>
                  <th className="px-3 py-2 text-left font-medium">Check-in</th>
                  <th className="px-3 py-2 text-left font-medium">Check-out</th>
                  <th className="px-3 py-2 text-left font-medium">Hours</th>
                  <th className="px-3 py-2 text-left font-medium">Notes</th>
                  {canEdit ? <th className="px-3 py-2" /> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.attendance.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2">{day(a.date)}</td>
                    <td className="px-3 py-2">{a.storeCode ?? "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs tabular-nums">{time(a.checkInAt)}</td>
                    <td className="px-3 py-2 font-mono text-xs tabular-nums">{a.status === "CHECKED_IN" ? <Badge tone="green">Working</Badge> : time(a.checkOutAt)}</td>
                    <td className="px-3 py-2 tabular-nums">{minutesLabel(a.minutes)}</td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {a.closedBy === "ADMIN" ? "Closed by admin. " : a.closedBy === "STATUS_CHANGE" ? "Closed by status change. " : ""}
                      {a.remarks ?? ""}
                    </td>
                    {canEdit ? (
                      <td className="px-3 py-2 text-right">
                        {a.status === "CHECKED_IN" ? (
                          <Button variant="ghost" size="sm" onClick={() => setClosing(a)}>
                            <LogOut className="h-3.5 w-3.5" /> Close check-in
                          </Button>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
                {!data.attendance.length ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                      No attendance in this period.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        ) : null}
        {tab === "scans" ? <ScanTable rows={data.scans} /> : null}
        {tab === "status" ? (
          <ul className="divide-y divide-slate-100">
            {data.statusHistory.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                <span className="font-mono text-xs tabular-nums text-slate-500">{dateTimeSec(h.createdAt)}</span>
                <span className="font-medium text-slate-900">
                  {h.source === "TRANSFER" ? `Store ${h.fromStore ?? "—"} → ${h.toStore ?? "—"}` : `${h.fromStatus ?? "—"} → ${h.toStatus ?? "—"}`}
                </span>
                <span className="text-xs text-slate-500">by {h.changedBy ?? "system"}</span>
                {h.reason ? <span className="w-full text-xs text-slate-600">{h.reason}</span> : null}
              </li>
            ))}
            {!data.statusHistory.length ? <li className="px-4 py-10 text-center text-sm text-slate-500">No status changes recorded.</li> : null}
          </ul>
        ) : null}
      </div>

      {editing ? <StatusDialog employee={e} onClose={() => setEditing(false)} onDone={reload} /> : null}
      {closing ? <CloseDialog record={closing} onClose={() => setClosing(null)} onDone={reload} /> : null}
    </div>
  );
}

function CloseDialog({ record, onClose, onDone }: { record: { id: number; date: string; checkInAt: string | null }; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [at, setAt] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent title="Close open check-in" description={`${day(record.date)} · checked in at ${time(record.checkInAt)}`}>
        <form
          className="space-y-4"
          onSubmit={async (ev) => {
            ev.preventDefault();
            setSaving(true);
            try {
              const checkOutAt = at ? new Date(`${record.date}T${at}:00+05:30`).toISOString() : null;
              await apiSend(`/api/attendance/records/${record.id}/check-out`, "POST", { reason: reason.trim(), checkOutAt });
              toast.success("Check-in closed");
              onDone();
              onClose();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not close the check-in");
            } finally {
              setSaving(false);
            }
          }}
        >
          <label className="block">
            <span className="field-label">Check-out time (IST, leave empty for now)</span>
            <span className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-slate-400" />
              <Input type="time" value={at} onChange={(ev) => setAt(ev.target.value)} className="w-36" />
            </span>
          </label>
          <label className="block">
            <span className="field-label">Reason (required)</span>
            <Textarea value={reason} onChange={(ev) => setReason(ev.target.value)} rows={3} maxLength={255} required minLength={3} />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Close check-in
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
