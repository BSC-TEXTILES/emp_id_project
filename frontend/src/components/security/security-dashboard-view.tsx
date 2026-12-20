"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  Building2,
  CheckCircle2,
  DoorOpen,
  Layers,
  LogIn,
  LogOut,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { QR_MODULES, QR_MODULE_LABEL, type QrModule } from "@bsc/backend/lib/attendance/constants";
import { buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmploymentStatusChip } from "@/components/employees/employment-status-chip";
import {
  CountCard,
  ErrorBanner,
  RangeFilter,
  Skeleton,
  StoreSelect,
  buildQuery,
  dateTimeSec,
  rangeQuery,
  rangeValid,
  selectClass,
  useLiveData,
  type RangeState,
  type Store,
} from "@/components/attendance/shared";

type GuardAuditRow = {
  id: number;
  transactionUid: string;
  module: string;
  purpose: string;
  failureReason: string | null;
  scannedAt: string | null;
  scanDate: string;
  method: string;
  scanType: "ENTRY" | "EXIT" | "VERIFY";
  verificationStatus: "SUCCESS" | "FAILED";
  result: string;
  message: string | null;
  employeeId: number | null;
  employeeCode: string | null;
  employeeName: string | null;
  employeeStatusCode: string | null;
  scannedById: number | null;
  scannedByName: string | null;
  sessionId: string | null;
  scanStoreCode: string | null;
  scanStoreName: string | null;
  locationStatus: string;
  geo: { latitude: number; longitude: number; accuracy: number | null } | null;
  device: string | null;
  ip: string | null;
  photoUrl: string | null;
};

type DashboardResponse = {
  range: { preset: string; from: string; to: string };
  today: string;
  counts: {
    totalRegistered: number;
    totalActive: number;
    currentlyInside: number;
    enteredCount: number;
    exitedCount: number;
    totalScans: number;
    successfulScans: number;
    failedScans: number;
    unauthorizedAttempts: number;
    suspendedDetected: number;
    terminatedDetected: number;
  };
  byGuard: {
    guardId: number;
    guardName: string;
    guardRole: string | null;
    totalScans: number;
    successfulScans: number;
    failedScans: number;
    entries: number;
    exits: number;
    lastScannedAt: string | null;
  }[];
  byLocation: {
    locationId: number | null;
    storeCode: string;
    storeName: string;
    totalScans: number;
    successfulScans: number;
    failedScans: number;
    entries: number;
    exits: number;
  }[];
  byModule: {
    module: string;
    totalScans: number;
    successfulScans: number;
    failedScans: number;
  }[];
  recentScans: GuardAuditRow[];
  stores: Store[];
  guards: { id: number; name: string; roleCode: string }[];
  duplicateScanIntervalSeconds: number;
  searchMeta: { matchedBy: string; ambiguous: boolean; message: string | null };
};

