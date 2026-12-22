"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { 
  User, 
  FileText, 
  QrCode, 
  CreditCard, 
  UploadCloud, 
  CheckCircle2, 
  Clock, 
  XCircle, 
  AlertTriangle, 
  Download, 
  Eye, 
  ShieldCheck, 
  Loader2
} from "lucide-react";
import { CardSidePreview } from "@/components/id-card/card-preview";
import { EmptyState } from "@/components/ui/card";

interface EmployeePortalData {
  employee: {
    id: string;
    employeeId: string;
    name: string;
    email: string;
    phone: string;
    designation: string;
    department?: { name: string } | null;
    section?: { name: string } | null;
    storeLocation?: { name: string; code: string } | null;
    qrCode?: string | null;
    photoUrl?: string | null;
  };
  documents: Array<{
    id: string;
    documentName: string;
    category: string;
    documentType: string;
    fileUrl: string;
    verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
    version: number;
    uploadedAt: string;
    verifiedAt?: string | null;
    rejectionReason?: string | null;
  }>;
  pfEsi?: {
    uanNumber?: string | null;
    pfMemberId?: string | null;
    pfStatus?: string | null;
    esicNumber?: string | null;
    esiEligibility?: boolean;
    esiStatus?: string | null;
  } | null;
  bankDetail?: {
    bankName: string;
    accountHolderName: string;
    accountNumberMasked: string;
    ifscCode: string;
    verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
    passbookDocumentUrl?: string | null;
  } | null;
  missingMandatoryCategories: Array<{
    code: string;
    name: string;
    group: string;
  }>;
}

