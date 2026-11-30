"use client";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Document = {
  id: number;
  name: string;
  category: string;
  status: string;
  deletedAt: string | null;
  loan: { id: number; reference: string; employee: { fullName: string; employeeCode: string } };
  versions: {
    version: number;
    size: number;
    mimeType: string;
    createdAt: string;
    remarks?: string;
    uploadedBy?: { id: number; name: string; roleCode: string };
  }[];
};

export function LoanDocuments({ permissions }: { permissions: string[] }) {
  const [rows, setRows] = useState<Document[]>([]);
  const [q, setQ] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [replacement, setReplacement] = useState<Document | null>(null);
  const [editMeta, setEditMeta] = useState<Document | null>(null);
  const [historyDoc, setHistoryDoc] = useState<Document | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const url = `/api/loan-documents?q=${encodeURIComponent(q)}${showArchived ? "&archived=1" : ""}`;
      const r = await fetch(url);
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setRows(d.documents);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [q, showArchived]);

  useEffect(() => {
    void load();
  }, [load]);

  async function openHistory(docId: number) {
    try {
      const r = await fetch(`/api/loan-documents?id=${docId}&history=1`);
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setHistoryDoc(d.document);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function change(row: Document, action: string) {
    let reason: string | null = "";
    if (action === "APPROVE" || action === "REJECT" || action === "ARCHIVE" || action === "DELETE") {
      reason = window.prompt(`Enter reason to ${action.toLowerCase()} "${row.name}":`);
      if (!reason?.trim()) return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/loan-documents", {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({
          id: row.id,
          action,
          reason,
          expectedVersion: row.versions[0]?.version,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      toast.success(`Document ${action.toLowerCase()}d successfully`);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Loan Documents</h1>
          <p className="text-sm text-slate-500">
            Encrypted private repository for loan sanction letters, agreements, salary slips, and promissory notes
          </p>
        </div>
        {permissions.includes("loan_documents.delete") && (
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-slate-300"
            />
            Show Archived Documents
          </label>
        )}
      </header>

      <div className="card flex flex-wrap gap-3 p-4">
        <input
          aria-label="Search documents"
          className="rounded border p-2 flex-1"
          placeholder="Search by employee name, employee ID, or loan reference..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button className="rounded border px-4 hover:bg-slate-50 font-medium text-sm" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}

      {permissions.includes("loan_documents.upload") && (
        <details open={!!replacement} className="card p-5 border-brand-200">
          <summary className="cursor-pointer font-bold text-brand-900">
            {replacement ? `Upload New Version for "${replacement.name}"` : "Upload New Loan Document"}
          </summary>
          <form
            key={replacement?.id ?? "new"}
            className="mt-4 grid gap-3 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const form = e.currentTarget;
              const data = new FormData(form);
              if (replacement) data.set("documentId", String(replacement.id));
              try {
                const r = await fetch("/api/loan-documents", {
                  method: "POST",
                  headers: { "x-requested-with": "bsc-hrms" },
                  body: data,
                });
                const d = await r.json();
                if (!r.ok) throw Error(d.error);
                toast.success(replacement ? "New document version uploaded successfully" : "Loan document saved");
                form.reset();
                setReplacement(null);
                await load();
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="text-xs font-semibold">
              Loan Record ID
              <input
                required
                name="loanId"
                type="number"
                min="1"
                defaultValue={replacement?.loan.id}
                readOnly={!!replacement}
                className="block w-full rounded border p-2 mt-1"
              />
            </label>
            <label className="text-xs font-semibold">
              Document Title
              <input
                required
                maxLength={200}
                name="name"
                defaultValue={replacement?.name}
                className="block w-full rounded border p-2 mt-1"
                placeholder="e.g. Loan Agreement Signed"
              />
            </label>
            <label className="text-xs font-semibold">
              Category
              <select name="category" defaultValue={replacement?.category} className="block w-full rounded border p-2 mt-1">
                {[
                  "Application",
                  "Agreement",
                  "ID Proof",
                  "Salary Slip",
                  "Approval Letter",
                  "Sanction Letter",
                  "Repayment Agreement",
                  "Declaration",
                  "Other",
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold">
              File (PDF, JPG, PNG, DOC, DOCX up to 15 MB)
              <input
                required
                type="file"
                name="file"
                accept="application/pdf,image/jpeg,image/png,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="block w-full p-2 mt-1 text-xs"
              />
            </label>
            <label className="text-xs font-semibold sm:col-span-2">
              Version Remarks / Description
              <textarea
                name="remarks"
                maxLength={2000}
                placeholder="Description of changes or document summary..."
                className="block w-full rounded border p-2 mt-1"
                rows={2}
              />
            </label>
            <div className="sm:col-span-2 flex items-center gap-2 pt-2">
              <Button disabled={busy} type="submit">
                {replacement ? "Save New Version" : "Upload Document"}
              </Button>
              {replacement && (
                <Button variant="outline" type="button" onClick={() => setReplacement(null)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </details>
      )}

      {loading ? (
        <p className="p-4 text-slate-500">Loading documents…</p>
      ) : rows.length === 0 ? (
        <p className="p-4 text-slate-500">No matching loan documents found.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((row) => (
            <article key={row.id} className="card space-y-3 p-5 border hover:border-brand-300 transition">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-slate-900 text-base">{row.name}</h2>
                  <p className="text-xs text-slate-600 font-medium">
                    {row.loan.employee.fullName} ({row.loan.employee.employeeCode}) · Loan:{" "}
                    <span className="font-mono">{row.loan.reference}</span>
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-xs font-bold ${
                    row.deletedAt
                      ? "bg-slate-200 text-slate-700"
                      : row.status === "APPROVED"
                      ? "bg-emerald-100 text-emerald-800"
                      : row.status === "REJECTED"
                      ? "bg-rose-100 text-rose-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {row.deletedAt ? "ARCHIVED" : row.status}
                </span>
              </div>

              <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1 bg-slate-50 p-2.5 rounded">
                <span>
                  Category: <b>{row.category}</b>
                </span>
                <span>
                  Current Version: <b>v{row.versions[0]?.version ?? 1}</b>
                </span>
                <span>
                  Size: <b>{row.versions[0]?.size ? `${Math.round(row.versions[0].size / 1024)} KB` : "—"}</b>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1 border-t text-xs">
                {!row.deletedAt ? (
                  <>
                    <a
                      target="_blank"
                      rel="noreferrer"
                      className="rounded border px-2.5 py-1 text-brand-800 hover:bg-brand-50 font-medium"
                      href={`/api/loan-documents?id=${row.id}`}
                    >
                      Preview
                    </a>
                    <a
                      className="rounded border px-2.5 py-1 text-slate-700 hover:bg-slate-50 font-medium"
                      href={`/api/loan-documents?id=${row.id}&download=1`}
                    >
                      Download
                    </a>
                    {permissions.includes("loan_documents.upload") && (
                      <>
                        <button
                          type="button"
                          className="rounded border px-2.5 py-1 text-brand-700 hover:bg-brand-50 font-medium"
                          onClick={() => setEditMeta(row)}
                        >
                          Edit Info
                        </button>
                        <button
                          type="button"
                          className="rounded border px-2.5 py-1 text-blue-700 hover:bg-blue-50 font-medium"
                          onClick={() => setReplacement(row)}
                        >
                          New Version
                        </button>
                      </>
                    )}
                    {permissions.includes("loan_documents.approve") && row.status === "PENDING" && (
                      <>
                        <button
                          type="button"
                          className="rounded bg-emerald-700 px-2.5 py-1 text-white hover:bg-emerald-800 font-medium"
                          onClick={() => void change(row, "APPROVE")}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="rounded border border-rose-300 px-2.5 py-1 text-rose-700 hover:bg-rose-50 font-medium"
                          onClick={() => void change(row, "REJECT")}
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {permissions.includes("loan_documents.delete") && (
                      <button
                        type="button"
                        className="rounded border border-slate-200 px-2.5 py-1 text-rose-600 hover:bg-rose-50 font-medium ml-auto"
                        onClick={() => void change(row, "ARCHIVE")}
                      >
                        Archive
                      </button>
                    )}
                  </>
                ) : (
                  permissions.includes("loan_documents.delete") && (
                    <button
                      type="button"
                      className="rounded bg-brand-700 px-3 py-1 text-white hover:bg-brand-800 font-medium text-xs"
                      onClick={() => void change(row, "RESTORE")}
                    >
                      Restore Document
                    </button>
                  )
                )}
                <button
                  type="button"
                  className="text-brand-700 hover:underline font-medium text-xs ml-auto"
                  onClick={() => void openHistory(row.id)}
                >
                  Version History ({row.versions.length})
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Modal: Edit Metadata */}
      {editMeta && (
        <Dialog open={!!editMeta} onOpenChange={() => setEditMeta(null)}>
          <DialogContent title={`Edit Document Info — ${editMeta.name}`} className="max-w-md">
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                setBusy(true);
                try {
                  const r = await fetch("/api/loan-documents", {
                    method: "PATCH",
                    headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
                    body: JSON.stringify({
                      id: editMeta.id,
                      action: "EDIT_METADATA",
                      name: f.get("name"),
                      category: f.get("category"),
                      remarks: f.get("remarks"),
                    }),
                  });
                  const d = await r.json();
                  if (!r.ok) throw Error(d.error);
                  toast.success("Document information updated");
                  setEditMeta(null);
                  await load();
                } catch (err) {
                  toast.error((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="block text-xs font-semibold">
                Document Name
                <input required name="name" defaultValue={editMeta.name} className="block w-full rounded border p-2 mt-1" />
              </label>
              <label className="block text-xs font-semibold">
                Category
                <select name="category" defaultValue={editMeta.category} className="block w-full rounded border p-2 mt-1">
                  {[
                    "Application",
                    "Agreement",
                    "ID Proof",
                    "Salary Slip",
                    "Approval Letter",
                    "Sanction Letter",
                    "Repayment Agreement",
                    "Declaration",
                    "Other",
                  ].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold">
                Revision Notes
                <textarea name="remarks" placeholder="Reason for updating document info..." className="block w-full rounded border p-2 mt-1" rows={2} />
              </label>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" type="button" onClick={() => setEditMeta(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Save Changes
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal: Full Version History with Uploader details */}
      {historyDoc && (
        <Dialog open={!!historyDoc} onOpenChange={() => setHistoryDoc(null)}>
          <DialogContent title={`Version History — ${historyDoc.name}`} className="max-w-xl">
            <div className="space-y-3 max-h-[70vh] overflow-y-auto">
              <p className="text-xs text-slate-500">
                Loan: <b>{historyDoc.loan.reference}</b> · Employee: <b>{historyDoc.loan.employee.fullName}</b>
              </p>
              <div className="divide-y border rounded-lg">
                {historyDoc.versions.map((v) => (
                  <div key={v.version} className="p-3 text-xs space-y-1 hover:bg-slate-50">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-brand-900">Version {v.version}</span>
                      <span className="text-slate-400 font-mono">{new Date(v.createdAt).toLocaleString("en-IN")}</span>
                    </div>
                    <div className="text-slate-600">
                      Uploaded by: <b>{v.uploadedBy?.name ?? "System User"}</b> ({v.uploadedBy?.roleCode ?? "HR"})
                    </div>
                    {v.remarks && <p className="text-slate-700 italic bg-white p-1.5 rounded border text-[11px]">{v.remarks}</p>}
                    <div className="flex items-center gap-3 pt-1">
                      <a
                        target="_blank"
                        rel="noreferrer"
                        className="text-brand-700 hover:underline font-medium"
                        href={`/api/loan-documents?id=${historyDoc.id}&version=${v.version}`}
                      >
                        Preview v{v.version}
                      </a>
                      <a
                        className="text-slate-700 hover:underline font-medium"
                        href={`/api/loan-documents?id=${historyDoc.id}&version=${v.version}&download=1`}
                      >
                        Download v{v.version} ({Math.round(v.size / 1024)} KB)
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
