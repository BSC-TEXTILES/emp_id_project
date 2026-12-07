"use client";

import React, { useState, useEffect } from "react";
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
import { BrandLogo } from "@/components/brand/brand-logo";

interface EmployeePortalData {
  employee: {
    id: string;
    employeeId: string;
    name: string;
    email: string;
    phone: string;
    designation: string;
    department?: { name: string } | null;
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
      const res = await fetch("/api/employee-portal/dashboard");
      const json = await res.json();
      if (res.ok && json.data) {
        setData(json.data);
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
      <div className="p-8 bg-amber-50 rounded-2xl border border-amber-200 text-amber-800 text-center">
        <AlertTriangle className="w-8 h-8 mx-auto mb-2 text-amber-600" />
        <h3 className="font-bold text-base">Employee Profile Not Found</h3>
        <p className="text-xs mt-1">Please ensure your user account is linked to an active employee ID in BSC HRMS.</p>
      </div>
    );
  }

  const { employee, documents, pfEsi, bankDetail, missingMandatoryCategories } = data;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Employee Profile Header Card */}
      <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 relative z-10">
          <div className="flex items-center gap-5">
            <div className="w-20 h-20 rounded-2xl bg-white/10 border-2 border-white/20 p-1 flex items-center justify-center backdrop-blur-md overflow-hidden shadow-inner">
              {employee.photoUrl ? (
                <img src={employee.photoUrl} alt={employee.name} className="w-full h-full object-cover rounded-xl" />
              ) : (
                <User className="w-10 h-10 text-blue-200" />
              )}
            </div>

            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold text-white">{employee.name}</h1>
                <span className="bg-blue-500/30 text-blue-200 text-xs px-3 py-1 rounded-full font-mono font-semibold border border-blue-400/30">
                  {employee.employeeId}
                </span>
              </div>
              <p className="text-blue-200 text-sm mt-1">{employee.designation} • {employee.department?.name || "Textile Operations"}</p>
              <p className="text-xs text-blue-300/80 mt-0.5">{employee.storeLocation?.name || "Bengaluru Main Branch"} ({employee.storeLocation?.code || "BLR-01"})</p>
            </div>
          </div>

          {employee.qrCode && (
            <div className="bg-white p-2.5 rounded-2xl shadow-lg border border-white/20 flex flex-col items-center">
              <img src={employee.qrCode} alt="Employee QR Code" className="w-20 h-20 rounded-lg" />
              <span className="text-[10px] text-slate-600 font-mono font-bold mt-1">Official QR ID</span>
            </div>
          )}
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
        <div className="flex flex-col items-center justify-center py-6">
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
            {/* ID Card Header */}
            <div className="bg-gradient-to-r from-blue-900 to-indigo-900 p-5 text-center text-white">
              <div className="mx-auto mb-2 w-fit rounded-lg bg-white px-3 py-1.5">
                <BrandLogo className="h-9" />
              </div>
              <div className="text-sm font-bold mt-0.5">OFFICIAL EMPLOYEE ID CARD</div>
            </div>

            {/* ID Card Body */}
            <div className="p-6 flex flex-col items-center text-center space-y-4">
              <div className="w-24 h-24 rounded-2xl bg-slate-100 border-2 border-slate-200 overflow-hidden shadow-inner flex items-center justify-center">
                {employee.photoUrl ? (
                  <img src={employee.photoUrl} alt={employee.name} className="w-full h-full object-cover" />
                ) : (
                  <User className="w-12 h-12 text-slate-400" />
                )}
              </div>

              <div>
                <h3 className="text-lg font-bold text-slate-900">{employee.name}</h3>
                <p className="text-xs font-semibold text-blue-600 uppercase tracking-wide">{employee.designation}</p>
                <div className="text-xs text-slate-500 mt-1 font-mono">ID: {employee.employeeId}</div>
              </div>

              {employee.qrCode && (
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col items-center shadow-xs">
                  <img src={employee.qrCode} alt="Employee QR Code" className="w-32 h-32" />
                  <span className="text-[10px] text-slate-500 font-mono mt-1 font-semibold">Scan to verify credentials</span>
                </div>
              )}

              <div className="w-full pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
                <div>{employee.department?.name || "Textile Operations"}</div>
                <div>{employee.storeLocation?.name || "Main Hub"}</div>
              </div>
            </div>

            {/* ID Card Footer */}
            <div className="bg-slate-50 p-3 text-center border-t border-slate-100">
              <button
                onClick={() => window.print()}
                className="text-xs font-semibold text-blue-600 hover:underline flex items-center justify-center gap-1.5 mx-auto"
              >
                <Download className="w-3.5 h-3.5" />
                Print / Save ID Card
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
