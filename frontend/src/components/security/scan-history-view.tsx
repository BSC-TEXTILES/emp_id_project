"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, MapPin, XCircle } from "lucide-react";
import { QR_MODULES, QR_MODULE_LABEL, type QrModule } from "@bsc/backend/lib/attendance/constants";
import { EmploymentStatusChip } from "@/components/employees/employment-status-chip";
import { Input } from "@/components/ui/input";
import {
  ErrorBanner,
  Pagination,
  RangeFilter,
  ResultBadge,
  Skeleton,
  StoreSelect,
  apiGet,
  buildQuery,
  dateTimeSec,
  rangeQuery,
  rangeValid,
  selectClass,
  useLiveData,
  type RangeState,
  type Store,
} from "@/components/attendance/shared";

type HistoryRow = {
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
  scannedByRole: string | null;
  sessionId: string | null;
  scanStoreCode: string | null;
  scanStoreName: string | null;
  device: string | null;
  ip: string | null;
  locationStatus: string;
  geo: { latitude: number; longitude: number; accuracy: number | null } | null;
  photoUrl: string | null;
};

type HistoryResponse = {
  total: number;
  page: number;
  pageSize: number;
  rows: HistoryRow[];
  searchMeta: { matchedBy: string; ambiguous: boolean; message: string | null };
};

export function ScanHistoryView() {
  const [stores, setStores] = useState<Store[]>([]);
  const [range, setRange] = useState<RangeState>({ preset: "last7", from: "", to: "" });
  const [locationId, setLocationId] = useState<number | null>(null);
  const [scanModule, setScanModule] = useState<QrModule | "ALL">("ALL");
  const [scanType, setScanType] = useState<"ALL" | "ENTRY" | "EXIT" | "VERIFY">("ALL");
  const [verStatus, setVerStatus] = useState<"ALL" | "SUCCESS" | "FAILED">("ALL");
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    apiGet<{ stores: Store[] }>("/api/attendance/meta")
      .then((m) => setStores(m.stores))
      .catch(() => undefined);
  }, []);

  const url = rangeValid(range)
    ? `/api/security/history${buildQuery({
        ...rangeQuery(range),
        locationId,
        module: scanModule,
        scanType,
        verificationStatus: verStatus,
        q: q || null,
        page,
        pageSize: 25,
      })}`
    : null;
  const { data, error, reload } = useLiveData<HistoryResponse>(url);

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-4">
        <RangeFilter
          value={range}
          onChange={(r) => {
            setRange(r);
            setPage(1);
          }}
        />
        {stores.length ? (
          <StoreSelect
            stores={stores}
            value={locationId}
            onChange={(id) => {
              setLocationId(id);
              setPage(1);
            }}
            allLabel="All locations"
          />
        ) : null}
        <select
          aria-label="Filter by module"
          value={scanModule}
          onChange={(e) => {
            setScanModule(e.target.value as QrModule | "ALL");
            setPage(1);
          }}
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
          aria-label="Scan type"
          value={scanType}
          onChange={(e) => {
            setScanType(e.target.value as "ALL" | "ENTRY" | "EXIT" | "VERIFY");
            setPage(1);
          }}
          className={selectClass}
        >
          <option value="ALL">All scan types</option>
          <option value="ENTRY">Entry</option>
          <option value="EXIT">Exit</option>
          <option value="VERIFY">Verify</option>
        </select>
        <select
          aria-label="Verification status"
          value={verStatus}
          onChange={(e) => {
            setVerStatus(e.target.value as "ALL" | "SUCCESS" | "FAILED");
            setPage(1);
          }}
          className={selectClass}
        >
          <option value="ALL">Success &amp; Failed</option>
          <option value="SUCCESS">Success only</option>
          <option value="FAILED">Failed only</option>
        </select>
        <form
          className="flex flex-1 items-center gap-2 sm:min-w-[240px]"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(qInput.trim());
            setPage(1);
          }}
        >
          <Input
            placeholder="Exact Employee ID, name, or mobile"
            value={qInput}
            onChange={(e) => {
              setQInput(e.target.value);
              if (!e.target.value.trim()) setQ("");
            }}
            className="h-9 flex-1"
          />
          <button type="submit" className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Search
          </button>
        </form>
      </div>

      {q && data?.searchMeta.message ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <strong>Exact Search:</strong> {data.searchMeta.message}
        </div>
      ) : null}

      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {!data ? (
        <Skeleton className="h-72 w-full" />
      ) : data.rows.length === 0 ? (
        <div className="card px-4 py-12 text-center text-sm text-slate-500">
          No scan audit history records found for this filter.
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1380px] text-left text-xs">
              <thead className="bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Scan Txn ID</th>
                  <th className="px-3 py-2.5">Module / Purpose</th>
                  <th className="px-3 py-2.5">Scan Date &amp; Time</th>
                  <th className="px-3 py-2.5">Employee</th>
                  <th className="px-3 py-2.5">Status at Scan</th>
                  <th className="px-3 py-2.5">User / Guard &amp; Session</th>
                  <th className="px-3 py-2.5">Action</th>
                  <th className="px-3 py-2.5">Result &amp; Reason</th>
                  <th className="px-3 py-2.5">Location &amp; GPS</th>
                  <th className="px-3 py-2.5">Device &amp; IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-mono font-semibold text-slate-700">{r.transactionUid}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-slate-800">{QR_MODULE_LABEL[r.module as QrModule] ?? r.module}</p>
                      <p className="font-mono text-[11px] text-slate-400">{r.purpose}</p>
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-slate-700">{dateTimeSec(r.scannedAt)}</td>
                    <td className="px-3 py-2.5">
                      {r.employeeName ? (
                        <div>
                          <p className="font-medium text-slate-900">{r.employeeName}</p>
                          <p className="font-mono text-slate-500">{r.employeeCode}</p>
                        </div>
                      ) : (
                        <span className="text-slate-400">Unknown / Unauthorized</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {r.employeeStatusCode ? <EmploymentStatusChip statusCode={r.employeeStatusCode} /> : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      <p className="font-medium">{r.scannedByName ?? "—"}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        {r.scannedById ? `#${r.scannedById}` : ""}
                        {r.sessionId ? ` · Sess ${r.sessionId.slice(0, 8)}` : ""}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-800">{r.scanType}</td>
                    <td className="px-3 py-2.5">
                      <div className="space-y-1">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          {r.verificationStatus === "SUCCESS" ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> SUCCESS
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700">
                              <XCircle className="h-3.5 w-3.5" /> FAILED
                            </span>
                          )}
                        </span>
                        <div>
                          <ResultBadge result={r.result} />
                        </div>
                        {r.failureReason ? <p className="max-w-[200px] text-[11px] text-red-600">{r.failureReason}</p> : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      <p>{r.scanStoreCode ? `${r.scanStoreCode} – ${r.scanStoreName}` : "—"}</p>
                      {r.geo ? (
                        <p className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                          <MapPin className="h-3 w-3 text-emerald-600" />
                          {r.geo.latitude.toFixed(4)}, {r.geo.longitude.toFixed(4)}
                          {r.geo.accuracy ? ` (±${r.geo.accuracy}m)` : ""}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-400">GPS: {r.locationStatus}</p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      <p>{r.device ?? "—"}</p>
                      <p className="font-mono text-[11px] text-slate-400">{r.ip ?? "—"}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </div>
      )}
    </div>
  );
}
