"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Ban,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  RefreshCcw,
  Search,
  Undo2,
  X,
  FileCheck2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/card";
import { formatDate, formatDateTime } from "@bsc/backend/lib/format";

export type RejectedRecord = {
  id: number;
  referenceNo: string;
  fullName: string;
  guardianRelation?: string | null;
  fatherName: string;
  mobile: string;
  email: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  currentAddress: string;
  permanentAddress: string | null;
  createdAt: string;
  reviewedAt: string | null;
  hrRemarks: string | null;
  department: { id: number; name: string } | null;
  section: { id: number; name: string } | null;
  location: { id: number; name: string; code: string } | null;
  designation: { id: number; name: string } | null;
  reviewedBy: { id: number; name: string; email: string } | null;
  documents: { id: number; title: string; fileName: string; mimeType: string; size: number }[];
};

export function RejectedRecordsView({
  rows,
  canReview,
  locations,
  departments,
  filters,
  total,
  page,
  pageSize,
}: {
  rows: RejectedRecord[];
  canReview: boolean;
  locations: { id: number; name: string; code: string }[];
  departments: { id: number; name: string }[];
  filters: Record<string, string>;
  total: number;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const [selectedRecord, setSelectedRecord] = useState<RejectedRecord | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<RejectedRecord | null>(null);
  const [restoreReason, setRestoreReason] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [search, setSearch] = useState(filters.q ?? "");
  const [reasonFilter, setReasonFilter] = useState(filters.reason ?? "");

  function applyFilters(next: Record<string, string>) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    for (const [key, value] of Object.entries(merged)) {
      if (value) params.set(key, value);
    }
    if (!("page" in next)) params.delete("page");
    router.push(`/dashboard/rejected-records?${params.toString()}`);
  }

  async function handleRestore() {
    if (!restoreTarget) return;
    if (restoreReason.trim().length < 3) {
      toast.error("Please provide a justification for reconsidering this record");
      return;
    }

    setRestoring(true);
    try {
      const res = await fetch(`/api/registrations/${restoreTarget.id}/reconsider`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({ reason: restoreReason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to restore record");
      }
      toast.success("Record restored to Pending Verification queue");
      setRestoreTarget(null);
      setRestoreReason("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Failed to restore record");
    } finally {
      setRestoring(false);
    }
  }

  function exportFilteredPdf() {
    const params = new URLSearchParams();
    params.set("report", "rejected-list");
    params.set("format", "pdf");
    for (const [k, v] of Object.entries(filters)) {
      if (v) params.set(k, v);
    }
    window.open(`/api/exports?${params.toString()}`, "_blank");
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      {/* Search and Filters Bar */}
      <div className="card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2 lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Name, mobile, reference or keyword"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyFilters({ q: search })}
            />
          </div>

          <Select
            value={filters.locationId ?? ""}
            onChange={(e) => applyFilters({ locationId: e.target.value })}
          >
            <option value="">All Locations</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name} ({loc.code})
              </option>
            ))}
          </Select>

          <Select
            value={filters.departmentId ?? ""}
            onChange={(e) => applyFilters({ departmentId: e.target.value })}
          >
            <option value="">All Departments</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </Select>

          <div className="flex gap-2">
            <Button
              variant="outline"
              className="w-full flex items-center justify-center gap-1.5"
              onClick={exportFilteredPdf}
            >
              <Download className="h-4 w-4 text-brand-600" />
              <span>Export PDF</span>
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span className="font-medium text-slate-700">Filter by Rejection Date:</span>
          <Input
            type="date"
            className="w-auto py-1 text-xs"
            value={filters.from ?? ""}
            onChange={(e) => applyFilters({ from: e.target.value })}
          />
          <span>to</span>
          <Input
            type="date"
            className="w-auto py-1 text-xs"
            value={filters.to ?? ""}
            onChange={(e) => applyFilters({ to: e.target.value })}
          />
          <Input
            placeholder="Filter by Rejection Reason..."
            className="w-48 py-1 text-xs"
            value={reasonFilter}
            onChange={(e) => setReasonFilter(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && applyFilters({ reason: reasonFilter })}
          />
          {(filters.q || filters.locationId || filters.departmentId || filters.from || filters.to || filters.reason) && (
            <Button
              variant="ghost"
              size="sm"
              className="text-xs text-brand-600"
              onClick={() => {
                setSearch("");
                setReasonFilter("");
                router.push("/dashboard/rejected-records");
              }}
            >
              Reset Filters
            </Button>
          )}
        </div>
      </div>

      {/* Main Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-700">
              <tr>
                <th className="px-4 py-3">Reference No</th>
                <th className="px-4 py-3">Candidate Name</th>
                <th className="px-4 py-3">Location & Dept</th>
                <th className="px-4 py-3">Submission Date</th>
                <th className="px-4 py-3">Rejection Date & Time</th>
                <th className="px-4 py-3">Rejected By</th>
                <th className="px-4 py-3">Rejection Reason</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8">
                    <EmptyState
                      icon={<Ban className="h-8 w-8 text-slate-300" />}
                      title="No rejected records found"
                      description="No records match your selected filtering criteria."
                    />
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-mono font-bold text-brand-800">
                      {row.referenceNo}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{row.fullName}</p>
                      <p className="text-[11px] text-slate-500">{row.mobile}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">
                        {row.location?.name || "All Locations"}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {row.department?.name || "—"}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDate(row.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-rose-700 font-medium">
                      {row.reviewedAt ? formatDateTime(row.reviewedAt) : "—"}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {row.reviewedBy?.name || "HR Admin"}
                    </td>
                    <td className="px-4 py-3 max-w-xs truncate text-slate-700" title={row.hrRemarks || ""}>
                      <span className="inline-block rounded bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-800 border border-rose-200">
                        {row.hrRemarks || "Criteria not met"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-slate-600 hover:text-brand-700"
                          title="View Details"
                          onClick={() => setSelectedRecord(row)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <a
                          href={`/api/exports?report=rejected-record&id=${row.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center justify-center rounded-md px-2 text-slate-600 hover:bg-slate-100 hover:text-brand-700"
                          title="Download Dossier PDF"
                        >
                          <FileText className="h-4 w-4" />
                        </a>
                        {canReview && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5 text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                            onClick={() => {
                              setRestoreTarget(row);
                              setRestoreReason("");
                            }}
                          >
                            <Undo2 className="h-3.5 w-3.5 mr-1" />
                            Restore
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {total > pageSize && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Showing {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, total)} of {total} records
            </span>
            <div className="flex gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => applyFilters({ page: String(page - 1) })}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => applyFilters({ page: String(page + 1) })}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Details Modal */}
      {selectedRecord && (
        <Dialog open={Boolean(selectedRecord)} onOpenChange={() => setSelectedRecord(null)}>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Rejected Record Dossier</h3>
                <p className="text-xs text-slate-500">Reference: {selectedRecord.referenceNo}</p>
              </div>
              <span className="rounded bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-800">
                REJECTED
              </span>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3">
                <p className="font-semibold text-rose-900">Rejection Information</p>
                <div className="mt-1.5 grid grid-cols-2 gap-2 text-slate-700">
                  <div>
                    <span className="text-slate-500">Rejected Date:</span>{" "}
                    {selectedRecord.reviewedAt ? formatDateTime(selectedRecord.reviewedAt) : "—"}
                  </div>
                  <div>
                    <span className="text-slate-500">Rejected By:</span>{" "}
                    {selectedRecord.reviewedBy?.name || "HR Admin"}
                  </div>
                  <div className="col-span-2 mt-1">
                    <span className="font-medium text-slate-500">Reason / Remarks:</span>
                    <p className="mt-0.5 rounded bg-white p-2 text-rose-900 border border-rose-200">
                      {selectedRecord.hrRemarks || "No remarks provided"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-500">Full Name:</span>{" "}
                  <span className="font-semibold text-slate-900">{selectedRecord.fullName}</span>
                </div>
                <div>
                  <span className="text-slate-500">
                    {selectedRecord.guardianRelation === "HUSBAND" ? "Husband Name:" : "Father Name:"}
                  </span>{" "}
                  <span className="font-semibold text-slate-900">{selectedRecord.fatherName}</span>
                </div>
                <div>
                  <span className="text-slate-500">Mobile:</span> {selectedRecord.mobile}
                </div>
                <div>
                  <span className="text-slate-500">Email:</span> {selectedRecord.email || "—"}
                </div>
                <div>
                  <span className="text-slate-500">Location:</span>{" "}
                  {selectedRecord.location?.name || "—"}
                </div>
                <div>
                  <span className="text-slate-500">Department:</span>{" "}
                  {selectedRecord.department?.name || "—"}
                </div>
                <div className="col-span-2">
                  <span className="text-slate-500">Current Address:</span>{" "}
                  <p className="mt-0.5 text-slate-800">{selectedRecord.currentAddress}</p>
                </div>
              </div>

              {selectedRecord.documents && selectedRecord.documents.length > 0 && (
                <div className="border-t pt-3">
                  <p className="font-semibold text-slate-900 mb-2">Attached Documents</p>
                  <ul className="space-y-1.5">
                    {selectedRecord.documents.map((doc) => (
                      <li key={doc.id} className="flex items-center justify-between rounded bg-slate-50 p-2">
                        <span className="font-medium text-slate-700">{doc.title}</span>
                        <span className="text-[11px] text-slate-500">{doc.fileName}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t pt-3">
              <a
                href={`/api/exports?report=rejected-record&id=${selectedRecord.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Download Official PDF
              </a>
              <Button variant="outline" size="sm" onClick={() => setSelectedRecord(null)}>
                Close
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Reconsider / Restore Confirmation Dialog */}
      {restoreTarget && (
        <Dialog open={Boolean(restoreTarget)} onOpenChange={() => setRestoreTarget(null)}>
          <DialogContent className="max-w-md">
            <div className="flex items-center gap-2 text-emerald-700 border-b pb-3">
              <Undo2 className="h-5 w-5" />
              <h3 className="font-bold text-slate-900">Reconsider & Restore Record</h3>
            </div>
            <p className="text-xs text-slate-600 mt-2">
              Are you sure you want to restore{" "}
              <strong className="text-slate-900">{restoreTarget.fullName}</strong> (
              <span className="font-mono">{restoreTarget.referenceNo}</span>)? This will move the record back to the
              Pending Verification queue for re-evaluation.
            </p>

            <div className="mt-3">
              <label className="text-xs font-semibold text-slate-700">
                Reconsideration Justification <span className="text-red-500">*</span>
              </label>
              <Textarea
                className="mt-1 text-xs"
                rows={3}
                placeholder="State the justification for restoring this candidate (e.g. updated documents submitted, re-interview approved)..."
                value={restoreReason}
                onChange={(e) => setRestoreReason(e.target.value)}
              />
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setRestoreTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={restoring}
                onClick={handleRestore}
              >
                {restoring ? "Restoring..." : "Confirm & Restore"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