export function EmployeePortalView() {
  const [data, setData] = useState<EmployeePortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"documents" | "pfEsi" | "bank" | "idcard">("documents");
  const [uploadCategory, setUploadCategory] = useState("PERSONAL");
  const [uploadName, setUploadName] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Bank passbook upload state
  const [passbookFile, setPassbookFile] = useState<File | null>(null);
  const [passbookUploading, setPassbookUploading] = useState(false);

  const fetchPortalData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/employee-portal/dashboard", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.data) {
        setData(json.data);
      } else if (res.ok && json.linked === false) {
        setData(null);
      } else {
        setMessage({ type: "error", text: json.error || "Failed to load employee portal profile" });
      }
    } catch {
      setMessage({ type: "error", text: "Network error loading portal data" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get("tab");
      if (t === "documents" || t === "pfEsi" || t === "bank" || t === "idcard") {
        setActiveTab(t);
      }
    }
    fetchPortalData();
  }, []);

  const handleDocumentUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || !uploadName) {
      setMessage({ type: "error", text: "Please select a file and enter a document name." });
      return;
    }

    setUploading(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append("file", uploadFile);
      formData.append("category", uploadCategory);
      formData.append("documentName", uploadName);

      const res = await fetch("/api/employee-portal/documents", {
        method: "POST",
        body: formData,
      });

      const resJson = await res.json();
      if (res.ok) {
        setMessage({ type: "success", text: "Document uploaded successfully and queued for HR verification." });
        setUploadName("");
        setUploadFile(null);
        fetchPortalData();
      } else {
        setMessage({ type: "error", text: resJson.error || "Failed to upload document" });
      }
    } catch {
      setMessage({ type: "error", text: "Upload failed due to connection error" });
    } finally {
      setUploading(false);
    }
  };

  const handlePassbookUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passbookFile) {
      setMessage({ type: "error", text: "Please select a passbook/cancelled cheque image or PDF." });
      return;
    }

    setPassbookUploading(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append("file", passbookFile);

      const res = await fetch("/api/employee-portal/bank/passbook", {
        method: "POST",
        body: formData,
      });

      const resJson = await res.json();
      if (res.ok) {
        setMessage({ type: "success", text: "Bank passbook document uploaded successfully!" });
        setPassbookFile(null);
        fetchPortalData();
      } else {
        setMessage({ type: "error", text: resJson.error || "Failed to upload bank passbook" });
      }
    } catch {
      setMessage({ type: "error", text: "Error uploading passbook proof" });
    } finally {
      setPassbookUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-16 bg-white rounded-3xl border border-slate-200">
        <Loader2 className="w-10 h-10 animate-spin text-blue-600 mb-4" />
        <p className="text-slate-600 font-medium">Loading your employee portal profile...</p>
      </div>
    );
  }

  if (!data?.employee) {
    return (
      <div className="card">
        <EmptyState
          icon={<AlertTriangle className="h-5 w-5" />}
          title={message?.type === "error" ? "Your profile could not be loaded" : "Your login is not linked to an employee record"}
          description={
            message?.type === "error"
              ? message.text
              : "Ask HR to link your user account to your employee ID. Your documents, PF/ESI, bank details and ID card will appear here once it is linked."
          }
        />
      </div>
    );
  }

  const { employee, documents, pfEsi, bankDetail, missingMandatoryCategories } = data;

  return (
    <div className="w-full space-y-6">
      <div className="card p-5 sm:p-6">
        <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-4">
            <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              {employee.photoUrl ? (
                <img src={employee.photoUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <User className="h-8 w-8 text-slate-400" aria-hidden />
              )}
            </div>
            <div className="min-w-0">
              <p className="eyebrow">My profile</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h1 className="page-title">{employee.name}</h1>
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-medium text-slate-700">{employee.employeeId}</span>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                {[employee.designation, employee.department?.name, employee.section?.name].filter(Boolean).join(" · ") || "No designation or department recorded"}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {employee.storeLocation?.name
                  ? `${employee.storeLocation.name}${employee.storeLocation.code ? ` (${employee.storeLocation.code})` : ""}`
                  : "No location assigned"}
              </p>
            </div>
          </div>

          {employee.qrCode ? (
            <div className="theme-light flex shrink-0 flex-col items-center rounded-xl border border-slate-200 bg-white p-2">
              <img src={employee.qrCode} alt="Employee QR code" className="h-20 w-20" />
              <span className="mt-1 text-2xs font-medium text-slate-600">Official QR ID</span>
            </div>
          ) : null}
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-xl flex items-center justify-between border ${message.type === "success" ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-rose-50 text-rose-800 border-rose-200"}`}>
          <div className="flex items-center gap-3">
            {message.type === "success" ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <XCircle className="w-5 h-5 text-rose-600" />}
            <span className="text-sm font-medium">{message.text}</span>
          </div>
          <button onClick={() => setMessage(null)} className="text-xs uppercase font-semibold hover:underline">Close</button>
        </div>
      )}

      {/* Missing Mandatory Documents Alert Banner */}
      {missingMandatoryCategories && missingMandatoryCategories.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5 flex-shrink-0" />
            <div className="flex-1">
              <h4 className="text-sm font-bold text-amber-900">Mandatory Compliance Documents Pending ({missingMandatoryCategories.length})</h4>
              <p className="text-xs text-amber-700 mt-1">
                The following required statutory and verification documents have not been uploaded or approved yet. Please upload them using the form below.
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                {missingMandatoryCategories.map((cat) => (
                  <span key={cat.code} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white text-amber-800 border border-amber-200 shadow-2xs">
                    <Clock className="w-3 h-3 text-amber-500" />
                    {cat.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-slate-200 gap-6 text-sm font-semibold text-slate-500">
        <button
          onClick={() => setActiveTab("documents")}
          className={`pb-3 flex items-center gap-2 border-b-2 transition-all ${
            activeTab === "documents" ? "border-blue-600 text-blue-600" : "border-transparent hover:text-slate-800"
          }`}
        >
          <FileText className="w-4 h-4" />
          My Documents ({documents.length})
        </button>

        <button
          onClick={() => setActiveTab("pfEsi")}
          className={`pb-3 flex items-center gap-2 border-b-2 transition-all ${
            activeTab === "pfEsi" ? "border-blue-600 text-blue-600" : "border-transparent hover:text-slate-800"
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          PF & ESI Statutory Info
        </button>

        <button
          onClick={() => setActiveTab("bank")}
          className={`pb-3 flex items-center gap-2 border-b-2 transition-all ${
            activeTab === "bank" ? "border-blue-600 text-blue-600" : "border-transparent hover:text-slate-800"
          }`}
        >
          <CreditCard className="w-4 h-4" />
          Salary Bank Details
        </button>

        <button
          onClick={() => setActiveTab("idcard")}
          className={`pb-3 flex items-center gap-2 border-b-2 transition-all ${
            activeTab === "idcard" ? "border-blue-600 text-blue-600" : "border-transparent hover:text-slate-800"
          }`}
        >
          <QrCode className="w-4 h-4" />
          Digital ID Card & QR
        </button>

        <Link
          href="/dashboard/attendance/me"
          className="pb-3 flex items-center gap-2 border-b-2 border-transparent hover:text-slate-800 transition-all"
        >
          <Clock className="w-4 h-4" />
          My Attendance &amp; Status
        </Link>
      </div>

      {/* Tab 1: Documents & Upload */}
      {activeTab === "documents" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Upload Box */}
          <div className="lg:col-span-1 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
              <UploadCloud className="w-5 h-5 text-blue-600" />
              Upload New Document
            </h3>
            <p className="text-xs text-slate-500">
              Submit your KYC, education certificates, experience letters, or personal IDs. Max 10MB (PDF, PNG, JPG).
            </p>

            <form onSubmit={handleDocumentUpload} className="space-y-4 pt-2">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Document Category</label>
                <select
                  value={uploadCategory}
                  onChange={(e) => setUploadCategory(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-xl px-3 py-2 bg-white"
                >
                  <option value="PERSONAL">Personal Document (Aadhaar, PAN, Passport)</option>
                  <option value="EDUCATION">Education (10th, 12th, Degree, Diploma)</option>
                  <option value="EMPLOYMENT">Employment (Relieving, Experience, Pay slip)</option>
                  <option value="PF_ESI">PF & ESI (UAN Card, Passbook, Nomination)</option>
                  <option value="BANK">Bank Document (Passbook, Cheque)</option>
                  <option value="HR_COMPANY">Company Documents</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Document Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Aadhaar Front & Back"
                  value={uploadName}
                  onChange={(e) => setUploadName(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Select File (PDF, JPG, PNG)</label>
                <input
                  type="file"
                  required
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="w-full text-xs border border-slate-300 rounded-xl p-2 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                />
              </div>

              <button
                type="submit"
                disabled={uploading}
                className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-all"
              >
                {uploading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Submit for Verification
              </button>
            </form>
          </div>

          {/* Document List */}
          <div className="lg:col-span-2 space-y-3">
            <h3 className="font-bold text-slate-900 text-base">Your Submitted Documents</h3>
            {documents.length === 0 ? (
              <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 text-slate-400">
                <FileText className="w-12 h-12 mx-auto text-slate-300 mb-2" />
                <p className="font-medium text-slate-600 text-sm">No documents submitted yet</p>
                <p className="text-xs mt-1">Use the upload form on the left to submit your certificates and IDs.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {documents.map((doc) => {
                  const isVerified = doc.verificationStatus === "VERIFIED";
                  const isRejected = doc.verificationStatus === "REJECTED";

                  return (
                    <div key={doc.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-semibold text-slate-900 text-sm truncate">{doc.documentName}</h4>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                            isVerified 
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200" 
                              : isRejected 
                              ? "bg-rose-50 text-rose-700 border-rose-200" 
                              : "bg-amber-50 text-amber-700 border-amber-200"
                          }`}>
                            {doc.verificationStatus}
                          </span>
                        </div>

                        <div className="text-xs text-slate-500 mt-1">
                          Category: <span className="font-medium text-slate-700">{doc.category}</span>
                        </div>

                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Uploaded: {new Date(doc.uploadedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })} • v{doc.version}
                        </div>

                        {doc.rejectionReason && (
                          <div className="mt-2 p-2 bg-rose-50 border border-rose-200 rounded-lg text-[11px] text-rose-800">
                            <strong>Reason:</strong> {doc.rejectionReason}
                          </div>
                        )}
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                        <a
                          href={doc.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 text-xs text-blue-600 font-semibold hover:underline"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View File
                        </a>

                        <a
                          href={doc.fileUrl}
                          download
                          className="flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 font-medium"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: PF & ESI Details */}
      {activeTab === "pfEsi" && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Statutory Provident Fund & ESI Records</h3>
            <p className="text-xs text-slate-500 mt-1">
              Statutory retirement and health insurance credentials registered under BSC Textiles.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* PF Card */}
            <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 text-sm">Provident Fund (EPF)</span>
                <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${
                  pfEsi?.pfStatus === "ACTIVE" ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"
                }`}>
                  {pfEsi?.pfStatus || "NOT CONFIGURED"}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-slate-400 block font-medium">Universal Account Number (UAN)</span>
                  <span className="text-sm font-mono font-bold text-slate-800">
                    {pfEsi?.uanNumber || "Pending Enrollment"}
                  </span>
                </div>

                <div>
                  <span className="text-slate-400 block font-medium">PF Member ID</span>
                  <span className="text-sm font-mono font-bold text-slate-800">
                    {pfEsi?.pfMemberId || "Pending Generation"}
                  </span>
                </div>

                <div className="pt-2 border-t border-slate-200 text-[11px] text-slate-500">
                  Statutory rates: 12% Employee Contribution + 12% Employer Contribution.
                </div>
              </div>
            </div>

            {/* ESI Card */}
            <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 text-sm">Employee State Insurance (ESIC)</span>
                <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${
                  pfEsi?.esiEligibility ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"
                }`}>
                  {pfEsi?.esiEligibility ? "ELIGIBLE (ACTIVE)" : "EXEMPT / INELIGIBLE"}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-slate-400 block font-medium">ESIC Insurance IP Number</span>
                  <span className="text-sm font-mono font-bold text-slate-800">
                    {pfEsi?.esicNumber || "Not Applicable"}
                  </span>
                </div>

                <div>
                  <span className="text-slate-400 block font-medium">Verification Status</span>
                  <span className="text-sm font-semibold text-slate-800">
                    {pfEsi?.esiStatus || "Active"}
                  </span>
                </div>

                <div className="pt-2 border-t border-slate-200 text-[11px] text-slate-500">
                  Statutory rates: 0.75% Employee Contribution + 3.25% Employer Contribution.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Bank Details & Passbook Upload */}
      {activeTab === "bank" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-blue-600" />
              Registered Salary Bank Account
            </h3>

            {bankDetail ? (
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Account Status</span>
                  <span className={`px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                    bankDetail.verificationStatus === "VERIFIED"
                      ? "bg-emerald-100 text-emerald-800"
                      : bankDetail.verificationStatus === "REJECTED"
                      ? "bg-rose-100 text-rose-800"
                      : "bg-amber-100 text-amber-800"
                  }`}>
                    {bankDetail.verificationStatus}
                  </span>
                </div>

                <div>
                  <span className="text-slate-400 block">Bank Name</span>
                  <span className="text-sm font-bold text-slate-800">{bankDetail.bankName}</span>
                </div>

                <div>
                  <span className="text-slate-400 block">Account Holder</span>
                  <span className="text-sm font-semibold text-slate-800">{bankDetail.accountHolderName}</span>
                </div>

                <div>
                  <span className="text-slate-400 block">Masked Account Number</span>
                  <span className="text-sm font-mono font-bold text-slate-800">{bankDetail.accountNumberMasked}</span>
                </div>

                <div>
                  <span className="text-slate-400 block">IFSC Code</span>
                  <span className="text-sm font-mono font-bold text-slate-800">{bankDetail.ifscCode}</span>
                </div>

                {bankDetail.passbookDocumentUrl && (
                  <div className="pt-2 border-t border-slate-200">
                    <a
                      href={bankDetail.passbookDocumentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 font-semibold hover:underline flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Uploaded Passbook Proof
                    </a>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-6 text-center text-slate-500 bg-slate-50 rounded-2xl border border-slate-200">
                <p className="text-xs">No bank details registered yet.</p>
              </div>
            )}
          </div>

          {/* Passbook / Cheque Upload Form */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
              <UploadCloud className="w-5 h-5 text-indigo-600" />
              Upload Bank Passbook / Cancelled Cheque
            </h3>
            <p className="text-xs text-slate-500">
              Upload a clear photo or scan of your bank passbook first page or cancelled cheque for HR account verification.
            </p>

            <form onSubmit={handlePassbookUpload} className="space-y-4 pt-2">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Passbook Proof File</label>
                <input
                  type="file"
                  required
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={(e) => setPassbookFile(e.target.files?.[0] || null)}
                  className="w-full text-xs border border-slate-300 rounded-xl p-2 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                />
              </div>

              <button
                type="submit"
                disabled={passbookUploading}
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-all"
              >
                {passbookUploading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Upload Proof for Verification
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Tab 4: Digital ID Card & QR */}
      {activeTab === "idcard" && (
        <div className="flex flex-col items-center justify-center gap-6 py-4">
          <div className="w-full rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Your Official BSC Digital ID Card</h3>
                <p className="text-xs text-slate-500">Scan the QR code on the back of the card to open your verified digital profile.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`/api/employees/${employee.id}/qr-card?side=both&layout=card&download=1`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download ID Card PDF
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Print Card View
                </button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
              <div className="flex min-w-max flex-wrap items-start justify-center gap-8">
                <figure className="flex flex-col items-center gap-2">
                  <CardSidePreview employeeId={Number(employee.id)} side="front" mode="finished" scale={1.35} alt={`${employee.name} ID Card Front`} />
                  <figcaption className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">Front side</figcaption>
                </figure>
                <figure className="flex flex-col items-center gap-2">
                  <CardSidePreview employeeId={Number(employee.id)} side="back" mode="finished" scale={1.35} alt={`${employee.name} ID Card Back`} />
                  <figcaption className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">Back side</figcaption>
                </figure>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
