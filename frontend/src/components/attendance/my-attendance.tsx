"use client";

import { useState } from "react";
import { WORKING_STATUS_LABEL, type WorkingStatus } from "@bsc/backend/lib/attendance/constants";
import { ErrorBanner, RangeFilter, Skeleton, WorkingBadge, buildQuery, day, rangeQuery, rangeValid, time, useLiveData, type RangeState } from "./shared";

type Mine = {
  employee: { id: number; employeeCode: string; fullName: string; storeCode: string | null; storeName: string | null; statusCode: string };
  workingStatus: WorkingStatus;
  attendance: { date: string; status: string; checkInAt: string | null; checkOutAt: string | null; storeCode: string | null }[];
};

/** Read-only: an employee sees only their own status and attendance. */
export function MyAttendance() {
  const [range, setRange] = useState<RangeState>({ preset: "last30", from: "", to: "" });
  const { data, error, loading } = useLiveData<Mine>(rangeValid(range) ? `/api/attendance/me${buildQuery(rangeQuery(range))}` : null);
  if (error) return <ErrorBanner message={error} />;
  if (!data) return loading ? <Skeleton className="h-64 w-full" /> : null;
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <div>
          <p className="text-base font-semibold text-slate-900">{data.employee.fullName}</p>
          <p className="font-mono text-xs text-slate-500">
            {data.employee.employeeCode} · {data.employee.storeCode ? `${data.employee.storeCode} – ${data.employee.storeName}` : "No store assigned"}
          </p>
        </div>
        <div className="ml-auto text-right">
          <WorkingBadge status={data.workingStatus} />
          <p className="mt-1 text-xs text-slate-500">{WORKING_STATUS_LABEL[data.workingStatus]}</p>
        </div>
      </div>
      <RangeFilter value={range} onChange={setRange} />
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2 text-left font-medium">Date</th>
              <th className="px-3 py-2 text-left font-medium">Store</th>
              <th className="px-3 py-2 text-left font-medium">Check-in</th>
              <th className="px-3 py-2 text-left font-medium">Check-out</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono text-xs tabular-nums">
            {data.attendance.map((a) => (
              <tr key={a.date}>
                <td className="px-4 py-2 font-sans text-sm">{day(a.date)}</td>
                <td className="px-3 py-2">{a.storeCode ?? "—"}</td>
                <td className="px-3 py-2">{time(a.checkInAt)}</td>
                <td className="px-3 py-2">{a.status === "CHECKED_IN" ? "Working" : time(a.checkOutAt)}</td>
              </tr>
            ))}
            {!data.attendance.length ? (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center font-sans text-sm text-slate-500">
                  No attendance recorded in this period.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">If something here is wrong, contact HR. Attendance and employment status can only be changed by HR or Admin.</p>
    </div>
  );
}
