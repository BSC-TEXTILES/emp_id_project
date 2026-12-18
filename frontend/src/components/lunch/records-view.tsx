"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, History, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { RecordForm } from "./record-form";
import {
  ErrorBanner,
  EmployeeAvatar,
  LunchFilterBar,
  PageHeader,
  Pagination,
  RECORD_STATUS_LABEL,
  STATUS_COLOUR,
  SortHeader,
  StateBadge,
  TableSkeleton,
  apiGet,
  dateTime,
  download,
  filterQuery,
  money,
  shortDate,
  useLunchData,
  useLunchMeta,
  useSort,
  useUrlFilters,
  type LunchMeta,
  type LunchFilterState,
  type LunchRecord,
  type Totals,
} from "./shared";

type ListResponse = { total: number; page: number; pageSize: number; totals: Totals; records: LunchRecord[] };

type HistoryEntry = {
  id: number;
  action: string;
  actorName: string | null;
  actorRole: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  changedFields: string[];
  reason: string | null;
  importId: number | null;
  createdAt: string;
};

type Detail = {
  record: LunchRecord & { deletedAt: string | null; deleteReason: string | null };
  history: HistoryEntry[];
  import: { id: number; importCode: string; fileName: string } | null;
};

const FIELD_LABEL: Record<string, string> = {
  employeeId: "Employee",
  periodYear: "Year",
  periodMonth: "Month",
  recordDate: "Record date",
  locationId: "Location",
  lunchAmount: "Lunch amount",
  eligibleDays: "Eligible days",
  amountPaid: "Amount paid",
  remarks: "Remarks",
  status: "Status",
  extraData: "Additional fields",
};

const ACTION_LABEL: Record<string, string> = {
  CREATED: "Added",
  UPDATED: "Edited",
  DELETED: "Deleted",
};