export function SecurityDashboardView({ canScan }: { canScan: boolean }) {
  const [range, setRange] = useState<RangeState>({ preset: "today", from: "", to: "" });
  const [locationId, setLocationId] = useState<number | null>(null);
  const [guardId, setGuardId] = useState<number | null>(null);
  const [scanModule, setScanModule] = useState<QrModule | "ALL">("ALL");
  const [scanType, setScanType] = useState<"ALL" | "ENTRY" | "EXIT" | "VERIFY">("ALL");
  const [verStatus, setVerStatus] = useState<"ALL" | "SUCCESS" | "FAILED">("ALL");
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");

  const url = rangeValid(range)
    ? `/api/security/dashboard${buildQuery({
        ...rangeQuery(range),
        locationId,
        guardId,
        module: scanModule,
        scanType,
        verificationStatus: verStatus,
        q: q || null,
      })}`
    : null;
  const { data, error, reload } = useLiveData<DashboardResponse>(url);

  return (
    <div className="space-y-5">
      {/* Action & Filter Bar */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <RangeFilter value={range} onChange={setRange} />
          {data ? (
            <StoreSelect stores={data.stores} value={locationId} onChange={setLocationId} allLabel="All stores" />
          ) : null}
          {data ? (
            <select
              aria-label="Filter by security guard or user"
              value={guardId ?? ""}
              onChange={(e) => setGuardId(e.target.value ? Number(e.target.value) : null)}
              className={selectClass}
            >
              <option value="">All users / guards</option>
              {data.guards.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.roleCode.replace(/_/g, " ")})
                </option>
              ))}
            </select>
          ) : null}
          <select
            aria-label="Filter by module"
            value={scanModule}
            onChange={(e) => setScanModule(e.target.value as QrModule | "ALL")}
            className={selectClass}
          >
            <option value="ALL">All modules</option>
            {QR_MODULES.map((m) => (
              <option key={m} value={m}>
                {QR_MODULE_LABEL[m]}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by entry/exit type"
            value={scanType}
            onChange={(e) => setScanType(e.target.value as "ALL" | "ENTRY" | "EXIT" | "VERIFY")}
            className={selectClass}
          >
            <option value="ALL">All scan types</option>
            <option value="ENTRY">Entry only</option>
            <option value="EXIT">Exit only</option>
            <option value="VERIFY">Verify only</option>
          </select>
          <select
            aria-label="Filter by verification result"
            value={verStatus}
            onChange={(e) => setVerStatus(e.target.value as "ALL" | "SUCCESS" | "FAILED")}
            className={selectClass}
          >
            <option value="ALL">All results</option>
            <option value="SUCCESS">Success only</option>
            <option value="FAILED">Failed / Alert only</option>
          </select>
          <form
            className="flex flex-1 items-center gap-2 sm:min-w-[240px]"
            onSubmit={(e) => {
              e.preventDefault();
              setQ(qInput.trim());
            }}
          >
            <Input
              aria-label="Exact employee ID, name, or mobile"
              placeholder="Exact Employee ID, name, or mobile"
              value={qInput}
              onChange={(e) => {
                setQInput(e.target.value);
                if (!e.target.value.trim()) setQ("");
              }}
              className="h-9 flex-1"
            />
            <button type="submit" className={buttonClass({ size: "sm", variant: "outline" })}>
              Filter
            </button>
          </form>
          {canScan ? (
            <div className="ml-auto flex flex-wrap gap-2">
              <Link href="/dashboard/attendance/scan" className={buttonClass({ size: "sm" })}>
                <ScanLine className="h-3.5 w-3.5" /> Open QR Scanner
              </Link>
              <Link href="/dashboard/security/verify" className={buttonClass({ size: "sm", variant: "outline" })}>
                <ShieldCheck className="h-3.5 w-3.5" /> Verify Employee
              </Link>
            </div>
          ) : null}
        </div>
        {q && data?.searchMeta.message ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <strong>Exact Search:</strong> {data.searchMeta.message}
          </div>
        ) : null}
      </div>

      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {!data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          {/* Headline Monitoring Metrics */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <CountCard label="Total Registered Employees" value={data.counts.totalRegistered} tone="slate" hint="In scope" />
            <CountCard label="Total Active Employees" value={data.counts.totalActive} tone="green" hint="Authorized status" />
            <CountCard label="Currently Inside" value={data.counts.currentlyInside} tone="blue" hint={`Live as of ${data.today}`} />
            <CountCard label="Entry Transactions" value={data.counts.enteredCount} tone="green" hint={`${data.range.from} → ${data.range.to}`} />
            <CountCard label="Exit Transactions" value={data.counts.exitedCount} tone="blue" hint={`${data.range.from} → ${data.range.to}`} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <CountCard label="Total Scans" value={data.counts.totalScans} tone="slate" hint="Single-QR ledger" />
            <CountCard label="Successful Scans" value={data.counts.successfulScans} tone="green" hint="Verified & authorized" />
            <CountCard label="Failed Scans" value={data.counts.failedScans} tone="red" hint="Invalid / refused" />
            <CountCard label="Unauthorized Attempts" value={data.counts.unauthorizedAttempts} tone="amber" hint="Role / scope denied" />
            <CountCard
              label="Suspended / Terminated"
              value={data.counts.suspendedDetected + data.counts.terminatedDetected}
              tone="red"
              hint={`${data.counts.suspendedDetected} susp · ${data.counts.terminatedDetected} term`}
            />
          </div>

          {/* Real-Time Guard, Location & Module Activity Breakdowns */}
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Module-wise activity */}
            <div className="card overflow-hidden">
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                <Layers className="h-4 w-4 text-brand-700" />
                <h2 className="text-sm font-semibold text-slate-900">Module-Wise Activity</h2>
              </div>
              {data.byModule.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-slate-500">No module scans in range.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs">
                  {data.byModule.map((m) => (
                    <li key={m.module} className="flex items-center justify-between px-4 py-2.5">
                      <span className="font-medium text-slate-800">
                        {QR_MODULE_LABEL[m.module as QrModule] ?? m.module.replace(/_/g, " ")}
                      </span>
                      <span className="tabular-nums text-slate-600">
                        <strong className="text-slate-900">{m.totalScans}</strong>{" "}
                        <span className="text-emerald-700">({m.successfulScans} ok)</span>
                        {m.failedScans > 0 ? <span className="ml-1 text-red-600">· {m.failedScans} err</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Location-wise activity */}
            <div className="card overflow-hidden">
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                <Building2 className="h-4 w-4 text-brand-700" />
                <h2 className="text-sm font-semibold text-slate-900">Location-Wise Activity</h2>
              </div>
              {data.byLocation.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-slate-500">No location scans in range.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs">
                  {data.byLocation.map((loc) => (
                    <li key={`${loc.locationId}-${loc.storeCode}`} className="flex items-center justify-between px-4 py-2.5">
                      <div>
                        <span className="font-semibold text-slate-900">{loc.storeCode}</span>{" "}
                        <span className="text-slate-500">{loc.storeName}</span>
                      </div>
                      <span className="tabular-nums text-slate-600">
                        <strong className="text-slate-900">{loc.totalScans}</strong> · {loc.entries} in / {loc.exits} out
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Security Guard / User activity */}
            <div className="card overflow-hidden">
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                <UserCheck className="h-4 w-4 text-brand-700" />
                <h2 className="text-sm font-semibold text-slate-900">Guard / User Activity</h2>
              </div>
              {data.byGuard.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-slate-500">No operator scans in range.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs">
                  {data.byGuard.map((g) => (
                    <li key={g.guardId} className="flex items-center justify-between px-4 py-2.5">
                      <div>
                        <p className="font-medium text-slate-900">{g.guardName}</p>
                        <p className="text-[11px] text-slate-400">
                          #{g.guardId} {g.guardRole ? `· ${g.guardRole.replace(/_/g, " ")}` : ""}
                        </p>
                      </div>
                      <div className="text-right tabular-nums text-slate-600">
                        <p>
                          <strong className="text-slate-900">{g.totalScans}</strong> scans
                        </p>
                        <p className="text-[11px]">
                          {g.entries} in · {g.exits} out
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Quick Links */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              One Employee = One QR · Duplicate interval: <strong className="text-slate-800">{data.duplicateScanIntervalSeconds}s</strong>
            </span>
            <div className="flex flex-wrap gap-3">
              <Link href="/dashboard/security/entry-exit" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
                <DoorOpen className="h-3.5 w-3.5" /> Entry &amp; Exit Tracking
              </Link>
              <Link href="/dashboard/security/history" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
                <Users className="h-3.5 w-3.5" /> Complete Scan History
              </Link>
            </div>
          </div>

          {/* Latest Scanning Activities */}
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Latest Scanning Activities</h2>
              <span className="text-xs text-slate-500">Showing latest {data.recentScans.length} transaction(s)</span>
            </div>
            {data.recentScans.length === 0 ? (
              <div className="px-4 py-12 text-center text-sm text-slate-500">
                No scan activities match the selected filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1100px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Transaction ID</th>
                      <th className="px-3 py-2.5">Module / Purpose</th>
                      <th className="px-3 py-2.5">Employee</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5">Result</th>
                      <th className="px-3 py-2.5">Gate / Store</th>
                      <th className="px-3 py-2.5">Guard / User</th>
                      <th className="px-3 py-2.5">Scan Time (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recentScans.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-700">{r.transactionUid}</td>
                        <td className="px-3 py-2.5 text-xs">
                          <p className="font-semibold text-slate-800">
                            {QR_MODULE_LABEL[r.module as QrModule] ?? r.module}
                          </p>
                          <p className="font-mono text-[11px] text-slate-400">{r.purpose}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          {r.employeeName ? (
                            <div className="flex items-center gap-2">
                              {r.photoUrl ? (
                                <img src={r.photoUrl} alt="" className="h-8 w-8 rounded-full object-cover object-top ring-1 ring-slate-200" />
                              ) : null}
                              <div>
                                <p className="font-medium text-slate-900">{r.employeeName}</p>
                                <p className="font-mono text-xs text-slate-500">{r.employeeCode}</p>
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Unknown / Unauthorized</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {r.employeeStatusCode ? <EmploymentStatusChip statusCode={r.employeeStatusCode} /> : <Badge tone="red">N/A</Badge>}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                            {r.scanType === "ENTRY" ? (
                              <LogIn className="h-3.5 w-3.5 text-emerald-600" />
                            ) : r.scanType === "EXIT" ? (
                              <LogOut className="h-3.5 w-3.5 text-brand-600" />
                            ) : (
                              <ShieldAlert className="h-3.5 w-3.5 text-slate-500" />
                            )}
                            {r.scanType}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          {r.verificationStatus === "SUCCESS" ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> SUCCESS
                            </span>
                          ) : (
                            <div>
                              <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                                {r.employeeStatusCode === "SUSPENDED" || r.employeeStatusCode === "TERMINATED" ? (
                                  <AlertOctagon className="h-3.5 w-3.5" />
                                ) : (
                                  <XCircle className="h-3.5 w-3.5" />
                                )}
                                FAILED
                              </span>
                              {r.failureReason ? <p className="mt-0.5 max-w-[200px] truncate text-[11px] text-red-600" title={r.failureReason}>{r.failureReason}</p> : null}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-700">
                          {r.scanStoreCode ? `${r.scanStoreCode} – ${r.scanStoreName}` : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-700">
                          <p className="font-medium">{r.scannedByName ?? "—"}</p>
                          {r.scannedById ? <p className="font-mono text-[11px] text-slate-400">#{r.scannedById}</p> : null}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-600">
                          {dateTimeSec(r.scannedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
