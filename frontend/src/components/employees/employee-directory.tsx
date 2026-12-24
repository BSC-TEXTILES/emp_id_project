"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  IdCard,
  LayoutGrid,
  List,
  QrCode,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { CsvImportDialog } from "@/components/employees/csv-import-dialog";
import { calculateExactExperience } from "@/lib/experience";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { BulkDeleteDialog } from "@/components/ui/bulk-delete-dialog";
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, initials } from "@/lib/format";
import { cn } from "@/lib/utils";

type Row = {
  id: number;
  employeeCode: string;
  fullName: string;
  guardianRelation?: string | null;
  fatherName: string;
  mobile: string;
  photoPath: string | null;
  joiningDate: string | null;
  statusCode: string;
  department: { name: string } | null;
  section: { name: string } | null;
  designation: { name: string } | null;
  location: { name: string } | null;
};

export function EmployeeDirectory({
  rows,
  departments,
  sections = [],
  designations = [],
  locations,
  teams = [],
  statuses,
  filters,
  searchMeta,
  total,
  page,
  pageSize,
  permissions,
}: {
  rows: Row[];
  departments: { id: number; name: string }[];
  sections?: { id: number; name: string; departmentId: number | null }[];
  designations?: { id: number; name: string }[];
  locations: { id: number; name: string }[];
  teams?: { id: number; name: string }[];
  statuses: { code: string; name: string }[];
  filters: Record<string, string>;
  searchMeta?: { matchedBy: string; ambiguous: boolean; message: string | null };
  total: number;
  page: number;
  pageSize: number;
  permissions: { edit: boolean; status: boolean; qr: boolean; export: boolean; delete?: boolean };
}) {
  const router = useRouter();

  /** Row click opens the employee; links, buttons and checkboxes inside the row keep their own behaviour. */
  function openRow(e: React.MouseEvent, id: number) {
    if ((e.target as HTMLElement).closest("a,button,input,label,select,textarea")) return;
    if (window.getSelection()?.toString()) return; // allow copying text from the row
    router.push(`/dashboard/employees/${id}`);
  }
  const [view, setView] = useState<"table" | "cards">("table");
  const [search, setSearch] = useState(filters.q ?? "");
  const [showFilters, setShowFilters] = useState(false);
  const [statusTarget, setStatusTarget] = useState<Row | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [newStatus, setNewStatus] = useState("");
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  useEffect(() => {
    const visibleIds = new Set(rows.map((r) => r.id));
    setSelectedIds((prev) => prev.filter((id) => visibleIds.has(id)));
  }, [rows]);

  const canSelectRows = Boolean(permissions.export || permissions.delete);

  function toggleSelect(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAll() {
    if (rows.length > 0 && rows.every((r) => selectedIds.includes(r.id))) {
      setSelectedIds([]);
    } else {
      setSelectedIds(rows.map((r) => r.id));
    }
  }

  function apply(next: Record<string, string>) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    if (!("page" in next)) params.delete("page");
    router.push(`/dashboard/employees?${params.toString()}`);
  }

  async function changeStatus() {
    if (!statusTarget || !newStatus) {
      toast.error("Select a new status");
      return;
    }
    setSaving(true);
    const res = await fetch(`/api/employees/${statusTarget.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify({ statusCode: newStatus, remarks: remarks || undefined }),
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not update status");
      return;
    }
    toast.success("Employee status updated");
    setStatusTarget(null);
    setNewStatus("");
    setRemarks("");
    router.refresh();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const startItem = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = total === 0 ? 0 : Math.min(total, startItem + rows.length - 1);
  const activeFilters = ["departmentId", "sectionId", "designationId", "locationId", "teamId", "statusCode", "from", "to"].filter((k) => filters[k]).length;
  const filteredSections = filters.departmentId
    ? sections.filter((s) => !s.departmentId || String(s.departmentId) === filters.departmentId)
    : sections;

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Exact Employee ID, full name, mobile number, or QR token"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && apply({ q: search })}
            />
          </div>
          <Button variant="outline" onClick={() => apply({ q: search })}>
            Search
          </Button>
          <Button variant={showFilters ? "secondary" : "outline"} onClick={() => setShowFilters((v) => !v)}>
            <SlidersHorizontal className="h-4 w-4" /> Filters
            {activeFilters ? (
              <span className="ml-1 rounded-full bg-brand-700 px-1.5 text-[10px] font-semibold text-white">{activeFilters}</span>
            ) : null}
          </Button>

          {permissions.export ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <a
                href={`/api/exports?report=master&format=csv${Object.entries(filters).filter(([, v]) => Boolean(v)).map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("")}`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-emerald-700 shadow-sm"
                title="Export Master Report as CSV"
              >
                <Table2 className="h-3.5 w-3.5 text-emerald-600" /> CSV
              </a>
              <a
                href={`/api/exports?report=master&format=xlsx${Object.entries(filters).filter(([, v]) => Boolean(v)).map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("")}`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-green-800 shadow-sm"
                title="Export Master Workbook with embedded photos and QR codes as Excel"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-green-700" /> Excel
              </a>
              <a
                href={`/api/exports?report=master&format=pdf${Object.entries(filters).filter(([, v]) => Boolean(v)).map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("")}`}
                download
                className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 shadow-sm"
                title="Download complete PDF with all employee sections, details, photos, Employee IDs and sections in ascending order"
              >
                <FileText className="h-3.5 w-3.5 text-rose-600" /> PDF
              </a>
              {selectedIds.length > 0 ? (
                <>
                  <a
                    href={`/api/exports?report=master&format=xlsx&ids=${selectedIds.join(",")}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-green-300 bg-green-50 px-2.5 py-2 text-xs font-semibold text-green-800 hover:bg-green-100 shadow-sm"
                    title="Download Excel workbook with photos and QR codes for selected employees"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-green-700" /> Selected ({selectedIds.length})
                  </a>
                  <a
                    href={`/api/exports?report=master&format=pdf&ids=${selectedIds.join(",")}`}
                    download
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 shadow-sm"
                    title="Download complete PDF with photos and all sections for selected employees"
                  >
                    <FileText className="h-3.5 w-3.5 text-rose-600" /> Selected PDF ({selectedIds.length})
                  </a>
                </>
              ) : null}
              <a
                href={`/api/exports?report=master&format=zip${Object.entries(filters).filter(([, v]) => Boolean(v)).map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("")}`}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 shadow-sm"
                title="Download complete Master Export (CSV, Excel, Photos, Documents, Manifest)"
              >
                <Download className="h-3.5 w-3.5 text-emerald-700" /> ZIP Package
              </a>
            </div>
          ) : null}

          {permissions.delete && selectedIds.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="danger"
              onClick={() => setBulkDeleteOpen(true)}
              title="Permanently delete or anonymise selected employees"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete Selected ({selectedIds.length})
            </Button>
          ) : null}

          {permissions.edit ? <CsvImportDialog canImport={permissions.edit} /> : null}
          <div className="ml-auto flex overflow-hidden rounded-lg border border-slate-300">
            <button
              onClick={() => setView("table")}
              className={cn("px-2.5 py-2", view === "table" ? "bg-brand-50 text-brand-800" : "bg-white text-slate-500")}
              aria-label="Table view"
            >
              <List className="h-4 w-4" />
            </button>
            <button
              onClick={() => setView("cards")}
              className={cn("px-2.5 py-2", view === "cards" ? "bg-brand-50 text-brand-800" : "bg-white text-slate-500")}
              aria-label="Card view"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>

        {showFilters ? (
          <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select value={filters.departmentId ?? ""} onChange={(e) => apply({ departmentId: e.target.value, sectionId: "" })}>
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
            <Select value={filters.sectionId ?? ""} onChange={(e) => apply({ sectionId: e.target.value })}>
              <option value="">All sections</option>
              {filteredSections.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
            <Select value={filters.designationId ?? ""} onChange={(e) => apply({ designationId: e.target.value })}>
              <option value="">All designations</option>
              {designations.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
            <Select value={filters.locationId ?? ""} onChange={(e) => apply({ locationId: e.target.value })}>
              <option value="">All locations</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </Select>
            <Select value={filters.teamId ?? ""} onChange={(e) => apply({ teamId: e.target.value })}>
              <option value="">All teams</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
            <Select value={filters.statusCode ?? ""} onChange={(e) => apply({ statusCode: e.target.value })}>
              <option value="">All statuses</option>
              {statuses.map((s) => (
                <option key={s.code} value={s.code}>{s.name}</option>
              ))}
            </Select>
            <div>
              <label className="field-label text-xs">Joining from</label>
              <Input type="date" className="h-9" value={filters.from ?? ""} onChange={(e) => apply({ from: e.target.value })} />
            </div>
            <div>
              <label className="field-label text-xs">Joining to</label>
              <Input type="date" className="h-9" value={filters.to ?? ""} onChange={(e) => apply({ to: e.target.value })} />
            </div>
            <div className="flex items-end">
              <Button size="sm" variant="ghost" onClick={() => router.push("/dashboard/employees")}>
                <X className="h-3.5 w-3.5" /> Clear all filters
              </Button>
            </div>
          </div>
        ) : null}
        <p className="mt-3 text-xs text-slate-500">
          {total === 0 ? "Showing 0 of 0 employee(s)" : `Showing ${startItem}–${endItem} of ${total} employee(s)`}
        </p>
      </div>

      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Users className="h-10 w-10" />}
            title={filters.q ? (searchMeta?.ambiguous ? "Additional Identification Required" : "No Employee Found") : "No employees found"}
            description={
              filters.q
                ? searchMeta?.message ?? `No exact employee record matches "${filters.q}". Enter the exact Employee ID, registered mobile number, or full name.`
                : "Approved registrations appear here. Adjust your search or filters, or approve a pending registration."
            }
            action={
              filters.q ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    apply({ q: "" });
                  }}
                  className="text-sm font-medium text-brand-700 hover:underline"
                >
                  Clear search
                </button>
              ) : (
                <Link href="/dashboard/registrations" className="text-sm font-medium text-brand-700 hover:underline">
                  Go to pending registrations
                </Link>
              )
            }
          />
        </Card>
      ) : view === "table" ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="table-head">
                <tr>
                  {canSelectRows ? (
                    <th className="w-10 px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label="Select all employees"
                        checked={rows.length > 0 && rows.every((r) => selectedIds.includes(r.id))}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 rounded border-slate-300 text-brand-700"
                      />
                    </th>
                  ) : null}
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Department / Section</th>
                  <th className="px-4 py-3">Designation</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3">Joining</th>
                  <th className="px-4 py-3">Experience</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    tabIndex={0}
                    aria-label={`Open ${row.fullName.toUpperCase()} (${row.employeeCode})`}
                    onClick={(e) => openRow(e, row.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.target === e.currentTarget) router.push(`/dashboard/employees/${row.id}`);
                    }}
                    className="cursor-pointer outline-none hover:bg-slate-50/70 focus-visible:bg-brand-50"
                  >
                    {canSelectRows ? (
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.fullName.toUpperCase()}`}
                          checked={selectedIds.includes(row.id)}
                          onChange={() => toggleSelect(row.id)}
                          className="h-4 w-4 rounded border-slate-300 text-brand-700"
                        />
                      </td>
                    ) : null}
                    <td className="table-cell">
                      <div className="flex items-center gap-3">
                        <Link href={`/dashboard/employees/${row.id}`} aria-label={`Open ${row.fullName.toUpperCase()}`} tabIndex={-1}>
                          <PhotoThumb row={row} />
                        </Link>
                        <div>
                          <Link href={`/dashboard/employees/${row.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                            {row.fullName.toUpperCase()}
                          </Link>
                          <p className="text-xs text-slate-500">
                            {row.guardianRelation === "HUSBAND" ? "W/O" : "S/O"} {row.fatherName}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="table-cell font-mono text-xs">
                      <Link href={`/dashboard/employees/${row.id}`} className="hover:text-brand-700" tabIndex={-1}>
                        {row.employeeCode}
                      </Link>
                    </td>
                    <td className="table-cell">
                      <p>{row.department?.name ?? "—"}</p>
                      <p className="text-xs text-slate-500">{row.section?.name ?? "—"}</p>
                    </td>
                    <td className="table-cell">{row.designation?.name ?? "—"}</td>
                    <td className="table-cell">{row.location?.name ?? "—"}</td>
                    <td className="table-cell">{row.mobile}</td>
                    <td className="table-cell">{formatDate(row.joiningDate)}</td>
                    <td className="table-cell">
                      <span className="inline-block whitespace-nowrap rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {calculateExactExperience(row.joiningDate).formatted}
                      </span>
                    </td>
                    <td className="table-cell"><StatusBadge status={row.statusCode} /></td>
                    <td className="table-cell">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link
                          href={`/dashboard/employees/${row.id}`}
                          className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-100 hover:text-brand-800 border border-brand-200 transition-colors shadow-sm"
                          title="View full employee details"
                        >
                          <FileText className="h-3.5 w-3.5" /> Details
                        </Link>
                        {permissions.qr ? (
                          <>
                            <a
                              href={`/api/employees/${row.id}/qr?download=1`}
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-700"
                              title="Download QR code"
                            >
                              <QrCode className="h-4 w-4" />
                            </a>
                            <a
                              href={`/api/employees/${row.id}/qr-card`}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-700"
                              title="Employee QR card (PDF)"
                            >
                              <IdCard className="h-4 w-4" />
                            </a>
                          </>
                        ) : null}
                        {permissions.export ? (
                          <a
                            href={`/api/exports?report=profile&format=pdf&employeeId=${row.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-700"
                            title="Export employee details (PDF)"
                          >
                            <FileDown className="h-4 w-4" />
                          </a>
                        ) : null}
                        {permissions.status ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setStatusTarget(row);
                              setNewStatus(row.statusCode);
                            }}
                          >
                            Status
                          </Button>
                        ) : null}
                        {permissions.delete ? (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(row)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                            title={`Delete employee ${row.fullName.toUpperCase()}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => (
            <Card key={row.id} className="p-4">
              <div className="flex items-start gap-3">
                {canSelectRows ? (
                  <input
                    type="checkbox"
                    aria-label={`Select ${row.fullName.toUpperCase()}`}
                    checked={selectedIds.includes(row.id)}
                    onChange={() => toggleSelect(row.id)}
                    className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-700"
                  />
                ) : null}
                <Link href={`/dashboard/employees/${row.id}`} aria-label={`Open ${row.fullName.toUpperCase()}`}>
                  <PhotoThumb row={row} large />
                </Link>
                <div className="min-w-0 flex-1">
                  <Link href={`/dashboard/employees/${row.id}`} className="block truncate font-semibold text-slate-900 hover:text-brand-700">
                    {row.fullName.toUpperCase()}
                  </Link>
                  <p className="font-mono text-xs text-brand-700">{row.employeeCode}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {row.designation?.name ?? "—"} · {row.department?.name ?? "—"}{row.section?.name ? ` / ${row.section.name}` : ""}
                  </p>
                  <p className="truncate text-xs text-slate-500">{row.location?.name ?? "—"}</p>
                </div>
                <StatusBadge status={row.statusCode} />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
                <div>
                  <dt className="text-slate-500">Mobile</dt>
                  <dd className="font-medium text-slate-800">{row.mobile}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Joining</dt>
                  <dd className="font-medium text-slate-800">{formatDate(row.joiningDate)}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Experience</dt>
                  <dd className="font-medium text-brand-700 font-mono text-xs">{calculateExactExperience(row.joiningDate).formatted}</dd>
                </div>
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href={`/dashboard/employees/${row.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 border border-brand-300 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100 shadow-sm transition-colors"
                >
                  <FileText className="h-3.5 w-3.5" /> Details
                </Link>
                <Link
                  href={`/dashboard/employees/${row.id}?tab=documents`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Documents
                </Link>
                {permissions.qr ? (
                  <>
                    <a
                      href={`/api/employees/${row.id}/qr?download=1`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" /> QR
                    </a>
                    <a
                      href={`/api/employees/${row.id}/qr-card`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50/70 px-2.5 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                      title="Open new BSC ID Card (PDF)"
                    >
                      <IdCard className="h-3.5 w-3.5" /> ID Card
                    </a>
                  </>
                ) : null}
                {permissions.export ? (
                  <a
                    href={`/api/exports?report=profile&format=pdf&employeeId=${row.id}&download=1`}
                    download
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    title="Download complete employee PDF with photo and all sections"
                  >
                    <FileDown className="h-3.5 w-3.5" /> PDF
                  </a>
                ) : null}
                {permissions.delete ? (
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(row)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 transition-colors ml-auto"
                    title={`Delete employee ${row.fullName.toUpperCase()}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}

      {total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
          <div className="flex flex-wrap items-center gap-3 text-slate-600">
            <span>
              Showing <span className="font-medium text-slate-900">{startItem}–{endItem}</span> of{" "}
              <span className="font-medium text-slate-900">{total}</span> employees
            </span>
            <span className="text-slate-400" aria-hidden>|</span>
            <label className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Show</span>
              <Select
                aria-label="Employees per page"
                className="h-8 w-auto min-w-[84px] py-1 text-xs"
                value={String(pageSize)}
                onChange={(e) => apply({ pageSize: e.target.value })}
              >
                {[10, 25, 50, 100, 250, 500, 1000].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </Select>
              <span className="text-xs text-slate-500">per page</span>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">
              Page {page} of {totalPages}
            </span>
            {totalPages > 1 ? (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => apply({ page: String(page - 1) })}>
                  Previous
                </Button>
                <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => apply({ page: String(page + 1) })}>
                  Next
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <Dialog open={!!statusTarget} onOpenChange={(open) => !open && setStatusTarget(null)}>
        <DialogContent title="Change employee status" description={statusTarget ? `${statusTarget.fullName} (${statusTarget.employeeCode})` : ""}>
          <div className="space-y-4">
            <Field label="New status" required>
              <Select value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                <option value="">Select status</option>
                {statuses.map((s) => (
                  <option key={s.code} value={s.code}>{s.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Remarks" hint="Recorded in the employee activity history.">
              <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} className="min-h-[70px]" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setStatusTarget(null)}>Cancel</Button>
              <Button onClick={changeStatus} loading={saving}>Update status</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        recordType="Employee"
        recordName={deleteTarget?.fullName ?? ""}
        recordId={deleteTarget?.employeeCode ?? ""}
        endpoint={`/api/employees/${deleteTarget?.id ?? 0}`}
        typedConfirmation={deleteTarget?.employeeCode ?? ""}
        consequences={["Profile, photographs, documents, QR codes and registration data are removed.", "Loan, payroll and PF/ESI records are kept as legally required; if any exist the employee is anonymised instead."]}
        onDeleted={() => {
          const removedId = deleteTarget?.id;
          if (removedId) setSelectedIds((prev) => prev.filter((id) => id !== removedId));
          setDeleteTarget(null);
          router.refresh();
        }}
      />

      <BulkDeleteDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={`Delete ${selectedIds.length} selected employee(s)?`}
        description="This permanently removes the selected employee profiles, photos, documents, QR tokens and registration records. Employees with loan, payroll, PF/ESI or lunch history are automatically anonymised instead."
        items={rows
          .filter((r) => selectedIds.includes(r.id))
          .map((r) => ({ id: r.id, label: r.fullName.toUpperCase(), sublabel: r.employeeCode }))}
        endpoint="/api/employees/bulk-delete"
        consequences={[
          "Profiles, photographs, documents and QR codes of eligible employees are permanently removed.",
          "Employees with statutory/financial records are anonymised so payroll and loan history stays intact.",
          "Employees outside your access scope are safely skipped.",
        ]}
        onCompleted={() => {
          setSelectedIds([]);
          router.refresh();
        }}
      />
    </div>
  );
}

function PhotoThumb({ row, large }: { row: Row; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  // 0 until a realtime photo update arrives; a Date.now() initial value differs between server and client render.
  const [cacheBuster, setCacheBuster] = useState<number>(0);
  const imgRef = useRef<HTMLImageElement>(null);
  const size = large ? "h-14 w-12" : "h-9 w-9";

  useEffect(() => {
    function onRealtime(e: Event) {
      const custom = e as CustomEvent<{ type: string; payload: { id?: number; timestamp?: number } }>;
      if (custom.detail?.type === "EMPLOYEE_PHOTO_UPDATED" && custom.detail?.payload?.id === row.id) {
        setFailed(false);
        setCacheBuster(custom.detail.payload.timestamp ?? Date.now());
      }
    }
    window.addEventListener("bsc:realtime", onRealtime);
    return () => window.removeEventListener("bsc:realtime", onRealtime);
  }, [row.id]);

  useEffect(() => {
    if (imgRef.current && imgRef.current.complete) {
      if (imgRef.current.naturalWidth <= 1 || imgRef.current.naturalHeight <= 1) {
        setFailed(true);
      }
    }
  }, [row.id, cacheBuster]);

  if (!row.photoPath || failed) {
    return (
      <div className={cn("flex shrink-0 items-center justify-center rounded-md bg-brand-50 text-xs font-semibold text-brand-700", size)}>
        {initials(row.fullName)}
      </div>
    );
  }
  return (

    <img
      ref={imgRef}
      src={`/api/employees/${row.id}/photo?size=${large ? 112 : 72}${cacheBuster ? `&t=${cacheBuster}` : ""}`}
      loading="lazy"
      decoding="async"
      alt={row.fullName.toUpperCase()}
      onError={() => setFailed(true)}
      onLoad={(e) => {
        if (e.currentTarget.naturalWidth <= 1 || e.currentTarget.naturalHeight <= 1) {
          setFailed(true);
        }
      }}
      className={cn("shrink-0 rounded-md border border-slate-200 object-cover", size)}
    />
  );
}
