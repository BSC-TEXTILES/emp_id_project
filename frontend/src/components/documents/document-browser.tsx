"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Eye, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, fileSize } from "@/lib/format";

type Row = {
  id: number;
  title: string;
  fileName: string;
  size: number;
  version: number;
  verificationStatus: string;
  hrRemarks: string | null;
  uploadedAt: string;
  employee: { id: number; employeeCode: string; fullName: string };
  category: { name: string };
  uploadedBy: { name: string } | null;
};

export function DocumentBrowser({
  rows,
  categories,
  filters,
  total,
  page,
  pageSize,
  canVerify,
}: {
  rows: Row[];
  categories: { id: number; name: string }[];
  filters: Record<string, string>;
  total: number;
  page: number;
  pageSize: number;
  canVerify: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState(filters.q ?? "");
  const [reviewTarget, setReviewTarget] = useState<Row | null>(null);
  const [review, setReview] = useState({ status: "VERIFIED", remarks: "" });
  const [saving, setSaving] = useState(false);

  function apply(next: Record<string, string>) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    if (!("page" in next)) params.delete("page");
    router.push(`/dashboard/documents?${params.toString()}`);
  }

  async function saveReview() {
    if (!reviewTarget) return;
    if (review.status === "REJECTED" && review.remarks.trim().length < 3) {
      toast.error("Add a remark explaining the rejection");
      return;
    }
    setSaving(true);
    const res = await fetch(`/api/documents/${reviewTarget.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify({ verificationStatus: review.status, hrRemarks: review.remarks || undefined }),
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not update the document");
      return;
    }
    toast.success("Document verification updated");
    setReviewTarget(null);
    router.refresh();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap gap-2 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            className="pl-9"
            placeholder="Search document, employee name or ID"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && apply({ q: search })}
          />
        </div>
        <Select className="w-48" value={filters.status ?? ""} onChange={(e) => apply({ status: e.target.value })}>
          <option value="">All verification statuses</option>
          <option value="PENDING">Pending</option>
          <option value="VERIFIED">Verified</option>
          <option value="REJECTED">Rejected</option>
        </Select>
        <Select className="w-56" value={filters.categoryId ?? ""} onChange={(e) => apply({ categoryId: e.target.value })}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
        <Button variant="outline" onClick={() => apply({ q: search })}>Search</Button>
        <span className="ml-auto self-center text-xs text-slate-500">{total} document(s)</span>
      </div>

      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No documents found" description="Upload documents from an employee profile. They appear here for verification." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Uploaded</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="table-cell">
                      <p className="font-medium text-slate-900">{row.title}</p>
                      <p className="text-xs text-slate-500">{row.fileName} · {fileSize(row.size)}</p>
                    </td>
                    <td className="table-cell">
                      <Link href={`/dashboard/employees/${row.employee.id}?tab=documents`} className="font-medium text-brand-700 hover:underline">
                        {row.employee.fullName}
                      </Link>
                      <p className="font-mono text-xs text-slate-500">{row.employee.employeeCode}</p>
                    </td>
                    <td className="table-cell">{row.category.name}</td>
                    <td className="table-cell">v{row.version}</td>
                    <td className="table-cell">
                      {formatDate(row.uploadedAt)}
                      <p className="text-xs text-slate-500">{row.uploadedBy?.name ?? "—"}</p>
                    </td>
                    <td className="table-cell"><StatusBadge status={row.verificationStatus} /></td>
                    <td className="table-cell">
                      <div className="flex items-center justify-end gap-1">
                        <a href={`/api/documents/${row.id}/file`} target="_blank" rel="noreferrer" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" title="Preview">
                          <Eye className="h-4 w-4" />
                        </a>
                        <a href={`/api/documents/${row.id}/file?download=1`} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" title="Download">
                          <Download className="h-4 w-4" />
                        </a>
                        {canVerify ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReviewTarget(row);
                              setReview({ status: row.verificationStatus === "VERIFIED" ? "REJECTED" : "VERIFIED", remarks: row.hrRemarks ?? "" });
                            }}
                          >
                            Verify
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 ? (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm">
            <span className="text-slate-500">Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => apply({ page: String(page - 1) })}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => apply({ page: String(page + 1) })}>Next</Button>
            </div>
          </div>
        ) : null}
      </Card>

      <Dialog open={!!reviewTarget} onOpenChange={(open) => !open && setReviewTarget(null)}>
        <DialogContent title="Verify document" description={`${reviewTarget?.employee.fullName ?? ""} — ${reviewTarget?.title ?? ""}`}>
          <div className="space-y-4">
            <Field label="Verification status" required>
              <Select value={review.status} onChange={(e) => setReview({ ...review, status: e.target.value })}>
                <option value="VERIFIED">Verified</option>
                <option value="PENDING">Pending</option>
                <option value="REJECTED">Rejected</option>
              </Select>
            </Field>
            <Field label="HR remarks" hint="Required when rejecting.">
              <Textarea className="min-h-[70px]" value={review.remarks} onChange={(e) => setReview({ ...review, remarks: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReviewTarget(null)}>Cancel</Button>
              <Button onClick={saveReview} loading={saving} variant={review.status === "REJECTED" ? "danger" : "success"}>Save verification</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
