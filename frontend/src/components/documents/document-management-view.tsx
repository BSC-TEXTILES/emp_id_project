"use client";

import { useState, useEffect, useMemo } from "react";
import {
  FileText,
  Upload,
  CheckCircle,
  XCircle,
  Clock,
  Eye,
  Download,
  RefreshCw,
  Search,
  Plus,
  AlertTriangle,
  Layers,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type DocItem = {
  id: number;
  employeeId: number;
  categoryId: number;
  version: number;
  title: string;
  description: string | null;
  fileName: string;
  filePath: string;
  mimeType: string;
  size: number;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
  hrRemarks: string | null;
  expiresAt: string | null;
  uploadedAt: string;
  category: { id: number; name: string; group: string; isMandatory: boolean };
  employee: { id: number; employeeCode: string; fullName: string; department?: { name: string }; location?: { name: string } };
  uploadedBy?: { name: string };
  verifiedBy?: { name: string };
};

type Category = {
  id: number;
  group: string;
  name: string;
  code: string | null;
  description: string | null;
  isMandatory: boolean;
};

export function DocumentManagementView() {
  const [activeTab, setActiveTab] = useState<"all" | "missing" | "expired" | "categories">("all");
  const [documents, setDocuments] = useState<DocItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [employees, setEmployees] = useState<{ id: number; employeeCode: string; fullName: string }[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<string>("ALL");
  const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("ALL");

  // Modals
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isReplaceOpen, setIsReplaceOpen] = useState(false);
  const [isVerifyOpen, setIsVerifyOpen] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isNewCategoryOpen, setIsNewCategoryOpen] = useState(false);

  const [selectedDoc, setSelectedDoc] = useState<DocItem | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<"VERIFIED" | "REJECTED" | "PENDING">("VERIFIED");
  const [verifyRemarks, setVerifyRemarks] = useState("");

  // Upload state
  const [uploadEmployeeId, setUploadEmployeeId] = useState("");
  const [uploadCategoryId, setUploadCategoryId] = useState("");
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadExpiresAt, setUploadExpiresAt] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // New Category state
  const [catGroup, setCatGroup] = useState("PERSONAL");
  const [catName, setCatName] = useState("");
  const [catCode, setCatCode] = useState("");
  const [catMandatory, setCatMandatory] = useState(false);

  useEffect(() => {
    fetchInitialData();
  }, []);

  async function fetchInitialData() {
    setLoading(true);
    try {
      const [docRes, catRes, empRes] = await Promise.all([
        fetch("/api/documents?pageSize=100"),
        fetch("/api/documents/categories"),
        fetch("/api/employees?pageSize=200"),
      ]);

      if (docRes.ok) {
        const docData = await docRes.json();
        setDocuments(docData.rows || []);
      }
      if (catRes.ok) {
        const catData = await catRes.json();
        setCategories(catData || []);
      }
      if (empRes.ok) {
        const empData = await empRes.json();
        setEmployees(empData.rows || []);
      }
    } catch {
      toast.error("Failed to load document records");
    } finally {
      setLoading(false);
    }
  }

  const filteredDocs = useMemo(() => {
    return documents.filter((doc) => {
      if (selectedGroup !== "ALL" && doc.category.group !== selectedGroup) return false;
      if (selectedStatus !== "ALL" && doc.verificationStatus !== selectedStatus) return false;
      if (selectedEmployeeId !== "ALL" && doc.employeeId.toString() !== selectedEmployeeId) return false;
      if (search) {
        const q = search.toLowerCase();
        const matchesTitle = doc.title.toLowerCase().includes(q);
        const matchesName = doc.employee?.fullName.toLowerCase().includes(q);
        const matchesCode = doc.employee?.employeeCode.toLowerCase().includes(q);
        const matchesCat = doc.category?.name.toLowerCase().includes(q);
        if (!matchesTitle && !matchesName && !matchesCode && !matchesCat) return false;
      }
      return true;
    });
  }, [documents, selectedGroup, selectedStatus, selectedEmployeeId, search]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile) {
      toast.error("Please select a file to upload");
      return;
    }
    if (!uploadEmployeeId || !uploadCategoryId) {
      toast.error("Please select an employee and document category");
      return;
    }

    setUploading(true);
    const fd = new FormData();
    fd.append("file", uploadFile);
    fd.append("employeeId", uploadEmployeeId);
    fd.append("categoryId", uploadCategoryId);
    if (uploadTitle) fd.append("title", uploadTitle);
    if (uploadExpiresAt) fd.append("expiresAt", uploadExpiresAt);

    try {
      const res = await fetch("/api/documents", { method: "POST", body: fd });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Upload failed");
      }
      toast.success("Document uploaded successfully");
      setIsUploadOpen(false);
      setUploadFile(null);
      setUploadTitle("");
      setUploadExpiresAt("");
      fetchInitialData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to upload document");
    } finally {
      setUploading(false);
    }
  }

  async function handleReplace(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDoc || !uploadFile) {
      toast.error("Please select a replacement file");
      return;
    }

    setUploading(true);
    const fd = new FormData();
    fd.append("file", uploadFile);
    if (uploadTitle) fd.append("title", uploadTitle);
    if (uploadExpiresAt) fd.append("expiresAt", uploadExpiresAt);

    try {
      const res = await fetch(`/api/documents/${selectedDoc.id}/replace`, { method: "POST", body: fd });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Replacement failed");
      }
      toast.success("Document replaced with a new version");
      setIsReplaceOpen(false);
      setUploadFile(null);
      fetchInitialData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to replace document");
    } finally {
      setUploading(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDoc) return;

    try {
      const res = await fetch(`/api/documents/${selectedDoc.id}/verify`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: verifyStatus, remarks: verifyRemarks }),
      });
      if (!res.ok) throw new Error("Verification update failed");
      toast.success(`Document marked as ${verifyStatus}`);
      setIsVerifyOpen(false);
      setVerifyRemarks("");
      fetchInitialData();
    } catch {
      toast.error("Could not update verification status");
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) {
      toast.error("Please enter a category name");
      return;
    }

    try {
      const res = await fetch("/api/documents/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          group: catGroup,
          name: catName.trim(),
          code: catCode.trim() || undefined,
          isMandatory: catMandatory,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to create category");
      }
      toast.success("Document category created");
      setIsNewCategoryOpen(false);
      setCatName("");
      setCatCode("");
      setCatMandatory(false);
      fetchInitialData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create category");
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Header & Actions */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <FileText className="w-6 h-6 text-indigo-600" />
            Employee Document Management
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Store, categorize, verify, and version employee identity, educational, statutory, and HR records.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setIsNewCategoryOpen(true)}
            className="flex items-center gap-1.5"
          >
            <Layers className="w-4 h-4" />
            New Category
          </Button>
          <Button
            onClick={() => {
              setUploadEmployeeId(employees[0]?.id.toString() || "");
              setUploadCategoryId(categories[0]?.id.toString() || "");
              setIsUploadOpen(true);
            }}
            className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            <Upload className="w-4 h-4" />
            Upload Document
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setActiveTab("all")}
          className={`px-4 py-2 font-medium text-sm rounded-lg transition-colors ${
            activeTab === "all"
              ? "bg-indigo-50 text-indigo-700 font-semibold"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          All Documents ({documents.length})
        </button>
        <button
          onClick={() => setActiveTab("missing")}
          className={`px-4 py-2 font-medium text-sm rounded-lg transition-colors ${
            activeTab === "missing"
              ? "bg-amber-50 text-amber-700 font-semibold"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <AlertTriangle className="w-4 h-4 inline mr-1 text-amber-500" />
          Mandatory & Missing
        </button>
        <button
          onClick={() => setActiveTab("expired")}
          className={`px-4 py-2 font-medium text-sm rounded-lg transition-colors ${
            activeTab === "expired"
              ? "bg-rose-50 text-rose-700 font-semibold"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Clock className="w-4 h-4 inline mr-1 text-rose-500" />
          Expiring & Expired
        </button>
        <button
          onClick={() => setActiveTab("categories")}
          className={`px-4 py-2 font-medium text-sm rounded-lg transition-colors ${
            activeTab === "categories"
              ? "bg-slate-100 text-slate-800 font-semibold"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Categories & Subsections ({categories.length})
        </button>
      </div>

      {/* Tab: All Documents */}
      {activeTab === "all" && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                placeholder="Search employee or document..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <select
                value={selectedGroup}
                onChange={(e) => setSelectedGroup(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">All Categories</option>
                <option value="PERSONAL">A. Personal Documents</option>
                <option value="EDUCATION">B. Education Documents</option>
                <option value="EMPLOYMENT">C. Employment Documents</option>
                <option value="PF_ESI">D. PF and ESI Documents</option>
                <option value="BANK">E. Bank Documents</option>
                <option value="HR_COMPANY">F. HR and Company Documents</option>
              </select>
            </div>
            <div>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">All Verification Statuses</option>
                <option value="PENDING">Pending Review</option>
                <option value="VERIFIED">Verified</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>
            <div>
              <select
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">All Employees</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employeeCode} - {emp.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Table */}
          {loading ? (
            <div className="p-12 text-center text-slate-400">Loading documents...</div>
          ) : filteredDocs.length === 0 ? (
            <div className="bg-white p-12 text-center rounded-xl border border-slate-200">
              <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-slate-700">No documents found</h3>
              <p className="text-sm text-slate-400 mt-1">Upload employee documents to track them here.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Document Title</th>
                      <th className="px-4 py-3">Category & Group</th>
                      <th className="px-4 py-3">Version</th>
                      <th className="px-4 py-3">Uploaded</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDocs.map((doc) => (
                      <tr key={doc.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          <div>{doc.employee?.fullName}</div>
                          <div className="text-xs text-slate-400 font-mono">{doc.employee?.employeeCode}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{doc.title}</div>
                          <div className="text-xs text-slate-400 truncate max-w-xs">{doc.fileName} ({(doc.size / 1024).toFixed(0)} KB)</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-block px-2 py-0.5 text-xs rounded bg-slate-100 text-slate-700 font-medium mr-1.5">
                            {doc.category?.group}
                          </span>
                          <span className="text-slate-600 text-xs">{doc.category?.name}</span>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">
                            v{doc.version}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          <div>{new Date(doc.uploadedAt).toLocaleDateString()}</div>
                          <div className="text-slate-400">by {doc.uploadedBy?.name || "HR"}</div>
                        </td>
                        <td className="px-4 py-3">
                          {doc.verificationStatus === "VERIFIED" && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                              <CheckCircle className="w-3.5 h-3.5" /> Verified
                            </span>
                          )}
                          {doc.verificationStatus === "PENDING" && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                              <Clock className="w-3.5 h-3.5" /> Pending
                            </span>
                          )}
                          {doc.verificationStatus === "REJECTED" && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full">
                              <XCircle className="w-3.5 h-3.5" /> Rejected
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => {
                                setSelectedDoc(doc);
                                setIsPreviewOpen(true);
                              }}
                              title="Preview"
                              className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <a
                              href={`/api/documents/${doc.id}/file`}
                              download={doc.fileName}
                              title="Download"
                              className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                            <button
                              onClick={() => {
                                setSelectedDoc(doc);
                                setVerifyStatus(doc.verificationStatus === "VERIFIED" ? "VERIFIED" : "PENDING");
                                setVerifyRemarks(doc.hrRemarks || "");
                                setIsVerifyOpen(true);
                              }}
                              title="Verify / Review"
                              className="p-1 text-slate-500 hover:text-emerald-600 hover:bg-slate-100 rounded"
                            >
                              <CheckCircle className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => {
                                setSelectedDoc(doc);
                                setUploadTitle(doc.title);
                                setIsReplaceOpen(true);
                              }}
                              title="Replace with new version"
                              className="p-1 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded"
                            >
                              <RefreshCw className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab: Categories & Subsections */}
      {activeTab === "categories" && (
        <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-6">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg font-bold text-slate-800">Standard Document Categories & Subcategories</h2>
              <p className="text-sm text-slate-500">
                All 6 statutory and operational category groups. Admins can create additional categories.
              </p>
            </div>
            <Button onClick={() => setIsNewCategoryOpen(true)} className="bg-indigo-600 text-white">
              <Plus className="w-4 h-4 mr-1" /> Add Category
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {["PERSONAL", "EDUCATION", "EMPLOYMENT", "PF_ESI", "BANK", "HR_COMPANY"].map((groupKey) => {
              const groupCats = categories.filter((c) => c.group === groupKey);
              const groupLabels: Record<string, string> = {
                PERSONAL: "A. Personal Documents",
                EDUCATION: "B. Education Documents",
                EMPLOYMENT: "C. Employment Documents",
                PF_ESI: "D. PF & ESI Documents",
                BANK: "E. Bank Documents",
                HR_COMPANY: "F. HR & Company Documents",
              };
              return (
                <div key={groupKey} className="border border-slate-200 rounded-lg p-4 bg-slate-50/50">
                  <h3 className="font-semibold text-slate-800 text-sm mb-3 border-b border-slate-200 pb-2">
                    {groupLabels[groupKey] || groupKey} ({groupCats.length})
                  </h3>
                  <ul className="space-y-1.5">
                    {groupCats.map((cat) => (
                      <li key={cat.id} className="text-xs text-slate-700 flex justify-between items-center py-1 border-b border-slate-100 last:border-0">
                        <span>{cat.name}</span>
                        {cat.isMandatory && (
                          <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded font-semibold">
                            Mandatory
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Upload Modal */}
      <Dialog open={isUploadOpen} onOpenChange={setIsUploadOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleUpload} className="space-y-4">
            <h2 className="text-lg font-bold text-slate-800">Upload Employee Document</h2>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Select Employee *</label>
              <select
                value={uploadEmployeeId}
                onChange={(e) => setUploadEmployeeId(e.target.value)}
                required
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employeeCode} - {emp.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Document Category *</label>
              <select
                value={uploadCategoryId}
                onChange={(e) => setUploadCategoryId(e.target.value)}
                required
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    [{cat.group}] {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Document Title</label>
              <input
                type="text"
                placeholder="e.g. 10th Marks Card"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Expiry Date (if applicable)</label>
              <input
                type="date"
                value={uploadExpiresAt}
                onChange={(e) => setUploadExpiresAt(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">File (PDF, JPG, PNG, WEBP) *</label>
              <input
                type="file"
                required
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="outline" onClick={() => setIsUploadOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={uploading} className="bg-indigo-600 text-white">
                {uploading ? "Uploading..." : "Upload Document"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Replace Modal */}
      <Dialog open={isReplaceOpen} onOpenChange={setIsReplaceOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleReplace} className="space-y-4">
            <h2 className="text-lg font-bold text-slate-800">Replace Document (Version {selectedDoc ? selectedDoc.version + 1 : 2})</h2>
            <p className="text-xs text-slate-500">
              Replacing this document will archive version {selectedDoc?.version} and create an active version {selectedDoc ? selectedDoc.version + 1 : 2}.
            </p>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Title</label>
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">New File *</label>
              <input
                type="file"
                required
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="outline" onClick={() => setIsReplaceOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={uploading} className="bg-indigo-600 text-white">
                {uploading ? "Replacing..." : "Upload New Version"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Verify / Review Modal */}
      <Dialog open={isVerifyOpen} onOpenChange={setIsVerifyOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleVerify} className="space-y-4">
            <h2 className="text-lg font-bold text-slate-800">Review & Verify Document</h2>
            <p className="text-sm text-slate-600 font-medium">
              {selectedDoc?.title} - {selectedDoc?.employee?.fullName}
            </p>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Verification Decision *</label>
              <div className="flex gap-4">
                <label className="flex items-center gap-2 text-sm text-emerald-700">
                  <input
                    type="radio"
                    name="status"
                    checked={verifyStatus === "VERIFIED"}
                    onChange={() => setVerifyStatus("VERIFIED")}
                  />
                  Verified & Approved
                </label>
                <label className="flex items-center gap-2 text-sm text-rose-700">
                  <input
                    type="radio"
                    name="status"
                    checked={verifyStatus === "REJECTED"}
                    onChange={() => setVerifyStatus("REJECTED")}
                  />
                  Reject / Needs Correction
                </label>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">HR Remarks / Feedback</label>
              <textarea
                rows={3}
                placeholder="Reason or notes..."
                value={verifyRemarks}
                onChange={(e) => setVerifyRemarks(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="outline" onClick={() => setIsVerifyOpen(false)}>Cancel</Button>
              <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700 text-white">
                Submit Review
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Preview Modal */}
      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        <DialogContent className="max-w-3xl h-[80vh] flex flex-col p-4">
          <div className="flex justify-between items-center border-b pb-2 mb-2">
            <h3 className="font-bold text-slate-800">{selectedDoc?.title}</h3>
            <a
              href={`/api/documents/${selectedDoc?.id}/file`}
              download={selectedDoc?.fileName}
              className="text-xs text-indigo-600 font-semibold flex items-center gap-1 hover:underline"
            >
              <Download className="w-3.5 h-3.5" /> Download File
            </a>
          </div>
          <div className="flex-1 w-full bg-slate-100 rounded overflow-hidden flex items-center justify-center">
            {selectedDoc?.mimeType.includes("pdf") ? (
              <iframe
                src={`/api/documents/${selectedDoc?.id}/file`}
                className="w-full h-full border-0"
                title={selectedDoc?.title}
              />
            ) : (
              <img
                src={`/api/documents/${selectedDoc?.id}/file`}
                alt={selectedDoc?.title}
                className="max-h-full max-w-full object-contain"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* New Category Modal */}
      <Dialog open={isNewCategoryOpen} onOpenChange={setIsNewCategoryOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleCreateCategory} className="space-y-4">
            <h2 className="text-lg font-bold text-slate-800">Add Document Category</h2>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Group *</label>
              <select
                value={catGroup}
                onChange={(e) => setCatGroup(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              >
                <option value="PERSONAL">A. Personal Documents</option>
                <option value="EDUCATION">B. Education Documents</option>
                <option value="EMPLOYMENT">C. Employment Documents</option>
                <option value="PF_ESI">D. PF & ESI Documents</option>
                <option value="BANK">E. Bank Documents</option>
                <option value="HR_COMPANY">F. HR & Company Documents</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Category Name *</label>
              <input
                type="text"
                placeholder="e.g. Police Verification Certificate"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                required
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">Category Code (Optional)</label>
              <input
                type="text"
                placeholder="e.g. POLICE_VERIFY"
                value={catCode}
                onChange={(e) => setCatCode(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg p-2 font-mono uppercase"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="isMandatory"
                checked={catMandatory}
                onChange={(e) => setCatMandatory(e.target.checked)}
                className="rounded"
              />
              <label htmlFor="isMandatory" className="text-xs font-medium text-slate-700">
                Mandatory document for all employees
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="outline" onClick={() => setIsNewCategoryOpen(false)}>Cancel</Button>
              <Button type="submit" className="bg-indigo-600 text-white">Create Category</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
