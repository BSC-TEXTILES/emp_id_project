"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  FileText,
  UploadCloud,
  CheckCircle,
  Archive,
  Eye,
  Download,
  History,
  RotateCcw,
  Edit,
  FolderOpen,
} from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { EmployeePicker, type PickedEmployee as EmployeeSummary } from "@/components/employees/employee-picker";

type Document = {
  id: number;
  name: string;
  category: string;
  status: string;
  deletedAt: string | null;
  loan: { id: number; reference: string; employee: { id: number; fullName: string; employeeCode: string } };
  versions: {
    version: number;
    size: number;
    mimeType: string;
    createdAt: string;
    remarks?: string;
    uploadedBy?: { id: number; name: string; roleCode: string };
  }[];
};

type LoanOption = {
  id: number;
  reference: string;
  category: string;
  principal: string;
  status: string;
};

const DOCUMENT_CATEGORIES = [
  "Application",
  "Agreement",
  "ID Proof",
  "Salary Slip",
  "Approval Letter",
  "Promissory Note",
  "Disbursement Receipt",
  "Repayment Receipt",
  "Other",
];

const money = (val: string | number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(val) / 100);

export function LoanDocuments({ permissions }: { permissions: string[] }) {
  const searchParams = useSearchParams();
  const [rows, setRows] = useState<Document[]>([]);
  const [q, setQ] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  // Modals & form state
  const [replacement, setReplacement] = useState<Document | null>(null);
  const [editMeta, setEditMeta] = useState<Document | null>(null);
  const [historyDoc, setHistoryDoc] = useState<Document | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ id: number; name: string; version?: number; mimeType?: string } | null>(null);

  // Upload employee & loan linkage
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeSummary | null>(null);
  const [employeeLoans, setEmployeeLoans] = useState<LoanOption[]>([]);
  const [selectedLoanId, setSelectedLoanId] = useState<number | null>(null);
  const [loadingLoans, setLoadingLoans] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (showArchived) params.set("archived", "1");
      const r = await fetch(`/api/loan-documents?${params.toString()}`);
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

  // Load loans for chosen employee
  const loadEmployeeLoans = useCallback(async (emp: EmployeeSummary | null, targetLoanId?: number) => {
    if (!emp) {
      setEmployeeLoans([]);
      setSelectedLoanId(null);
      return;
    }
    setLoadingLoans(true);
    try {
      const r = await fetch(`/api/loans?q=${encodeURIComponent(emp.employeeCode)}`);
      const data = await r.json();
      if (r.ok && Array.isArray(data.loans)) {
        setEmployeeLoans(data.loans);
        if (targetLoanId && data.loans.some((l: LoanOption) => l.id === targetLoanId)) {
          setSelectedLoanId(targetLoanId);
        } else if (data.loans.length > 0) {
          setSelectedLoanId(data.loans[0].id);
        } else {
          setSelectedLoanId(null);
        }
      }
    } catch {
      setEmployeeLoans([]);
    } finally {
      setLoadingLoans(false);
    }
  }, []);

  // Pre-select employee and loan from URL query params (e.g. from Attach Document action)
  useEffect(() => {
    const empId = searchParams.get("employeeId");
    const lnId = searchParams.get("loanId");
    if (empId) {
      setUploadOpen(true);
      fetch(`/api/employees/${empId}`)
        .then((r) => r.json())
        .then((data) => {
          if (data?.employee) {
            const emp: EmployeeSummary = {
              id: data.employee.id,
              fullName: data.employee.fullName,
              employeeCode: data.employee.employeeCode,
              mobile: data.employee.mobile,
            };
            setSelectedEmployee(emp);
            void loadEmployeeLoans(emp, lnId ? Number(lnId) : undefined);
          }
        })
        .catch(() => {});
    }
  }, [searchParams, loadEmployeeLoans]);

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

  // Header statistics
  const totalCount = rows.length;
  const activeCount = rows.filter((r) => !r.deletedAt && r.status !== "ARCHIVED").length;
  const archivedCount = rows.filter((r) => !!r.deletedAt || r.status === "ARCHIVED").length;

  const filteredRows = rows.filter((r) => {
    if (!categoryFilter) return true;
    return r.category.toLowerCase() === categoryFilter.toLowerCase();
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Loan Documents</h1>
          <p className="text-sm text-slate-500">
            Encrypted repository for loan agreements, sanction letters, promissory notes, and salary slips
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {permissions.includes("loan_documents.view") && (
            <a
              className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800"
              href={`/api/loan-documents?format=xlsx${q ? `&q=${encodeURIComponent(q)}` : ""}${showArchived ? "&archived=1" : ""}`}
            >
              <Download className="h-4 w-4" /> Export Excel
            </a>
          )}
          {permissions.includes("loan_documents.delete") && (
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer bg-white px-3 py-1.5 rounded-lg border shadow-xs">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              Show Archived Documents
            </label>
          )}
        </div>
      </header>

      {/* Header Statistics Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border bg-white p-4 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Total Documents</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{totalCount}</p>
          </div>
          <span className="p-2.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
            <FolderOpen className="h-5 w-5" />
          </span>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Active Documents</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700">{activeCount}</p>
          </div>
          <span className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle className="h-5 w-5" />
          </span>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Archived Documents</p>
            <p className="mt-1 text-2xl font-bold text-slate-600">{archivedCount}</p>
          </div>
          <span className="p-2.5 rounded-lg bg-slate-50 text-slate-600 border border-slate-200">
            <Archive className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* Toolbar: Search & Category Filter */}
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <input
          aria-label="Search documents"
          className="rounded border p-2 flex-1 min-w-[240px] text-sm"
          placeholder="Search by employee name, ID (e.g. BSC-DVG-0001), or loan reference..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded border p-2 text-sm"
        >
          <option value="">All Categories</option>
          {DOCUMENT_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <button
          className="rounded border px-4 py-2 hover:bg-slate-50 font-medium text-sm transition"
          onClick={() => void load()}
        >
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Upload New Document Collapsible Form */}
      {permissions.includes("loan_documents.upload") && (
        <details
          open={uploadOpen || !!replacement}
          onToggle={(e) => setUploadOpen((e.target as HTMLDetailsElement).open)}
          className="card p-5 border-2 border-brand-100 shadow-sm"
        >
          <summary className="cursor-pointer font-bold text-brand-900 text-base flex items-center justify-between">
            <span className="flex items-center gap-2">
              <UploadCloud className="h-5 w-5 text-brand-700" />
              {replacement ? `Upload New Version for "${replacement.name}"` : "Upload New Loan Document"}
            </span>
          </summary>

          <form
            key={replacement?.id ?? "new"}
            className="mt-4 space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const form = e.currentTarget;
              const data = new FormData(form);

              if (replacement) {
                data.set("documentId", String(replacement.id));
                data.set("loanId", String(replacement.loan.id));
              } else {
                if (!selectedLoanId) {
                  toast.error("Please select an employee and an active loan record");
                  setBusy(false);
                  return;
                }
                data.set("loanId", String(selectedLoanId));
              }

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
                setUploadOpen(false);
                await load();
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {/* Employee Picker & Linked Loan dropdown (when not replacing) */}
            {!replacement ? (
              <div className="grid gap-4 sm:grid-cols-2 bg-slate-50 p-4 rounded-xl border">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Select Employee <span className="text-rose-500">*</span>
                  </label>
                  <EmployeePicker
                    selectedId={selectedEmployee?.id ?? null}
                    selectedDisplay={selectedEmployee ? `${selectedEmployee.fullName} (${selectedEmployee.employeeCode})` : null}
                    label=""
                    onSelect={(emp) => {
                      setSelectedEmployee(emp);
                      void loadEmployeeLoans(emp);
                    }}
                    placeholder="Search borrower by name or ID..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Linked Loan <span className="text-rose-500">*</span>
                  </label>
                  {loadingLoans ? (
                    <p className="text-xs text-slate-500 py-2">Loading employee loans...</p>
                  ) : employeeLoans.length === 0 ? (
                    <p className="text-xs text-amber-700 bg-amber-50 p-2 rounded border border-amber-200">
                      {selectedEmployee ? "No loan records found for this employee." : "Select an employee to view their loans."}
                    </p>
                  ) : (
                    <select
                      value={selectedLoanId ?? ""}
                      onChange={(e) => setSelectedLoanId(Number(e.target.value))}
                      className="block w-full rounded border p-2 text-sm bg-white font-medium"
                      required
                    >
                      {employeeLoans.map((ln) => (
                        <option key={ln.id} value={ln.id}>
                          {ln.reference} — {ln.category} ({money(ln.principal)}) [{ln.status}]
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-lg bg-blue-50 p-3 text-xs text-blue-900 border border-blue-200">
                Uploading next version (<b>v{(replacement.versions[0]?.version ?? 0) + 1}</b>) for employee:{" "}
                <b>{replacement.loan.employee.fullName} ({replacement.loan.employee.employeeCode})</b> — Loan Ref:{" "}
                <b>{replacement.loan.reference}</b>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-slate-700">
                Document Title <span className="text-rose-500">*</span>
                <input
                  required
                  maxLength={200}
                  name="name"
                  defaultValue={replacement?.name}
                  className="block w-full rounded border p-2 mt-1 text-sm"
                  placeholder="e.g. Loan Agreement Signed"
                />
              </label>

              <label className="text-xs font-semibold text-slate-700">
                Category <span className="text-rose-500">*</span>
                <select
                  name="category"
                  defaultValue={replacement?.category ?? "Agreement"}
                  className="block w-full rounded border p-2 mt-1 text-sm bg-white"
                >
                  {DOCUMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-semibold text-slate-700 sm:col-span-2">
                File Attachment (PDF, JPG, JPEG, PNG, DOC, DOCX up to 15 MB) <span className="text-rose-500">*</span>
                <input
                  required
                  type="file"
                  name="file"
                  accept="application/pdf,image/jpeg,image/png,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="block w-full p-2 mt-1 text-xs border rounded bg-white"
                />
              </label>

              <label className="text-xs font-semibold text-slate-700 sm:col-span-2">
                Version Remarks / Description
                <textarea
                  name="remarks"
                  maxLength={2000}
                  placeholder="Sanction details, verification notes, or reason for revision..."
                  className="block w-full rounded border p-2 mt-1 text-sm"
                  rows={2}
                />
              </label>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t">
              <Button disabled={busy || (!replacement && !selectedLoanId)} type="submit">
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

      {/* Document List */}
      {loading ? (
        <p className="p-8 text-center text-slate-500">Loading documents…</p>
      ) : filteredRows.length === 0 ? (
        <div className="card p-8 text-center text-slate-500">
          <FileText className="mx-auto h-8 w-8 text-slate-300 mb-2" />
          <p className="font-medium">No matching loan documents found.</p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filteredRows.map((row) => (
            <article key={row.id} className="card space-y-3 p-5 border hover:border-brand-300 transition shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-slate-900 text-base">{row.name}</h2>
                  <p className="text-xs text-slate-600 font-medium mt-0.5">
                    {row.loan.employee.fullName}{" "}
                    <span className="font-mono font-bold text-brand-900">({row.loan.employee.employeeCode})</span>
                    {" · "}Loan: <span className="font-mono font-semibold">{row.loan.reference}</span>
                  </p>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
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

              <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1 bg-slate-50 p-2.5 rounded-lg border">
                <span>Category: <b>{row.category}</b></span>
                <span>Version: <b className="font-mono">v{row.versions[0]?.version ?? 1}</b></span>
                <span>Size: <b>{row.versions[0]?.size ? `${Math.round(row.versions[0].size / 1024)} KB` : "—"}</b></span>
                <span>Type: <b>{row.versions[0]?.mimeType?.split("/")[1] ?? "file"}</b></span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t text-xs">
                {!row.deletedAt ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewDoc({
                          id: row.id,
                          name: row.name,
                          version: row.versions[0]?.version,
                          mimeType: row.versions[0]?.mimeType,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-brand-800 hover:bg-brand-50 font-medium"
                    >
                      <Eye className="h-3.5 w-3.5" /> Preview
                    </button>
                    <a
                      className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-slate-700 hover:bg-slate-50 font-medium"
                      href={`/api/loan-documents?id=${row.id}&download=1`}
                    >
                      <Download className="h-3.5 w-3.5" /> Download
                    </a>
                    {permissions.includes("loan_documents.upload") && (
                      <>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-brand-700 hover:bg-brand-50 font-medium"
                          onClick={() => setEditMeta(row)}
                        >
                          <Edit className="h-3.5 w-3.5" /> Edit Info
                        </button>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-blue-700 hover:bg-blue-50 font-medium"
                          onClick={() => setReplacement(row)}
                        >
                          <UploadCloud className="h-3.5 w-3.5" /> New Version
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
                      className="inline-flex items-center gap-1 rounded bg-brand-700 px-3 py-1 text-white hover:bg-brand-800 font-medium text-xs"
                      onClick={() => void change(row, "RESTORE")}
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Restore Document
                    </button>
                  )
                )}
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-brand-700 hover:underline font-medium text-xs ml-auto"
                  onClick={() => void openHistory(row.id)}
                >
                  <History className="h-3.5 w-3.5" /> Version History ({row.versions.length})
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Modal: Document Preview */}
      {previewDoc && (
        <Dialog open={!!previewDoc} onOpenChange={() => setPreviewDoc(null)}>
          <DialogContent title={`Preview — ${previewDoc.name}`} className="max-w-4xl h-[85vh] flex flex-col p-4">
            <div className="flex-1 w-full h-full rounded border overflow-hidden bg-slate-100 flex items-center justify-center">
              {previewDoc.mimeType === "application/pdf" ? (
                <iframe
                  src={`/api/loan-documents?id=${previewDoc.id}${previewDoc.version ? `&version=${previewDoc.version}` : ""}`}
                  className="w-full h-full border-0"
                  title={previewDoc.name}
                />
              ) : previewDoc.mimeType?.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/loan-documents?id=${previewDoc.id}${previewDoc.version ? `&version=${previewDoc.version}` : ""}`}
                  alt={previewDoc.name}
                  className="max-h-full max-w-full object-contain p-2"
                />
              ) : (
                <div className="text-center p-8 space-y-3">
                  <FileText className="mx-auto h-12 w-12 text-slate-400" />
                  <p className="text-sm font-medium text-slate-700">
                    Preview not directly viewable in browser ({previewDoc.mimeType})
                  </p>
                  <a
                    href={`/api/loan-documents?id=${previewDoc.id}&download=1`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-white text-xs font-semibold hover:bg-brand-800"
                  >
                    <Download className="h-4 w-4" /> Download File to View
                  </a>
                </div>
              )}
            </div>
            <div className="flex justify-between items-center pt-3 border-t">
              <a
                href={`/api/loan-documents?id=${previewDoc.id}&download=1`}
                className="text-xs text-brand-700 hover:underline font-semibold"
              >
                Download Document
              </a>
              <Button variant="outline" size="sm" onClick={() => setPreviewDoc(null)}>
                Close
              </Button>
            </div>
          </DialogContent>
        </Dialog>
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
                <select name="category" defaultValue={editMeta.category} className="block w-full rounded border p-2 mt-1 bg-white">
                  {DOCUMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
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
                Loan: <b>{historyDoc.loan.reference}</b> · Employee: <b>{historyDoc.loan.employee.fullName}</b> (
                <span className="font-mono">{historyDoc.loan.employee.employeeCode}</span>)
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
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDoc({
                            id: historyDoc.id,
                            name: `${historyDoc.name} (v${v.version})`,
                            version: v.version,
                            mimeType: v.mimeType,
                          })
                        }
                        className="text-brand-700 hover:underline font-medium"
                      >
                        Preview v{v.version}
                      </button>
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
