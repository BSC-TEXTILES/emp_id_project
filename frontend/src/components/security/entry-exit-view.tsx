"use client";

import { useState } from "react";
import { LogIn, LogOut, MapPin } from "lucide-react";
import { EmploymentStatusChip } from "@/components/employees/employment-status-chip";
import { Input } from "@/components/ui/input";
import {
  ErrorBanner,
  Pagination,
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
import { apiGet } from "@/components/attendance/shared";
import { useEffect } from "react";

type TxRow = {
  id: number;
  transactionUid: string;
  scanId: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  employeeStatusCode: string;
  securityGuardId: number;
  securityGuardName: string;
  loginSessionId: string | null;
  storeCode: string | null;
  storeName: string | null;
  transactionType: "ENTRY" | "EXIT";
  transactionDate: string;
  transactionAt: string | null;
  device: string | null;
  ip: string | null;
  locationStatus: string;
  geo: { latitude: number; longitude: number; accuracy: number | null } | null;
  remarks: string | null;
};

type TxResponse = {
  total: number;
  page: number;
  pageSize: number;
  rows: TxRow[];
  searchMeta: { matchedBy: string; ambiguous: boolean; message: string | null };
};

export function EntryExitView() {
  const [stores, setStores] = useState<Store[]>([]);
  const [range, setRange] = useState<RangeState>({ preset: "today", from: "", to: "" });
  const [locationId, setLocationId] = useState<number | null>(null);
  const [txType, setTxType] = useState<"ALL" | "ENTRY" | "EXIT">("ALL");
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    apiGet<{ stores: Store[] }>("/api/attendance/meta")
      .then((m) => setStores(m.stores))
      .catch(() => undefined);
  }, []);

  const url = rangeValid(range)
    ? `/api/security/transactions${buildQuery({
        ...rangeQuery(range),
        locationId,
        transactionType: txType,
        q: q || null,
        page,
        pageSize: 25,
      })}`
    : null;
  const { data, error, reload } = useLiveData<TxResponse>(url);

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
          aria-label="Filter transaction type"
          value={txType}
          onChange={(e) => {
            setTxType(e.target.value as "ALL" | "ENTRY" | "EXIT");
            setPage(1);
          }}
          className={selectClass}
        >
          <option value="ALL">Entry &amp; Exit</option>
          <option value="ENTRY">ENTRY only</option>
          <option value="EXIT">EXIT only</option>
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
            Filter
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
        <Skeleton className="h-64 w-full" />
      ) : data.rows.length === 0 ? (
        <div className="card px-4 py-12 text-center text-sm text-slate-500">
          No entry or exit transactions recorded for this period.
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Transaction ID</th>
                  <th className="px-3 py-2.5">Direction</th>
                  <th className="px-3 py-2.5">Employee</th>
                  <th className="px-3 py-2.5">Status at Scan</th>
                  <th className="px-3 py-2.5">Location</th>
                  <th className="px-3 py-2.5">Security Guard</th>
                  <th className="px-3 py-2.5">GPS &amp; Device</th>
                  <th className="px-3 py-2.5">Timestamp (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-mono text-xs text-slate-700">{r.transactionUid}</td>
                    <td className="px-3 py-2.5">
                      {r.transactionType === "ENTRY" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                          <LogIn className="h-3.5 w-3.5" /> ENTRY
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-bold text-brand-800">
                          <LogOut className="h-3.5 w-3.5" /> EXIT
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-slate-900">{r.employeeName}</p>
                      <p className="font-mono text-xs text-slate-500">{r.employeeCode}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <EmploymentStatusChip statusCode={r.employeeStatusCode} />
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-700">
                      {r.storeCode ? `${r.storeCode} – ${r.storeName}` : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-700">
                      <p className="font-medium">{r.securityGuardName}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        Guard #{r.securityGuardId}
                        {r.loginSessionId ? ` · Sess ${r.loginSessionId.slice(0, 8)}` : ""}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">
                      {r.geo ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                          <MapPin className="h-3 w-3 text-emerald-600" />
                          {r.geo.latitude.toFixed(4)}, {r.geo.longitude.toFixed(4)}
                        </span>
                      ) : (
                        <span className="text-slate-400">GPS: {r.locationStatus}</span>
                      )}
                      {r.device ? <p className="text-[11px] text-slate-400">{r.device}</p> : null}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-700">
                      {dateTimeSec(r.transactionAt)}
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
