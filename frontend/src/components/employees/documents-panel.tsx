"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CheckCircle2,
  Download,
  Eye,
  FilePlus2,
  History,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, formatDateTime, fileSize } from "@/lib/format";

export type DocumentRow = {
  id: number;
  title: string;
  description: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  version: number;
  versionGroupId: string;
  isCurrent: boolean;
  verificationStatus: string;
  hrRemarks: string | null;
  uploadedAt: string;
  uploadedBy: { name: string } | null;
  verifiedBy: { name: string } | null;
  category: { id: number; name: string };
};

export function DocumentsPanel({
  employeeId,
  documents,
  categories,
  permissions,
}: {
  employeeId: number;
  documents: DocumentRow[];
  categories: { id: number; name: string }[];
  permissions: { upload: boolean; verify: boolean; delete: boolean };
}) {
  const router = useRouter();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<DocumentRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentRow | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ title: "", categoryId: "", description: "" });
  const [file, setFile] = useState<File | null>(null);
  const [review, setReview] = useState({ status: "VERIFIED", remarks: "" });
  const fileRef = useRef<HTMLInputElement>(null);

  const current = useMemo(() => documents.filter((d) => d.isCurrent), [documents]);
  const history = useMemo(() => documents.filter((d) => !d.isCurrent), [documents]);
  const grouped = useMemo(() => {
    const map = new Map<string, DocumentRow[]>();
    for (const category of categories) {
      map.set(category.name, current.filter((d) => d.category.id === category.id));
    }
    return map;
  }, [current, categories]);

  function resetUpload() {
    setForm({ title: "", categoryId: "", description: "" });
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function upload() {
    if (!file) {
      toast.error("Select a file to upload");
      return;
    }
    if (!form.categoryId) {
      toast.error("Select a document category");
      return;
    }
    if (form.title.trim().length < 2) {
      toast.error("Enter a document title");
      return;
    }
    setUploading(true);
    const body = new FormData();
    body.append("file", file);
    body.append("title", form.title.trim());
    body.append("categoryId", form.categoryId);
    body.append("description", form.description);
    const res = await fetch(`/api/employees/${employeeId}/documents`, {
      method: "POST",
      headers: { "x-requested-with": "bsc-hrms" },
      body,
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setUploading(false);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Upload failed");
      return;
    }
    toast.success("Document uploaded and queued for verification");
    setUploadOpen(false);
    resetUpload();
    router.refresh();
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

  async function remove() {
    if (!deleteTarget) return;
    setSaving(true);
    const res = await fetch(`/api/documents/${deleteTarget.id}`, {
      method: "DELETE",
      headers: { "x-requested-with": "bsc-hrms" },
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not delete the document");
      return;
    }
    toast.success("Document deleted");
    setDeleteTarget(null);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Digital Employee Documents</h2>
          <p className="text-xs text-slate-500">
            {current.length} active document(s) · {current.filter((d) => d.verificationStatus === "PENDING").length} pending verification
          </p>
        </div>
        {permissions.upload ? (
          <Button size="sm" onClick={() => setUploadOpen(true)}>
            <Upload className="h-4 w-4" /> Upload document
          </Button>
        ) : null}
      </div>

      {current.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FilePlus2 className="h-10 w-10" />}
            title="No documents uploaded yet"
            description="Upload identity, education, employment and bank documents. Every upload is versioned and verified by HR."
            action={permissions.upload ? <Button onClick={() => setUploadOpen(true)}>Upload first document</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {[...grouped.entries()].map(([categoryName, docs]) => (
            <Card key={categoryName}>
              <CardHeader
                title={categoryName}
                description={`${docs.length} document(s)`}
                action={docs.length === 0 ? <Badge tone="slate">Missing</Badge> : null}
              />
              {docs.length ? (
                <div className="divide-y divide-slate-100">
                  {docs.map((doc) => {
                    const versions = history.filter((h) => h.versionGroupId === doc.versionGroupId);
                    return (
                      <div key={doc.id} className="px-5 py-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-medium text-slate-900">{doc.title}</p>
                              <Badge tone="slate">v{doc.version}</Badge>
                              <StatusBadge status={doc.verificationStatus} />
                            </div>
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {doc.fileName} · {fileSize(doc.size)} · uploaded {formatDate(doc.uploadedAt)}
                              {doc.uploadedBy ? ` by ${doc.uploadedBy.name}` : ""}
                            </p>
                            {doc.description ? <p className="mt-1 text-xs text-slate-500">{doc.description}</p> : null}
                            {doc.hrRemarks ? (
                              <p className="mt-1 text-xs text-amber-700">HR remark: {doc.hrRemarks}</p>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <a
                              href={`/api/documents/${doc.id}/file`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3.5 w-3.5" /> Preview
                            </a>
                            <a
                              href={`/api/documents/${doc.id}/file?download=1`}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Download className="h-3.5 w-3.5" /> Download
                            </a>
                            {permissions.verify ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setReviewTarget(doc);
                                  setReview({ status: doc.verificationStatus === "VERIFIED" ? "REJECTED" : "VERIFIED", remarks: doc.hrRemarks ?? "" });
                                }}
                              >
                                Verify
                              </Button>
                            ) : null}
                            {permissions.delete ? (
                              <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(doc)}>
                                <Trash2 className="h-3.5 w-3.5 text-red-600" />
                              </Button>
                            ) : null}
                          </div>
                        </div>
                        {versions.length ? (
                          <div className="mt-2">
                            <button
                              className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"
                              onClick={() => setHistoryFor(historyFor === doc.versionGroupId ? null : doc.versionGroupId)}
                            >
                              <History className="h-3.5 w-3.5" />
                              {versions.length} previous version(s)
                            </button>
                            {historyFor === doc.versionGroupId ? (
                              <div className="mt-2 space-y-1 rounded-lg bg-slate-50 px-3 py-2">
                                {versions
                                  .sort((a, b) => b.version - a.version)
                                  .map((v) => (
                                    <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                                      <span>
                                        v{v.version} · {formatDateTime(v.uploadedAt)} · {v.verificationStatus}
                                      </span>
                                      <a href={`/api/documents/${v.id}/file`} target="_blank" rel="noreferrer" className="font-medium text-brand-700 hover:underline">
                                        View
                                      </a>
                                    </div>
                                  ))}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <Dialog open={uploadOpen} onOpenChange={(open) => { setUploadOpen(open); if (!open) resetUpload(); }}>
        <DialogContent title="Upload employee document" description="PDF, JPG, PNG or WEBP · maximum 15 MB. Replacing an existing title creates a new version.">
          <div className="space-y-4">
            <Field label="Document category" required>
              <Select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                <option value="">Select category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Document title" required hint="Use the same title to upload a new version of an existing document.">
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Aadhaar card, SSLC marksheet" />
            </Field>
            <Field label="Description">
              <Textarea className="min-h-[60px]" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <Field label="File" required>
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-700 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-brand-800"
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setUploadOpen(false)}>Cancel</Button>
              <Button onClick={upload} loading={uploading}>Upload document</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!reviewTarget} onOpenChange={(open) => !open && setReviewTarget(null)}>
        <DialogContent title="Document verification" description={reviewTarget?.title}>
          <div className="space-y-4">
            <Field label="Verification status" required>
              <Select value={review.status} onChange={(e) => setReview({ ...review, status: e.target.value })}>
                <option value="VERIFIED">Verified</option>
                <option value="PENDING">Pending</option>
                <option value="REJECTED">Rejected</option>
              </Select>
            </Field>
            <Field label="HR remarks" hint="Required when rejecting a document.">
              <Textarea className="min-h-[70px]" value={review.remarks} onChange={(e) => setReview({ ...review, remarks: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReviewTarget(null)}>Cancel</Button>
              <Button onClick={saveReview} loading={saving} variant={review.status === "REJECTED" ? "danger" : "success"}>
                {review.status === "REJECTED" ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                Save verification
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete document?"
        description={`"${deleteTarget?.title ?? ""}" will be removed from this employee's records. This action is audited.`}
        confirmLabel="Delete document"
        onConfirm={remove}
        loading={saving}
      />
    </div>
  );
}
