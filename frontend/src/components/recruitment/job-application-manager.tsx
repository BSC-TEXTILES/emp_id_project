"use client";

import React, { useState, useEffect } from "react";
import { 
  Briefcase, 
  Search, 
  Filter, 
  UserCheck, 
  FileText, 
  Calendar, 
  Clock, 
  AlertCircle, 
  CheckCircle2, 
  Eye, 
  UserPlus, 
  Loader2, 
  ExternalLink, 
  Phone, 
  Mail
} from "lucide-react";

interface JobApplication {
  id: string;
  candidateName: string;
  email: string;
  phone: string;
  appliedPosition: string;
  departmentId?: string | null;
  department?: { id: string; name: string } | null;
  storeLocationId?: string | null;
  storeLocation?: { id: string; name: string; code: string } | null;
  resumeUrl: string;
  status: "NEW" | "UNDER_REVIEW" | "SHORTLISTED" | "INTERVIEW_SCHEDULED" | "SELECTED" | "REJECTED" | "ON_HOLD" | "JOINED";
  experienceYears?: number | null;
  expectedSalary?: number | null;
  currentSalary?: number | null;
  interviewNotes?: string | null;
  interviewDate?: string | null;
  createdEmployeeId?: string | null;
  createdEmployee?: { id: string; employeeId: string; name: string; qrCode: string | null } | null;
  createdAt: string;
}

type Option = { id: number; name: string };
type HireOptions = { locations: Option[]; departments: Option[]; designations: Option[]; employmentTypes: Option[] };

type ApplicationRow = {
  id: number;
  fullName: string | null;
  email: string | null;
  mobile: string | null;
  applyingPosition: string | null;
  preferredLocationId: number | null;
  preferredLocation: { id: number; name: string } | null;
  status: JobApplication["status"];
  totalExperience: string | number | null;
  expectedSalary: string | number | null;
  interviewNotes: string | null;
  interviewDate: string | null;
  convertedEmployeeId: number | null;
  convertedEmployee: { id: number; employeeCode: string; fullName: string } | null;
  createdAt: string;
};

/** Maps a job_applications row from GET /api/job-applications to this screen's shape. */
function toApplication(r: ApplicationRow): JobApplication {
  return {
    id: String(r.id),
    candidateName: r.fullName ?? "",
    email: r.email ?? "",
    phone: r.mobile ?? "",
    appliedPosition: r.applyingPosition ?? "",
    storeLocationId: r.preferredLocationId != null ? String(r.preferredLocationId) : null,
    storeLocation: r.preferredLocation ? { id: String(r.preferredLocation.id), name: r.preferredLocation.name, code: "" } : null,
    resumeUrl: "",
    status: r.status,
    experienceYears: r.totalExperience != null && r.totalExperience !== "" ? Number.parseFloat(String(r.totalExperience)) || 0 : null,
    expectedSalary: r.expectedSalary != null ? Number(r.expectedSalary) : null,
    interviewNotes: r.interviewNotes ?? null,
    interviewDate: r.interviewDate ?? null,
    createdEmployeeId: r.convertedEmployeeId != null ? String(r.convertedEmployeeId) : null,
    createdEmployee: r.convertedEmployee
      ? { id: String(r.convertedEmployee.id), employeeId: r.convertedEmployee.employeeCode, name: r.convertedEmployee.fullName, qrCode: "issued" }
      : null,
    createdAt: r.createdAt,
  };
}

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  NEW: { label: "New Application", color: "text-blue-700", bg: "bg-blue-50 border-blue-200" },
  UNDER_REVIEW: { label: "Under Review", color: "text-amber-700", bg: "bg-amber-50 border-amber-200" },
  SHORTLISTED: { label: "Shortlisted", color: "text-purple-700", bg: "bg-purple-50 border-purple-200" },
  INTERVIEW_SCHEDULED: { label: "Interview Scheduled", color: "text-indigo-700", bg: "bg-indigo-50 border-indigo-200" },
  SELECTED: { label: "Selected", color: "text-emerald-700", bg: "bg-emerald-50 border-emerald-200" },
  REJECTED: { label: "Rejected", color: "text-rose-700", bg: "bg-rose-50 border-rose-200" },
  ON_HOLD: { label: "On Hold", color: "text-slate-700", bg: "bg-slate-100 border-slate-200" },
  JOINED: { label: "Joined (Employee)", color: "text-teal-700", bg: "bg-teal-50 border-teal-200" },
};

