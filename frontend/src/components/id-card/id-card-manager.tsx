"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Eye, FileSpreadsheet, FileText, IdCard, Layers, Loader2, Printer, QrCode, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { CardSidePreview, fileNameFromResponse, triggerDownload } from "./card-preview";
import { SectionIdCardExportButton } from "@/components/masters/section-id-card-export";
import { QrStatusBadge, QrStatusPanel } from "./qr-status-panel";

export type IdCardRow = {
  id: number;
  employeeCode: string;
  fullName: string;
  hasPhoto: boolean;
  statusCode: string;
  designation: string | null;
  department: string | null;
  location: string | null;
  locationCode: string | null;
  qrStatus: "ACTIVE" | "REVOKED" | "NONE";
  lastScannedAt: string | null;
  scanCount: number;
  version: string;
};

type BulkKind = "sheet" | "cards" | "zip";

export function IdCardManager({
  rows,
  total,
  page,
  pageSize,
  filters,
  locations,
  sections,
  statuses,
  canPrint,
  canManageQr,
  canExport,
}: {
  rows: IdCardRow[];
  total: number;
  page: number;
  pageSize: number;
  filters: Record<string, string>;
  locations: { id: number; name: string; code: string }[];
  sections: { id: number; name: string }[];
  statuses: { code: string; name: string }[];
  canPrint: boolean;
  canManageQr: boolean;
  canExport: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState(filters.q ?? "");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [preview, setPreview] = useState<IdCardRow | null>(null);
  const [previewVersion, setPreviewVersion] = useState("");
  const [bulkBusy, setBulkBusy] = useState<BulkKind | null>(null);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // Selection is per page of results; clear it when the list changes.
  const rowKey = rows.map((r) => r.id).join(",");
  useEffect(() => setSelected(new Set()), [rowKey]);

  function apply(next: Record<string, string>) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    if (!("page" in next)) delete merged.page;
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    router.push(`/dashboard/qr-cards${params.size ? `?${params}` : ""}`);
  }

  // Search as you type (debounced).
  useEffect(() => {
    if ((filters.q ?? "") === search) return;
    const t = setTimeout(() => apply({ q: search.trim() }), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function bulk(kind: BulkKind) {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBulkBusy(kind);
    const body = kind === "zip" ? { ids, format: "zip", layout: "press" } : { ids, format: "pdf", layout: kind === "sheet" ? "sheet" : "press" };
    try {
      const res = await fetch("/api/employees/bulk-id-cards", {
        method: "POST",
        headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({ ...body, side: "both" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? "Card generation failed");
      }
      const blob = await res.blob();
      triggerDownload(blob, fileNameFromResponse(res, kind === "zip" ? "BSC_ID_Cards.zip" : "BSC_ID_Cards.pdf"));
      const skipped = Number(res.headers.get("x-cards-skipped") ?? 0);
      const generated = Number(res.headers.get("x-cards-generated") ?? ids.length);
      if (skipped > 0) toast.warning(`${generated} card(s) generated. ${skipped} skipped because they have no active QR code.`);
      else toast.success(`${generated} card(s) generated`);
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBulkBusy(null);
    }
  }

  const exportHref = (format: "csv" | "xlsx" | "pdf") => {
    const params = new URLSearchParams({ format });
    if (selected.size > 0) params.set("ids", [...selected].join(","));
    else for (const k of ["q", "locationId", "sectionId", "statusCode", "qr"]) if (filters[k]) params.set(k, filters[k]);
    return `/api/id-cards/export?${params}`;
  };

  const filteredPrintHref = (format: "pdf" | "zip", layout: "sheet" | "press" = "sheet") => {
    const params = new URLSearchParams({ format, layout, side: "both" });
    for (const k of ["q", "locationId", "sectionId", "statusCode"]) if (filters[k]) params.set(k, filters[k]);
    return `/api/employees/bulk-id-cards?${params}`;
  };

  const counts = useMemo(() => ({ selected: selected.size }), [selected]);

  function openRow(e: React.MouseEvent | React.KeyboardEvent, row: IdCardRow) {
    // Clicks on links, buttons and checkboxes keep their own behaviour.
    if ((e.target as HTMLElement).closest("a,button,input,label")) return;
    router.push(`/dashboard/employees/${row.id}`);
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="card grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_165px_165px_155px_155px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder="Exact Employee ID, full name, or mobile" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search employees" />
        </div>
        <Select value={filters.locationId ?? ""} onChange={(e) => apply({ locationId: e.target.value })} aria-label="Filter by location">
          <option value="">All locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} ({l.code})
            </option>
          ))}
        </Select>
        <Select value={filters.sectionId ?? ""} onChange={(e) => apply({ sectionId: e.target.value })} aria-label="Filter by section">
          <option value="">All sections</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select value={filters.statusCode ?? ""} onChange={(e) => apply({ statusCode: e.target.value })} aria-label="Filter by employee status">
          <option value="">All employee statuses</option>
          {statuses.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select value={filters.qr ?? ""} onChange={(e) => apply({ qr: e.target.value })} aria-label="Filter by QR status">
          <option value="">Any QR status</option>
          <option value="active">QR active</option>
          <option value="revoked">QR revoked</option>
          <option value="none">No QR issued</option>
        </Select>
        {Object.keys(filters).some((k) => k !== "page" && filters[k]) ? (
          <Button variant="ghost" onClick={() => router.push("/dashboard/qr-cards")}>
            <X className="h-4 w-4" /> Clear
          </Button>
        ) : (
          <span className="hidden lg:block" />
        )}
      </div>

      {/* Bulk actions */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="mr-auto text-slate-600">
          {total} employee(s){counts.selected ? ` · ${counts.selected} selected` : ""}
        </span>
        {canPrint ? (
          <>
            <Button size="sm" onClick={() => bulk("sheet")} disabled={!counts.selected || bulkBusy !== null} loading={bulkBusy === "sheet"} title="Actual-size cards on A4 sheets, fronts and mirrored backs">
              <Layers className="h-3.5 w-3.5" /> A4 print sheets
            </Button>
            <Button size="sm" variant="outline" onClick={() => bulk("cards")} disabled={!counts.selected || bulkBusy !== null} loading={bulkBusy === "cards"} title="One press-ready page per card side (bleed + crop marks)">
              <FileText className="h-3.5 w-3.5" /> Press-ready PDF
            </Button>
            <Button size="sm" variant="outline" onClick={() => bulk("zip")} disabled={!counts.selected || bulkBusy !== null} loading={bulkBusy === "zip"}>
              <Download className="h-3.5 w-3.5" /> ZIP (one PDF each)
            </Button>
            {!counts.selected && total > 0 && (filters.locationId || filters.sectionId || filters.statusCode || filters.q) ? (
              <a
                href={filteredPrintHref("pdf", "sheet")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-brand-300 bg-brand-50 px-3 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                title="Generate A4 print sheets of the approved ID card for all matching employees"
              >
                <Layers className="h-3.5 w-3.5" /> Print Filtered ({total})
              </a>
            ) : null}
          </>
        ) : null}
        {canExport ? (
          <>
            <SectionIdCardExportButton size="sm" variant="outline" />
            <a href={exportHref("csv")} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <FileSpreadsheet className="h-3.5 w-3.5" /> CSV
            </a>
            <a href={exportHref("xlsx")} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
            </a>
            <a
              href={exportHref("pdf")}
              download
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100"
              title="Download ID card records PDF with photos, QR codes, Employee IDs and sections in ascending order"
            >
              <FileText className="h-3.5 w-3.5 text-rose-600" /> PDF
            </a>
          </>
        ) : null}
      </div>
      {canPrint && !counts.selected && rows.length > 0 ? (
        <p className="-mt-2 text-xs text-slate-500">Select employees with the checkboxes to generate their cards in bulk. Exports use the current filters when nothing is selected.</p>
      ) : null}

      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IdCard className="h-10 w-10" />}
            title={filters.q ? "No Employee Found" : "No employees found"}
            description={
              filters.q
                ? `No exact employee record matches "${filters.q}". Enter the exact Employee ID, full name, or registered mobile number.`
                : "Change the filters, or approve an employee registration to issue an ID card."
            }
          />
        </Card>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                      aria-label="Select all on this page"
                    />
                  </th>
                  <th className="px-3 py-3">Employee</th>
                  <th className="px-3 py-3">Designation</th>
                  <th className="px-3 py-3">Location</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">QR</th>
                  <th className="px-3 py-3 text-right">Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    tabIndex={0}
                    aria-label={`Open ${row.fullName}`}
                    onClick={(e) => openRow(e, row)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.target === e.currentTarget) openRow(e, row);
                    }}
                    className={`cursor-pointer outline-none transition hover:bg-slate-50 focus-visible:bg-brand-50 ${selected.has(row.id) ? "bg-brand-50/60" : ""}`}
                  >
                    <td className="px-3 py-2.5">
                      <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={selected.has(row.id)} onChange={() => toggle(row.id)} aria-label={`Select ${row.fullName}`} />
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-3">
                        <Link href={`/dashboard/employees/${row.id}`} className="shrink-0" aria-label={`${row.fullName} photograph`}>
                          {row.hasPhoto ? (
                            <img src={`/api/employees/${row.id}/photo?size=96&v=${row.version}`} alt="" width={40} height={40} loading="lazy" decoding="async" className="h-10 w-10 rounded-full object-cover ring-1 ring-slate-200" />
                          ) : (
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-500">
                              {row.fullName.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}
                            </span>
                          )}
                        </Link>
                        <div className="min-w-0">
                          <Link href={`/dashboard/employees/${row.id}`} className="block truncate font-semibold text-slate-900 hover:text-brand-700">
                            {row.fullName}
                          </Link>
                          <Link href={`/dashboard/employees/${row.id}`} className="font-mono text-xs text-slate-500 hover:text-brand-700">
                            {row.employeeCode}
                          </Link>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{row.designation ?? <span className="text-slate-400">—</span>}</td>
                    <td className="px-3 py-2.5 text-slate-700">{row.location ? `${row.location}` : <span className="text-slate-400">—</span>}</td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={row.statusCode} />
                    </td>
                    <td className="px-3 py-2.5">
                      <QrStatusBadge status={row.qrStatus} />
                      {row.scanCount > 0 ? <p className="mt-0.5 text-[11px] text-slate-500">{row.scanCount} scan(s)</p> : null}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => { setPreview(row); setPreviewVersion(row.version); }} aria-label={`Preview card of ${row.fullName}`}>
                          <Eye className="h-3.5 w-3.5" /> Preview
                        </Button>
                        {canPrint ? (
                          <a
                            href={`/api/employees/${row.id}/qr-card?side=both&layout=press&download=1`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            title={row.qrStatus === "ACTIVE" ? "Download print-ready PDF" : canManageQr ? "A QR code will be issued automatically" : "No active QR code"}
                          >
                            <Download className="h-3.5 w-3.5" /> PDF
                          </a>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {totalPages > 1 ? (
        <nav className="flex items-center justify-between text-sm" aria-label="Pagination">
          <span className="text-slate-500">
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => apply({ page: String(page - 1) })}>
              Previous
            </Button>
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => apply({ page: String(page + 1) })}>
              Next
            </Button>
          </div>
        </nav>
      ) : null}

      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        {preview ? (
          <DialogContent className="max-w-4xl" title={`${preview.fullName} — ${preview.employeeCode}`} description={[preview.designation, preview.location].filter(Boolean).join(" · ")}>
            <div className="grid gap-5 md:grid-cols-[1fr_260px]">
              <div className="flex flex-wrap justify-center gap-5 rounded-xl bg-slate-50 p-4">
                <CardSidePreview employeeId={preview.id} side="front" version={previewVersion} scale={1.15} />
                <CardSidePreview employeeId={preview.id} side="back" version={previewVersion} scale={1.15} />
              </div>
              <div className="space-y-3">
                <QrStatusPanel employeeId={preview.id} canManage={canManageQr} onChanged={() => { setPreviewVersion(String(Date.now())); router.refresh(); }} />
                <div className="grid gap-2">
                  <Link href={`/dashboard/employees/${preview.id}/card`} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-3 text-xs font-semibold text-white hover:bg-brand-800">
                    <IdCard className="h-3.5 w-3.5" /> Open card view
                  </Link>
                  {canPrint ? (
                    <a href={`/api/employees/${preview.id}/qr-card?side=both&layout=card`} target="_blank" rel="noopener" className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <Printer className="h-3.5 w-3.5" /> Print (actual size)
                    </a>
                  ) : null}
                  <Link href={`/dashboard/employees/${preview.id}`} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <QrCode className="h-3.5 w-3.5" /> Full employee record
                  </Link>
                </div>
              </div>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>

      {bulkBusy ? (
        <div role="status" className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-xl bg-raw-slate-900 px-4 py-3 text-sm text-white shadow-overlay ring-1 ring-white/15">
          <Loader2 className="h-4 w-4 animate-spin" /> Generating {counts.selected} card(s)…
        </div>
      ) : null}
    </div>
  );
}
