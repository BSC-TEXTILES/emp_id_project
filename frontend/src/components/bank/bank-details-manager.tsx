"use client";

import { useState, useEffect } from "react";
import {
  Landmark,
  Eye,
  EyeOff,
  Upload,
  CheckCircle,
  XCircle,
  Clock,
  Edit,
  Search,
  FileCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type BankRecord = {
  id: number;
  employeeCode: string;
  fullName: string;
  mobile: string;
  department?: { name: string };
  location?: { name: string };
  bankDetail?: {
    id: number;
    bankName: string;
    accountHolderName: string;
    accountNumber: string;
    isMasked: boolean;
    ifscCode: string;
    branchName: string | null;
    accountType: string;
    verificationStatus: string;
    passbookDocumentId: number | null;
    chequeDocumentId: number | null;
    remarks: string | null;
    verifiedBy?: { name: string };
  } | null;
};

export function BankDetailsManager() {
  const [employees, setEmployees] = useState<BankRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [unmaskedRows, setUnmaskedRows] = useState<Record<number, string>>({});

  // Modals
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isUploadDocOpen, setIsUploadDocOpen] = useState(false);
  const [isVerifyOpen, setIsVerifyOpen] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<BankRecord | null>(null);

  // Edit form state
  const [bankName, setBankName] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifscCode, setIfscCode] = useState("");
  const [branchName, setBranchName] = useState("");
  const [accountType, setAccountType] = useState("SAVINGS");
  const [saving, setSaving] = useState(false);

  // Upload doc state
  const [docType, setDocType] = useState<"PASSBOOK" | "CANCELLED_CHEQUE">("PASSBOOK");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Verify state
  const [verifyStatus, setVerifyStatus] = useState<"VERIFIED" | "REJECTED" | "PENDING">("VERIFIED");
  const [verifyRemarks, setVerifyRemarks] = useState("");

  useEffect(() => {
    fetchBankRecords();
  }, []);

  async function fetchBankRecords() {
    setLoading(true);
    try {
      const res = await fetch("/api/employees?pageSize=100");
      if (res.ok) {
        const data = await res.json();
        // Enrich each with bank details
        const enriched = await Promise.all(
          (data.rows || []).map(async (emp: BankRecord) => {
            try {
              const bRes = await fetch(`/api/bank/${emp.id}`);
              if (bRes.ok) {
                const bData = await bRes.json();
                return { ...emp, bankDetail: bData.bank };
              }
            } catch {
              // ignore
            }
            return { ...emp, bankDetail: null };
          }),
        );
        setEmployees(enriched);
      }
    } catch {
      toast.error("Failed to load employee bank records");
    } finally {
      setLoading(false);
    }
  }

  async function toggleUnmask(empId: number) {
    if (unmaskedRows[empId]) {
      const copy = { ...unmaskedRows };
      delete copy[empId];
      setUnmaskedRows(copy);
      return;
    }

    try {
      const res = await fetch(`/api/bank/${empId}`);
      if (!res.ok) throw new Error("Could not load account details");
      const data = await res.json();
      if (data.bank?.accountNumber) {
        setUnmaskedRows((prev) => ({ ...prev, [empId]: data.bank.accountNumber }));
      }
    } catch {
      toast.error("You need 'bank.view_unmasked' permission to view full account numbers");
    }
  }

  function openEdit(emp: BankRecord) {
    setSelectedEmp(emp);
    setBankName(emp.bankDetail?.bankName || "");
    setAccountHolderName(emp.bankDetail?.accountHolderName || emp.fullName);
    setAccountNumber("");
    setIfscCode(emp.bankDetail?.ifscCode || "");
    setBranchName(emp.bankDetail?.branchName || "");
    setAccountType(emp.bankDetail?.accountType || "SAVINGS");
    setIsEditOpen(true);
  }

  async function handleSaveBank(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmp) return;
    if (!accountNumber && !selectedEmp.bankDetail) {
      toast.error("Account number is required");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/bank/${selectedEmp.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bankName,
          accountHolderName,
          accountNumber,
          ifscCode,
          branchName,
          accountType,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Save failed");
      }
      toast.success("Bank details saved securely");
      setIsEditOpen(false);
      fetchBankRecords();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmp || !uploadFile) {
      toast.error("Please select a document file");
      return;
    }

    setUploading(true);
    const fd = new FormData();
    fd.append("file", uploadFile);
    fd.append("type", docType);

    try {
      const res = await fetch(`/api/bank/${selectedEmp.id}/document`, {
        method: "POST",
        body: fd,
      });
      if (!res.ok) throw new Error("Upload failed");
      toast.success(`${docType === "PASSBOOK" ? "Bank Passbook" : "Cancelled Cheque"} uploaded successfully`);
      setIsUploadDocOpen(false);
      setUploadFile(null);
      fetchBankRecords();
    } catch {
      toast.error("Could not upload bank document");
    } finally {
      setUploading(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmp) return;

    try {
      const res = await fetch(`/api/bank/${selectedEmp.id}/verify`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: verifyStatus, remarks: verifyRemarks }),
      });
      if (!res.ok) throw new Error("Verification failed");
      toast.success(`Bank details marked as ${verifyStatus}`);
      setIsVerifyOpen(false);
      fetchBankRecords();
    } catch {
      toast.error("Could not verify bank details");
    }
  }

  const filtered = employees.filter((emp) => {
    if (search) {
      const q = search.toLowerCase();
      const codeMatch = emp.employeeCode.toLowerCase().includes(q);
      const nameMatch = emp.fullName.toLowerCase().includes(q);
      const bankMatch = emp.bankDetail?.bankName.toLowerCase().includes(q);
      if (!codeMatch && !nameMatch && !bankMatch) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Landmark className="w-6 h-6 text-indigo-600" />
            Employee Bank Details & Passbook Management
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Store and verify employee bank accounts, branch IFSC codes, passbook images, and cancelled cheques with full AES-256 encryption.
          </p>
        </div>
      </div>

      {/* Search */}
      <div className="bg-white p-4 rounded-xl border border-slate-200">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="Search by Employee Code, Name, or Bank Name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="p-12 text-center text-slate-400">Loading bank details...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white p-12 text-center rounded-xl border border-slate-200">
          <Landmark className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-700">No bank records found</h3>
          <p className="text-sm text-slate-400 mt-1">Select an employee to enter their bank passbook details.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Bank Name & Branch</th>
                  <th className="px-4 py-3">Account Holder</th>
                  <th className="px-4 py-3">Account Number</th>
                  <th className="px-4 py-3">IFSC Code</th>
                  <th className="px-4 py-3">Documents</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <div>{emp.fullName}</div>
                      <div className="text-xs text-slate-400 font-mono">{emp.employeeCode}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {emp.bankDetail?.bankName ? (
                        <div>
                          <div className="font-semibold text-slate-800">{emp.bankDetail.bankName}</div>
                          <div className="text-slate-400">{emp.bankDetail.branchName || "Main Branch"}</div>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">Not Added</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 font-medium">
                      {emp.bankDetail?.accountHolderName || "-"}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">
                      {emp.bankDetail ? (
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-800">
                            {unmaskedRows[emp.id] || emp.bankDetail.accountNumber}
                          </span>
                          <button
                            onClick={() => toggleUnmask(emp.id)}
                            title={unmaskedRows[emp.id] ? "Hide unmasked" : "View unmasked"}
                            className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-indigo-600"
                          >
                            {unmaskedRows[emp.id] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono font-semibold text-slate-700">
                      {emp.bankDetail?.ifscCode || "-"}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="flex items-center gap-1.5">
                        {emp.bankDetail?.passbookDocumentId && (
                          <a
                            href={`/api/documents/${emp.bankDetail.passbookDocumentId}/file`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium hover:underline flex items-center gap-1"
                          >
                            <FileCheck className="w-3 h-3" /> Passbook
                          </a>
                        )}
                        {emp.bankDetail?.chequeDocumentId && (
                          <a
                            href={`/api/documents/${emp.bankDetail.chequeDocumentId}/file`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium hover:underline flex items-center gap-1"
                          >
                            <FileCheck className="w-3 h-3" /> Cheque
                          </a>
                        )}
                        {!emp.bankDetail?.passbookDocumentId && !emp.bankDetail?.chequeDocumentId && (
                          <span className="text-slate-400 text-xs italic">No doc</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {emp.bankDetail?.verificationStatus === "VERIFIED" && (
                        <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                          <CheckCircle className="w-3.5 h-3.5" /> Verified
                        </span>
                      )}
                      {emp.bankDetail?.verificationStatus === "PENDING" && (
                        <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> Pending
                        </span>
                      )}
                      {emp.bankDetail?.verificationStatus === "REJECTED" && (
                        <span className="text-xs font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" /> Rejected
                        </span>
                      )}
                      {!emp.bankDetail && <span className="text-xs text-slate-400">Empty</span>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedEmp(emp);
                            setIsUploadDocOpen(true);
                          }}
                          title="Upload Passbook/Cheque"
                          className="text-xs p-1.5"
                        >
                          <Upload className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(emp)}
                          title="Edit Details"
                          className="text-xs p-1.5"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedEmp(emp);
                            setVerifyStatus(emp.bankDetail?.verificationStatus === "VERIFIED" ? "VERIFIED" : "PENDING");
                            setVerifyRemarks(emp.bankDetail?.remarks || "");
                            setIsVerifyOpen(true);
                          }}
                          title="Verify Bank Record"
                          className="text-xs p-1.5 text-emerald-600"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit Bank Details Modal */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleSaveBank} className="space-y-4">
            <h2 className="text-lg font-bold text-slate-800">
              Bank Details for {selectedEmp?.fullName} ({selectedEmp?.employeeCode})
            </h2>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Bank Name *</label>
              <input
                type="text"
                placeholder="e.g. State Bank of India"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                required
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Account Holder Name *</label>
              <input
                type="text"
                placeholder="Name as printed in passbook"
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
                required
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Account Number *</label>
              <input
                type="text"
                placeholder={selectedEmp?.bankDetail ? "Enter new account number to change" : "Full Account Number"}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                required={!selectedEmp?.bankDetail}
                className="w-full text-sm border border-slate-300 rounded-lg p-2 font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold text-slate-600 mb-1 block">IFSC Code *</label>
                <input
                  type="text"
                  placeholder="e.g. SBIN0001234"
                  value={ifscCode}
                  onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                  required
                  className="w-full text-sm border border-slate-300 rounded-lg p-2 font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 mb-1 block">Account Type</label>
                <select
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value)}
                  className="w-full text-sm border border-slate-300 rounded-lg p-2"
                >
                  <option value="SAVINGS">Savings Account</option>
                  <option value="SALARY">Salary Account</option>
                  <option value="CURRENT">Current Account</option>
                </select>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Branch Name</label>
              <input
                type="text"
                placeholder="e.g. MG Road, Bengaluru"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving} className="bg-indigo-600 text-white">
                {saving ? "Saving..." : "Save Bank Details"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Upload Document Modal */}
      <Dialog open={isUploadDocOpen} onOpenChange={setIsUploadDocOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleUploadDoc} className="space-y-4">
            <h2 className="text-lg font-bold text-slate-800">
              Upload Bank Verification Document
            </h2>
            <p className="text-xs text-slate-500">
              Attach an official document for {selectedEmp?.fullName} ({selectedEmp?.employeeCode}).
            </p>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Document Type *</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as "PASSBOOK" | "CANCELLED_CHEQUE")}
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              >
                <option value="PASSBOOK">Bank Passbook (Front page with photo & details)</option>
                <option value="CANCELLED_CHEQUE">Cancelled Cheque</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">File (PDF, JPG, PNG) *</label>
              <input
                type="file"
                required
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="outline" onClick={() => setIsUploadDocOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={uploading} className="bg-indigo-600 text-white">
                {uploading ? "Uploading..." : "Upload Document"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Verify Modal */}
      <Dialog open={isVerifyOpen} onOpenChange={setIsVerifyOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleVerify} className="space-y-4">
            <h2 className="text-lg font-bold text-slate-800">Verify Bank Details</h2>
            <p className="text-sm text-slate-600 font-medium">
              {selectedEmp?.fullName} ({selectedEmp?.employeeCode})
            </p>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Verification Decision *</label>
              <div className="flex gap-4">
                <label className="flex items-center gap-2 text-sm text-emerald-700">
                  <input
                    type="radio"
                    name="bstatus"
                    checked={verifyStatus === "VERIFIED"}
                    onChange={() => setVerifyStatus("VERIFIED")}
                  />
                  Verified & Approved
                </label>
                <label className="flex items-center gap-2 text-sm text-rose-700">
                  <input
                    type="radio"
                    name="bstatus"
                    checked={verifyStatus === "REJECTED"}
                    onChange={() => setVerifyStatus("REJECTED")}
                  />
                  Reject / Needs Correction
                </label>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Verification Remarks</label>
              <textarea
                rows={3}
                placeholder="Verified against uploaded passbook front page..."
                value={verifyRemarks}
                onChange={(e) => setVerifyRemarks(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="outline" onClick={() => setIsVerifyOpen(false)}>Cancel</Button>
              <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700 text-white">
                Submit Verification
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