function historyValue(field: string, value: unknown, meta: LunchMeta | null): string {
  if (value === null || value === undefined || value === "") return "—";
  if (field === "lunchAmount" || field === "amountPaid") return money(Number(value));
  if (field === "status") return RECORD_STATUS_LABEL[value as keyof typeof RECORD_STATUS_LABEL] ?? String(value);
  if (field === "periodMonth") return new Date(2000, Number(value) - 1, 1).toLocaleString("en-IN", { month: "long" });
  if (field === "locationId") {
    const loc = meta?.locations.find((l) => l.id === Number(value));
    return loc ? `${loc.code} · ${loc.name}` : `#${value}`;
  }
  if (field === "employeeId") return `Employee #${value}`;
  if (field === "extraData" && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${meta?.settings.customFields.find((c) => c.key === k)?.label ?? k}: ${v}`)
      .join(", ");
  }
  return String(value);
}

function RecordDetail({ id, meta, onEdit, onDelete }: { id: number; meta: LunchMeta | null; onEdit?: (r: LunchRecord) => void; onDelete?: (r: LunchRecord) => void }) {
  const { data, error, loading, reload } = useLunchData<Detail>(`/api/lunch/records/${id}`);
  if (error) return <ErrorBanner message={error} onRetry={reload} />;
  if (loading && !data) return <TableSkeleton rows={4} cols={2} />;
  if (!data) return null;
  const r = data.record;
  const deleted = Boolean(r.deletedAt);
  const rows: [string, React.ReactNode][] = [
    ["Employee ID", r.employeeCode],
    ["Location", r.locationName ? `${r.locationCode} · ${r.locationName}` : "—"],
    ["Department", r.departmentName ?? "—"],
    ["Designation", r.designationName ?? "—"],
    ["Month", r.periodLabel],
    ["Record date", shortDate(r.recordDate)],
    ["Lunch amount", money(r.lunchAmount)],
    ["Eligible days", r.eligibleDays ?? "—"],
    ["Amount paid", r.amountPaid === null ? "—" : money(r.amountPaid)],
    ["Remaining", r.remainingAmount === null ? "—" : money(r.remainingAmount)],
    ["Status", <StateBadge key="s" state={r.status} colour={STATUS_COLOUR[r.status]} label={RECORD_STATUS_LABEL[r.status]} />],
    ["Source", r.source === "IMPORT" ? `Excel import${data.import ? ` ${data.import.importCode} (${data.import.fileName})` : ""}` : "Manual entry"],
    ["Created", `${dateTime(r.createdAt)} by ${r.createdByName ?? "—"}`],
    ["Last updated", `${dateTime(r.updatedAt)} by ${r.updatedByName ?? "—"}`],
    ...(r.extraData?.brand ? ([["Brand", String(r.extraData.brand)]] as [string, React.ReactNode][]) : []),
    ...(meta?.settings.customFields ?? []).map((c): [string, React.ReactNode] => [c.label, r.extraData?.[c.key] ?? "—"]),
  ];
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <EmployeeAvatar employee={{ id: r.employeeId, fullName: r.fullName, hasPhoto: r.hasPhoto }} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-slate-900">{r.fullName}</p>
          <p className="text-sm text-slate-500">
            {r.employeeCode} · {r.periodLabel}
          </p>
        </div>
        {!deleted ? (
          <div className="flex gap-2">
            {onEdit ? (
              <Button size="sm" variant="outline" onClick={() => onEdit(r)}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
            ) : null}
            {onDelete ? (
              <Button size="sm" variant="outline" className="text-red-700" onClick={() => onDelete(r)}>
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {deleted ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Deleted on {dateTime(r.deletedAt)}. Reason: {r.deleteReason ?? "—"}
        </p>
      ) : null}
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-slate-100 py-1.5">
            <dt className="text-slate-500">{k}</dt>
            <dd className="text-right font-medium text-slate-900">{v}</dd>
          </div>
        ))}
      </dl>
      {r.remarks ? (
        <div>
          <p className="text-xs font-medium text-slate-500">Remarks</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{r.remarks}</p>
        </div>
      ) : null}
      <div>
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <History className="h-4 w-4 text-slate-400" /> Change history
        </h3>
        {data.history.length ? (
          <ol className="space-y-3 border-l border-slate-200 pl-4">
            {data.history.map((h) => (
              <li key={h.id} className="text-sm">
                <p className="font-medium text-slate-900">
                  {h.importId ? (h.action === "CREATED" ? "Imported from Excel" : "Updated by Excel import") : (ACTION_LABEL[h.action] ?? h.action)}
                  <span className="font-normal text-slate-500">
                    {" "}
                    · {dateTime(h.createdAt)} · {h.actorName ?? "System"}
                    {h.actorRole ? ` (${h.actorRole.replace(/_/g, " ").toLowerCase()})` : ""}
                  </span>
                </p>
                {h.changedFields.length && h.before && h.after ? (
                  <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                    {h.changedFields.map((f) => (
                      <li key={f}>
                        {FIELD_LABEL[f] ?? f}: <span className="line-through">{historyValue(f, h.before?.[f], meta)}</span> → <span className="font-medium text-slate-900">{historyValue(f, h.after?.[f], meta)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {h.reason ? <p className="mt-1 text-xs text-slate-600">Reason: {h.reason}</p> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-slate-500">No changes recorded yet.</p>
        )}
      </div>
    </div>
  );
}

export function RecordsView({ initialFilters }: { initialFilters?: Partial<LunchFilterState> }) {
  const { data: meta, error: metaError } = useLunchMeta();
  const { filters, patch, reset } = useUrlFilters(initialFilters);
  const { sort, dir, onSort } = useSort("period");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [viewId, setViewId] = useState<number | null>(null);
  const [editing, setEditing] = useState<LunchRecord | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<LunchRecord | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);

  const url = `/api/lunch/records${filterQuery(filters, { page, pageSize, sort, dir })}`;
  const { data, error, loading, reload } = useLunchData<ListResponse>(url);
  const perms = meta?.permissions;

  // Filters or sorting start again on page 1.
  const filterKey = JSON.stringify(filters);
  useEffect(() => setPage(1), [filterKey, sort, dir, pageSize]);

  // ?open=<id> opens a record directly (from the dashboard or a duplicate warning).
  useEffect(() => {
    const open = Number(new URLSearchParams(window.location.search).get("open"));
    if (Number.isInteger(open) && open > 0) setViewId(open);
  }, []);

  const closeView = useCallback(() => {
    setViewId(null);
    const sp = new URLSearchParams(window.location.search);
    if (sp.has("open")) {
      sp.delete("open");
      const qs = sp.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
    }
  }, []);

  async function openEdit(r: LunchRecord) {
    // Edit from the freshest copy so the version check does not trip on stale list data.
    try {
      const d = await apiGet<Detail>(`/api/lunch/records/${r.id}`);
      setEditing(d.record);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    if (reason.trim().length < 3) {
      toast.error("Give a reason for deleting this record");
      return;
    }
    setBusy(true);
    try {
      await api(`/api/lunch/records/${deleting.id}`, { method: "DELETE", body: { reason: reason.trim() } });
      toast.success(`Lunch record for ${deleting.fullName} (${deleting.periodLabel}) deleted. It stays in the audit history.`);
      setDeleting(null);
      setReason("");
      if (viewId === deleting.id) closeView();
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function exportAs(format: "xlsx" | "pdf") {
    setExporting(format);
    try {
      await download(`/api/lunch/reports${filterQuery(filters, { type: "complete", format, sort, dir })}`);
      toast.success(`Export ready (${format.toUpperCase()})`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExporting(null);
    }
  }

  const records = data?.records ?? [];
  const totals = data?.totals;
  const customFields = meta?.settings.customFields ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Employee lunch details"
        subtitle="Lunch amounts per employee and month, from the employee master"
        actions={
          <>
            {perms?.export ? (
              <>
                <Button variant="outline" size="sm" loading={exporting === "xlsx"} disabled={!!exporting || !data?.total} onClick={() => exportAs("xlsx")}>
                  Excel
                </Button>
                <Button variant="outline" size="sm" loading={exporting === "pdf"} disabled={!!exporting || !data?.total} onClick={() => exportAs("pdf")}>
                  PDF
                </Button>
              </>
            ) : null}
            {perms?.import ? (
              <Link href="/dashboard/lunch-amount/import" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" /> Import Excel
              </Link>
            ) : null}
            {perms?.create ? (
              <Button size="sm" onClick={() => setAdding(true)}>
                <Plus className="h-3.5 w-3.5" /> Add lunch amount
              </Button>
            ) : null}
          </>
        }
      />
      {metaError ? <ErrorBanner message={metaError} /> : null}
      <LunchFilterBar meta={meta} filters={filters} onChange={patch} onReset={reset} />

      {totals ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-live="polite">
          {[
            ["Records", totals.records.toLocaleString("en-IN")],
            ["Employees", totals.employees.toLocaleString("en-IN")],
            ["Lunch amount", money(totals.lunchAmount)],
            ["Amount paid", money(totals.amountPaid)],
            ["Remaining", money(totals.remainingAmount)],
            ["Eligible days", totals.eligibleDays.toLocaleString("en-IN")],
          ].map(([k, v]) => (
            <div key={k} className="card px-3 py-2.5">
              <p className="text-xs text-slate-500">{k}</p>
              <p className="text-base font-semibold tabular-nums text-slate-900">{v}</p>
            </div>
          ))}
        </div>
      ) : null}

      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      <div className="card overflow-hidden">
        {loading && !data ? (
          <TableSkeleton rows={8} cols={9} />
        ) : !records.length ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">No lunch records match these filters</p>
            <p className="mt-1 text-sm text-slate-500">Change the filters, add a lunch amount or import an Excel file.</p>
            <div className="mt-4 flex justify-center gap-2">
              {perms?.create ? (
                <Button size="sm" onClick={() => setAdding(true)}>
                  <Plus className="h-3.5 w-3.5" /> Add lunch amount
                </Button>
              ) : null}
              {perms?.import ? (
                <Link href="/dashboard/lunch-amount/import" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" /> Import Excel
                </Link>
              ) : null}
            </div>
          </div>
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : undefined}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1400px] text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <SortHeader label="Employee" field="employee" sort={sort} dir={dir} onSort={onSort} />
                    <SortHeader label="Location" field="location" sort={sort} dir={dir} onSort={onSort} />
                    <SortHeader label="Department" field="department" sort={sort} dir={dir} onSort={onSort} />
                    <SortHeader label="Month" field="period" sort={sort} dir={dir} onSort={onSort} />
                    <SortHeader label="Amount" field="amount" sort={sort} dir={dir} onSort={onSort} align="right" />
                    <SortHeader label="Days" field="days" sort={sort} dir={dir} onSort={onSort} align="right" title="Eligible days" />
                    <SortHeader label="Paid" field="paid" sort={sort} dir={dir} onSort={onSort} align="right" />
                    <SortHeader label="Remaining" field="remaining" sort={sort} dir={dir} onSort={onSort} align="right" />
                    <SortHeader label="Status" field="status" sort={sort} dir={dir} onSort={onSort} />
                    {customFields.map((c) => (
                      <th key={c.key} className="px-3 py-2.5 font-semibold">
                        {c.label}
                      </th>
                    ))}
                    <th className="px-3 py-2.5 font-semibold">Remarks</th>
                    <SortHeader label="Updated" field="updated" sort={sort} dir={dir} onSort={onSort} />
                    <th className="px-3 py-2.5 text-right font-semibold">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2">
                        <button type="button" onClick={() => setViewId(r.id)} className="flex items-center gap-2.5 text-left">
                          <EmployeeAvatar employee={{ id: r.employeeId, fullName: r.fullName, hasPhoto: r.hasPhoto }} size="sm" />
                          <span className="min-w-0">
                            <span className="block max-w-[14rem] truncate font-medium text-slate-900 hover:text-brand-700">{r.fullName}</span>
                            <span className="block text-xs text-slate-500">
                              {r.employeeCode}
                              {r.designationName ? ` · ${r.designationName}` : ""}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-2 text-slate-700" title={r.locationName ?? undefined}>
                        {r.locationCode ?? "—"}
                      </td>
                      <td className="max-w-[10rem] truncate px-3 py-2 text-slate-700" title={r.departmentName ?? undefined}>
                        {r.departmentName ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">{r.periodLabel}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums text-slate-900">{money(r.lunchAmount)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-700">{r.eligibleDays ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-700">{r.amountPaid === null ? "—" : money(r.amountPaid)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-700">{r.remainingAmount === null ? "—" : money(r.remainingAmount)}</td>
                      <td className="px-3 py-2">
                        <StateBadge state={r.status} colour={STATUS_COLOUR[r.status]} label={RECORD_STATUS_LABEL[r.status]} />
                      </td>
                      {customFields.map((c) => (
                        <td key={c.key} className="px-3 py-2 text-slate-700">
                          {r.extraData?.[c.key] ?? "—"}
                        </td>
                      ))}
                      <td className="max-w-[12rem] truncate px-3 py-2 text-slate-600" title={r.remarks ?? undefined}>
                        {r.remarks ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500" title={`Created ${dateTime(r.createdAt)} by ${r.createdByName ?? "—"}`}>
                        {dateTime(r.updatedAt)}
                        <span className="block">{r.updatedByName ?? "—"}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <button type="button" onClick={() => setViewId(r.id)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="View record and history" aria-label={`View ${r.fullName} ${r.periodLabel}`}>
                          <Eye className="h-4 w-4" />
                        </button>
                        {perms?.edit ? (
                          <button type="button" onClick={() => openEdit(r)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="Edit" aria-label={`Edit ${r.fullName} ${r.periodLabel}`}>
                            <Pencil className="h-4 w-4" />
                          </button>
                        ) : null}
                        {perms?.delete ? (
                          <button type="button" onClick={() => setDeleting(r)} className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700" title="Delete" aria-label={`Delete ${r.fullName} ${r.periodLabel}`}>
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {totals ? (
                  <tfoot className="border-t-2 border-slate-200 bg-slate-50 text-sm font-semibold text-slate-900">
                    <tr>
                      <td className="px-3 py-2.5" colSpan={4}>
                        Total for the applied filters ({totals.records.toLocaleString("en-IN")} records)
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(totals.lunchAmount)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{totals.eligibleDays.toLocaleString("en-IN")}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(totals.amountPaid)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(totals.remainingAmount)}</td>
                      <td colSpan={4 + customFields.length} />
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-3 py-2">
              <label className="flex items-center gap-2 text-xs text-slate-500">
                Rows per page
                <select className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
                  {[25, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <Pagination page={page} pageSize={pageSize} total={data?.total ?? 0} onPage={setPage} />
            </div>
          </div>
        )}
      </div>

      <Dialog open={viewId !== null} onOpenChange={(o) => (!o ? closeView() : undefined)}>
        {viewId !== null ? (
          <DialogContent title="Lunch record" className="max-w-2xl">
            <RecordDetail
              id={viewId}
              meta={meta}
              onEdit={perms?.edit ? (r) => openEdit(r) : undefined}
              onDelete={perms?.delete ? (r) => setDeleting(r) : undefined}
            />
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog open={adding || editing !== null} onOpenChange={(o) => (!o ? (setAdding(false), setEditing(null)) : undefined)}>
        {meta && (adding || editing) ? (
          <DialogContent title={editing ? `Edit lunch record · ${editing.fullName}` : "Add lunch amount"} className="max-w-2xl">
            <RecordForm
              key={editing ? `${editing.id}:${editing.version}` : "new"}
              meta={meta}
              record={editing}
              onCancel={() => {
                setAdding(false);
                setEditing(null);
              }}
              onSaved={() => {
                setAdding(false);
                setEditing(null);
                reload();
              }}
            />
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog
        open={deleting !== null}
        onOpenChange={(o) => {
          if (!o && !busy) {
            setDeleting(null);
            setReason("");
          }
        }}
      >
        {deleting ? (
          <DialogContent title="Delete this lunch record?" className="max-w-md">
            <p className="text-sm text-slate-600">
              {deleting.fullName} ({deleting.employeeCode}) · {deleting.periodLabel} · {money(deleting.lunchAmount)}
            </p>
            <p className="mt-2 text-sm text-slate-500">The record is removed from lists, totals and reports, but it is kept in the audit history with your reason.</p>
            <Field label="Reason" required className="mt-4">
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} placeholder="Why is this record being deleted?" autoFocus />
            </Field>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setDeleting(null);
                  setReason("");
                }}
              >
                Cancel
              </Button>
              <Button variant="danger" size="sm" loading={busy} disabled={reason.trim().length < 3} onClick={confirmDelete}>
                Delete record
              </Button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}