export function JobApplicationManager({ canManage = false, options }: { canManage?: boolean; options: HireOptions }) {
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [selectedApp, setSelectedApp] = useState<JobApplication | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [hired, setHired] = useState<{ id: number; employeeCode: string } | null>(null);

  // Status Update & Interview Modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [newStatus, setNewStatus] = useState<string>("NEW");
  const [interviewDate, setInterviewDate] = useState<string>("");
  const [interviewNotes, setInterviewNotes] = useState<string>("");

  // Convert to Employee Modal
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertForm, setConvertForm] = useState({
    locationId: "",
    departmentId: "",
    designationId: "",
    employmentTypeId: "",
    fatherName: "",
    dateOfJoining: new Date().toISOString().split("T")[0],
    uanNumber: "",
    esicNumber: "",
    bankAccountNumber: "",
    ifscCode: "",
    bankName: "",
    accountHolderName: "",
  });

  const fetchApplications = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/job-applications?pageSize=100", { cache: "no-store" });
      const data = await res.json();
      if (res.ok) {
        setApplications(((data.rows as ApplicationRow[]) || []).map(toApplication));
      } else {
        setMessage({ type: "error", text: data.error || "Failed to load job applications" });
      }
    } catch {
      setMessage({ type: "error", text: "Network error loading applications" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
  }, []);

  const handleStatusUpdate = async () => {
    if (!selectedApp) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/job-applications/${selectedApp.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({
          status: newStatus,
          interviewDate: interviewDate || undefined,
          interviewNotes: interviewNotes || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setMessage({ type: "success", text: `Application updated to ${newStatus}` });
        setStatusModalOpen(false);
        fetchApplications();
        if (selectedApp) {
          setSelectedApp({ ...selectedApp, status: newStatus as JobApplication["status"], interviewDate, interviewNotes });
        }
      } else {
        setMessage({ type: "error", text: data.error || "Failed to update status" });
      }
    } catch {
      setMessage({ type: "error", text: "Error submitting status update" });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConvertToEmployee = async () => {
    if (!selectedApp) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/job-applications/${selectedApp.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({
          joiningDate: convertForm.dateOfJoining,
          locationId: convertForm.locationId,
          departmentId: convertForm.departmentId,
          designationId: convertForm.designationId,
          employmentTypeId: convertForm.employmentTypeId || undefined,
          fatherName: convertForm.fatherName || undefined,
          bankDetails: convertForm.bankAccountNumber ? {
            accountNumber: convertForm.bankAccountNumber,
            ifscCode: convertForm.ifscCode,
            bankName: convertForm.bankName,
            accountHolderName: convertForm.accountHolderName || selectedApp.candidateName,
          } : undefined,
          pfEsiDetails: (convertForm.uanNumber || convertForm.esicNumber) ? {
            uanNumber: convertForm.uanNumber,
            esicNumber: convertForm.esicNumber,
          } : undefined,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setHired(data.employee);
        setMessage({
          type: "success",
          text: `Candidate hired as ${data.employee.employeeCode}. Employee record, QR code and ID card are ready, and the on-boarding lifecycle is complete.`,
        });
        setSelectedApp(null);
        setConvertModalOpen(false);
        fetchApplications();
      } else {
        const firstField = data.fieldErrors ? Object.values(data.fieldErrors)[0] : null;
        setMessage({ type: "error", text: (firstField as string) || data.error || "Failed to convert candidate to employee" });
      }
    } catch {
      setMessage({ type: "error", text: "Error converting candidate to employee" });
    } finally {
      setActionLoading(false);
    }
  };

  const filteredApps = applications.filter((app) => {
    const matchesSearch = 
      app.candidateName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      app.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      app.phone.toLowerCase().includes(searchTerm.toLowerCase()) ||
      app.appliedPosition.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === "ALL" || app.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 bg-gradient-to-r from-blue-900 to-indigo-900 rounded-2xl text-white shadow-xl">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-3">
            <Briefcase className="w-7 h-7 text-blue-300" />
            Recruitment & Job Application Management
          </h1>
          <p className="text-blue-100 text-sm mt-1">
            Track candidates, manage interview stages, and seamlessly onboard hired candidates with auto-generated QR codes.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <a
            href="/apply"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl text-sm transition-all shadow-md"
          >
            <ExternalLink className="w-4 h-4" />
            Public Job Application Form
          </a>
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-xl flex items-center justify-between border ${message.type === "success" ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-rose-50 text-rose-800 border-rose-200"}`}>
          <div className="flex items-center gap-3">
            {message.type === "success" ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <AlertCircle className="w-5 h-5 text-rose-600" />}
            <span className="text-sm font-medium">{message.text}</span>
            {message.type === "success" && hired ? (
              <a href={`/dashboard/employees/${hired.id}`} className="text-sm font-semibold underline">
                Open employee
              </a>
            ) : null}
          </div>
          <button onClick={() => setMessage(null)} className="text-xs font-semibold uppercase hover:underline">Dismiss</button>
        </div>
      )}

      {/* Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        {Object.entries(STATUS_CONFIG).map(([key, config]) => {
          const count = applications.filter((a) => a.status === key).length;
          return (
            <div 
              key={key} 
              onClick={() => setStatusFilter(statusFilter === key ? "ALL" : key)}
              className={`p-3 rounded-xl border cursor-pointer transition-all ${
                statusFilter === key ? "ring-2 ring-blue-500 shadow-md bg-white" : "bg-white/80 hover:bg-white"
              }`}
            >
              <div className="text-xs font-semibold text-slate-500 truncate">{config.label}</div>
              <div className={`text-xl font-bold mt-1 ${config.color}`}>{count}</div>
            </div>
          );
        })}
      </div>

      {/* Controls */}
      <div className="flex flex-col md:flex-row gap-4 justify-between items-center bg-white p-4 rounded-2xl shadow-sm border border-slate-200">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="Search candidate, role, email, phone..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <Filter className="w-4 h-4 text-slate-500" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-sm border border-slate-300 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="ALL">All Application Stages</option>
            {Object.entries(STATUS_CONFIG).map(([val, conf]) => (
              <option key={val} value={val}>{conf.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Content: Split List and Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Applications List */}
        <div className="lg:col-span-2 space-y-3">
          {loading ? (
            <div className="flex items-center justify-center p-12 bg-white rounded-2xl border border-slate-200">
              <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="text-center p-12 bg-white rounded-2xl border border-slate-200 text-slate-500">
              <Briefcase className="w-12 h-12 mx-auto text-slate-300 mb-3" />
              <p className="font-medium text-slate-700">No applications found</p>
              <p className="text-sm mt-1">Try clearing your search filters or share the public application link.</p>
            </div>
          ) : (
            filteredApps.map((app) => {
              const statusCfg = STATUS_CONFIG[app.status] || { label: app.status, color: "text-slate-700", bg: "bg-slate-100 border-slate-200" };
              const isSelected = selectedApp?.id === app.id;

              return (
                <div
                  key={app.id}
                  onClick={() => setSelectedApp(app)}
                  className={`p-5 rounded-2xl border transition-all cursor-pointer bg-white ${
                    isSelected ? "ring-2 ring-blue-500 shadow-md border-blue-200" : "hover:border-slate-300 shadow-sm"
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-slate-900 text-base">{app.candidateName}</h3>
                        <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${statusCfg.bg} ${statusCfg.color}`}>
                          {statusCfg.label}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-blue-600 mt-0.5">{app.appliedPosition}</p>
                    </div>

                    <div className="text-right text-xs text-slate-400">
                      Applied {new Date(app.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5 truncate">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      <span className="truncate">{app.email}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      <span>{app.phone}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      <span>{app.experienceYears ?? 0} yrs experience</span>
                    </div>
                  </div>

                  {app.createdEmployee && (
                    <div className="mt-3 p-2 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between text-xs text-emerald-800">
                      <span className="font-medium flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        Onboarded as Employee: {app.createdEmployee.employeeId} ({app.createdEmployee.name})
                      </span>
                      {app.createdEmployee.qrCode && (
                        <span className="bg-emerald-700 text-white px-2 py-0.5 rounded text-[10px] font-semibold">
                          QR Generated
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Right Column: Application Details & Actions */}
        <div className="lg:col-span-1">
          {selectedApp ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm sticky top-6 space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">Application Details</h2>
                <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${STATUS_CONFIG[selectedApp.status]?.bg} ${STATUS_CONFIG[selectedApp.status]?.color}`}>
                  {STATUS_CONFIG[selectedApp.status]?.label}
                </span>
              </div>

              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs text-slate-400 font-medium">Candidate</div>
                  <div className="font-semibold text-slate-900 text-base">{selectedApp.candidateName}</div>
                  <div className="text-slate-600">{selectedApp.email} • {selectedApp.phone}</div>
                </div>

                <div>
                  <div className="text-xs text-slate-400 font-medium">Role & Department</div>
                  <div className="font-medium text-slate-800">{selectedApp.appliedPosition}</div>
                  <div className="text-xs text-slate-500">
                    {selectedApp.department?.name || "General"} • {selectedApp.storeLocation?.name || "All Locations"}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs">
                  <div>
                    <span className="text-slate-400 block">Experience</span>
                    <span className="font-semibold text-slate-700">{selectedApp.experienceYears ?? 0} Years</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Expected Salary</span>
                    <span className="font-semibold text-slate-700">₹{selectedApp.expectedSalary ? selectedApp.expectedSalary.toLocaleString("en-IN") : "N/A"}</span>
                  </div>
                </div>

                {/* Resume Download / View */}
                <div>
                  <div className="text-xs text-slate-400 font-medium mb-1">Resume / CV</div>
                  {selectedApp.resumeUrl ? (
                    <a
                      href={selectedApp.resumeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 p-2.5 bg-blue-50 text-blue-700 rounded-xl text-xs font-semibold hover:bg-blue-100 transition-colors border border-blue-200"
                    >
                      <FileText className="w-4 h-4 text-blue-600" />
                      View Attached Resume
                      <ExternalLink className="w-3.5 h-3.5 ml-auto" />
                    </a>
                  ) : (
                    <p className="text-xs text-slate-400 italic">No resume attached</p>
                  )}
                </div>

                {/* Interview Information */}
                {selectedApp.interviewDate && (
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs space-y-1">
                    <span className="font-semibold text-indigo-900 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                      Interview Scheduled
                    </span>
                    <div className="text-indigo-800">{new Date(selectedApp.interviewDate).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</div>
                    {selectedApp.interviewNotes && (
                      <p className="text-indigo-700 mt-1 italic border-t border-indigo-200/60 pt-1">
                        &quot;{selectedApp.interviewNotes}&quot;
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="pt-4 border-t border-slate-100 space-y-2">
                <button
                  onClick={() => {
                    setNewStatus(selectedApp.status);
                    setInterviewDate(selectedApp.interviewDate ? new Date(selectedApp.interviewDate).toISOString().slice(0, 16) : "");
                    setInterviewNotes(selectedApp.interviewNotes || "");
                    setStatusModalOpen(true);
                  }}
                  className="w-full py-2.5 px-4 bg-brand-700 hover:bg-brand-800 text-white font-medium rounded-xl text-xs transition-colors shadow-sm flex items-center justify-center gap-2"
                >
                  <Clock className="w-4 h-4" />
                  Update Stage & Interview Notes
                </button>

                {canManage && !selectedApp.createdEmployeeId && selectedApp.status !== "REJECTED" && (
                  <button
                    onClick={() => {
                      setConvertForm({
                        locationId: selectedApp.storeLocationId ?? "",
                        departmentId: "",
                        designationId: "",
                        employmentTypeId: "",
                        fatherName: "",
                        dateOfJoining: new Date().toISOString().split("T")[0],
                        uanNumber: "",
                        esicNumber: "",
                        bankAccountNumber: "",
                        ifscCode: "",
                        bankName: "",
                        accountHolderName: selectedApp.candidateName,
                      });
                      setConvertModalOpen(true);
                    }}
                    className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 text-white font-medium rounded-xl text-xs transition-colors shadow-sm flex items-center justify-center gap-2"
                  >
                    <UserPlus className="w-4 h-4" />
                    Convert to Employee & Generate QR
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-slate-50 border border-dashed border-slate-300 rounded-2xl p-8 text-center text-slate-500">
              <Eye className="w-8 h-8 mx-auto text-slate-400 mb-2" />
              <p className="text-sm font-medium text-slate-700">Select an application</p>
              <p className="text-xs text-slate-500 mt-1">Click any candidate card on the left to view full details and take actions.</p>
            </div>
          )}
        </div>
      </div>

      {/* Modal 1: Update Application Stage */}
      {statusModalOpen && selectedApp && (
        <div className="fixed inset-0 bg-overlay/55 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Update Application Stage</h3>
            <p className="text-xs text-slate-500">Update candidate progress for {selectedApp.candidateName}</p>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Stage Status</label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value)}
                  className="w-full text-sm border border-slate-300 rounded-xl px-3 py-2 bg-white"
                >
                  {Object.entries(STATUS_CONFIG).map(([val, conf]) => (
                    <option key={val} value={val}>{conf.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Interview Date & Time (Optional)</label>
                <input
                  type="datetime-local"
                  value={interviewDate}
                  onChange={(e) => setInterviewDate(e.target.value)}
                  className="w-full text-sm border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Interview Feedback / Notes</label>
                <textarea
                  rows={3}
                  value={interviewNotes}
                  onChange={(e) => setInterviewNotes(e.target.value)}
                  placeholder="Record interviewer impressions, test scores, or next steps..."
                  className="w-full text-sm border border-slate-300 rounded-xl p-3"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t">
              <button
                type="button"
                onClick={() => setStatusModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleStatusUpdate}
                disabled={actionLoading}
                className="px-5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl flex items-center gap-2"
              >
                {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Convert Candidate to Employee */}
      {convertModalOpen && selectedApp && (
        <div className="fixed inset-0 bg-overlay/55 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <UserCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">Onboard Candidate as Employee</h3>
                <p className="text-xs text-slate-500">
                  Converts {selectedApp.candidateName} into an active employee record and generates a unique QR code.
                </p>
              </div>
            </div>

            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Store <span className="text-rose-600">*</span></label>
                  <select
                    value={convertForm.locationId}
                    onChange={(e) => setConvertForm({ ...convertForm, locationId: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-xl px-3 py-2 bg-white"
                  >
                    <option value="">Choose…</option>
                    {options.locations.map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Department <span className="text-rose-600">*</span></label>
                  <select
                    value={convertForm.departmentId}
                    onChange={(e) => setConvertForm({ ...convertForm, departmentId: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-xl px-3 py-2 bg-white"
                  >
                    <option value="">Choose…</option>
                    {options.departments.map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Designation <span className="text-rose-600">*</span></label>
                  <select
                    value={convertForm.designationId}
                    onChange={(e) => setConvertForm({ ...convertForm, designationId: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-xl px-3 py-2 bg-white"
                  >
                    <option value="">Choose…</option>
                    {options.designations.map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Employment type</label>
                  <select
                    value={convertForm.employmentTypeId}
                    onChange={(e) => setConvertForm({ ...convertForm, employmentTypeId: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-xl px-3 py-2 bg-white"
                  >
                    <option value="">Choose…</option>
                    {options.employmentTypes.map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Date of joining <span className="text-rose-600">*</span></label>
                  <input
                    type="date"
                    value={convertForm.dateOfJoining}
                    onChange={(e) => setConvertForm({ ...convertForm, dateOfJoining: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-xl px-3 py-2"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Father / guardian name</label>
                  <input
                    type="text"
                    value={convertForm.fatherName}
                    onChange={(e) => setConvertForm({ ...convertForm, fatherName: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-xl px-3 py-2"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Confirming approves the hire: the employee ID, QR code and ID card are created and the on-boarding lifecycle is completed in one step.
              </p>

              {/* Statutory details */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="text-xs font-bold text-slate-800">Statutory PF & ESI Details (Optional)</div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-600 block mb-1">UAN Number</label>
                    <input
                      type="text"
                      placeholder="12 digit UAN"
                      value={convertForm.uanNumber}
                      onChange={(e) => setConvertForm({ ...convertForm, uanNumber: e.target.value })}
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-600 block mb-1">ESIC Number</label>
                    <input
                      type="text"
                      placeholder="17 digit ESIC"
                      value={convertForm.esicNumber}
                      onChange={(e) => setConvertForm({ ...convertForm, esicNumber: e.target.value })}
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                </div>
              </div>

              {/* Bank details */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="text-xs font-bold text-slate-800">Bank Details for Payroll (Optional)</div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-600 block mb-1">Bank Name</label>
                    <input
                      type="text"
                      placeholder="e.g. State Bank of India"
                      value={convertForm.bankName}
                      onChange={(e) => setConvertForm({ ...convertForm, bankName: e.target.value })}
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-600 block mb-1">IFSC Code</label>
                    <input
                      type="text"
                      placeholder="e.g. SBIN0001234"
                      value={convertForm.ifscCode}
                      onChange={(e) => setConvertForm({ ...convertForm, ifscCode: e.target.value })}
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-slate-600 block mb-1">Account Number (Encrypted)</label>
                  <input
                    type="password"
                    placeholder="Enter full bank account number"
                    value={convertForm.bankAccountNumber}
                    onChange={(e) => setConvertForm({ ...convertForm, bankAccountNumber: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t">
              <button
                type="button"
                onClick={() => setConvertModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConvertToEmployee}
                disabled={actionLoading || !convertForm.locationId || !convertForm.departmentId || !convertForm.designationId || !convertForm.dateOfJoining}
                className="px-5 py-2 text-xs font-semibold bg-emerald-700 disabled:opacity-50 hover:bg-emerald-800 text-white rounded-xl flex items-center gap-2"
              >
                {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirm & Create Employee
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
