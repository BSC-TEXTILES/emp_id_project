"use client";

import { useState, useEffect } from "react";
import {
  AlertCircle,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Mail,
  Phone,
  Search,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";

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

type Tone = "blue" | "green" | "amber" | "red" | "slate";

const STATUS_CONFIG: Record<string, { label: string; tone: Tone }> = {
  NEW: { label: "New", tone: "blue" },
  UNDER_REVIEW: { label: "Under review", tone: "amber" },
  SHORTLISTED: { label: "Shortlisted", tone: "blue" },
  INTERVIEW_SCHEDULED: { label: "Interview scheduled", tone: "blue" },
  SELECTED: { label: "Selected", tone: "green" },
  REJECTED: { label: "Rejected", tone: "red" },
  ON_HOLD: { label: "On hold", tone: "slate" },
  JOINED: { label: "Joined", tone: "green" },
};

const TONE_DOT: Record<Tone, string> = {
  blue: "bg-brand-500",
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
  slate: "bg-slate-400",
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
        setMessage({ type: "success", text: `Application moved to ${STATUS_CONFIG[newStatus]?.label ?? newStatus}.` });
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

  const counts = Object.fromEntries(
    Object.keys(STATUS_CONFIG).map((key) => [key, applications.filter((a) => a.status === key).length]),
  ) as Record<string, number>;
  const set = (patch: Partial<typeof convertForm>) => setConvertForm({ ...convertForm, ...patch });
  const canHire = Boolean(convertForm.locationId && convertForm.departmentId && convertForm.designationId && convertForm.dateOfJoining);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operations"
        title="Recruitment"
        subtitle="Track candidates through each stage, record interviews and onboard hires with an employee ID and QR code."
        actions={
          <a href="/apply" target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: "outline", size: "sm", className: "h-9" })}>
            <ExternalLink className="h-4 w-4" /> Public application form
          </a>
        }
      />

      {message ? (
        <div
          role={message.type === "error" ? "alert" : "status"}
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${message.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-900"}`}
        >
          <div className="flex min-w-0 items-start gap-2.5">
            {message.type === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />}
            <span>
              {message.text}
              {message.type === "success" && hired ? (
                <a href={`/dashboard/employees/${hired.id}`} className="ml-2 font-semibold underline underline-offset-2">
                  Open employee
                </a>
              ) : null}
            </span>
          </div>
          <button type="button" onClick={() => setMessage(null)} aria-label="Dismiss message" className="rounded p-0.5 opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by stage">
        <button
          type="button"
          onClick={() => setStatusFilter("ALL")}
          aria-pressed={statusFilter === "ALL"}
          className={stageChip(statusFilter === "ALL")}
        >
          All <span className="tabular-nums text-slate-500">{applications.length}</span>
        </button>
        {Object.entries(STATUS_CONFIG).map(([key, config]) => (
          <button
            key={key}
            type="button"
            onClick={() => setStatusFilter(statusFilter === key ? "ALL" : key)}
            aria-pressed={statusFilter === key}
            className={stageChip(statusFilter === key)}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[config.tone]}`} aria-hidden />
            {config.label} <span className="tabular-nums text-slate-500">{counts[key]}</span>
          </button>
        ))}
      </div>

      <div className="card flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="search"
            placeholder="Search by name, role, email or phone"
            aria-label="Search applications"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Application stage" className="sm:w-56">
          <option value="ALL">All stages</option>
          {Object.entries(STATUS_CONFIG).map(([val, conf]) => (
            <option key={val} value={val}>{conf.label}</option>
          ))}
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {loading ? (
            <div className="space-y-3" aria-busy="true" aria-label="Loading applications">
              {[0, 1, 2].map((i) => (
                <div key={i} className="card space-y-3 p-5">
                  <div className="skeleton h-4 w-48" />
                  <div className="skeleton h-3 w-32" />
                  <div className="skeleton h-3 w-full" />
                </div>
              ))}
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<Briefcase className="h-5 w-5" />}
                title={applications.length ? "No applications match" : "No applications yet"}
                description={applications.length ? "Clear the search or stage filter to see more candidates." : "Share the public application form to start receiving candidates."}
              />
            </div>
          ) : (
            filteredApps.map((app) => {
              const statusCfg = STATUS_CONFIG[app.status] ?? { label: app.status, tone: "slate" as const };
              const isSelected = selectedApp?.id === app.id;
              return (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => setSelectedApp(app)}
                  aria-pressed={isSelected}
                  className={`card card-interactive block w-full p-4 text-left sm:p-5 ${isSelected ? "border-brand-400 ring-2 ring-brand-500/20" : ""}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-[15px] font-semibold text-slate-900">{app.candidateName}</h3>
                        <Badge tone={statusCfg.tone}>{statusCfg.label}</Badge>
                      </div>
                      <p className="mt-0.5 text-sm text-slate-600">{app.appliedPosition || "Position not specified"}</p>
                    </div>
                    <p className="text-xs text-slate-500">
                      Applied {new Date(app.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                    </p>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600 sm:grid-cols-3">
                    <span className="flex min-w-0 items-center gap-1.5"><Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" /><span className="truncate">{app.email || "No email"}</span></span>
                    <span className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />{app.phone || "No phone"}</span>
                    <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />{app.experienceYears ?? 0} yrs experience</span>
                  </div>

                  {app.createdEmployee ? (
                    <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      Onboarded as {app.createdEmployee.employeeId} · {app.createdEmployee.name}
                      {app.createdEmployee.qrCode ? <span className="ml-auto text-emerald-700">QR issued</span> : null}
                    </p>
                  ) : null}
                </button>
              );
            })
          )}
        </div>

        <aside className="lg:col-span-1" aria-label="Application details">
          {selectedApp ? (
            <div className="card space-y-5 p-5 lg:sticky lg:top-20">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="eyebrow">Candidate</p>
                  <h2 className="mt-1 truncate text-lg font-semibold text-slate-900">{selectedApp.candidateName}</h2>
                  <p className="text-sm text-slate-600">{selectedApp.appliedPosition || "Position not specified"}</p>
                </div>
                <Badge tone={STATUS_CONFIG[selectedApp.status]?.tone ?? "slate"}>{STATUS_CONFIG[selectedApp.status]?.label ?? selectedApp.status}</Badge>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">Contact</dt>
                  <dd className="break-words text-slate-800">{selectedApp.email || "No email"}<br />{selectedApp.phone || "No phone"}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">Preferred location</dt>
                  <dd className="text-slate-800">{selectedApp.storeLocation?.name || "Any location"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Experience</dt>
                  <dd className="font-medium tabular-nums text-slate-900">{selectedApp.experienceYears ?? 0} years</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Expected salary</dt>
                  <dd className="font-medium tabular-nums text-slate-900">{selectedApp.expectedSalary ? `₹${selectedApp.expectedSalary.toLocaleString("en-IN")}` : "Not stated"}</dd>
                </div>
                {selectedApp.resumeUrl ? (
                  <div className="col-span-2">
                    <dt className="text-xs text-slate-500">Resume</dt>
                    <dd>
                      <a href={selectedApp.resumeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-brand-700 hover:underline">
                        <FileText className="h-4 w-4" /> Open resume <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </dd>
                  </div>
                ) : null}
              </dl>

              {selectedApp.interviewDate ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                  <p className="flex items-center gap-1.5 font-medium text-slate-900">
                    <Calendar className="h-4 w-4 text-slate-500" /> Interview
                  </p>
                  <p className="mt-0.5 text-slate-700">{new Date(selectedApp.interviewDate).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>
                  {selectedApp.interviewNotes ? <p className="mt-2 border-t border-slate-200 pt-2 text-slate-600">{selectedApp.interviewNotes}</p> : null}
                </div>
              ) : null}

              {canManage ? (
                <div className="space-y-2 border-t border-slate-100 pt-4">
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      setNewStatus(selectedApp.status);
                      setInterviewDate(selectedApp.interviewDate ? new Date(selectedApp.interviewDate).toISOString().slice(0, 16) : "");
                      setInterviewNotes(selectedApp.interviewNotes || "");
                      setStatusModalOpen(true);
                    }}
                  >
                    <Clock className="h-4 w-4" /> Update stage & interview
                  </Button>
                  {!selectedApp.createdEmployeeId && selectedApp.status !== "REJECTED" ? (
                    <Button
                      variant="success"
                      className="w-full"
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
                    >
                      <UserPlus className="h-4 w-4" /> Hire as employee
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="card">
              <EmptyState icon={<Eye className="h-5 w-5" />} title="Select an application" description="Choose a candidate to see their details and next steps." />
            </div>
          )}
        </aside>
      </div>

      <Dialog open={statusModalOpen && Boolean(selectedApp)} onOpenChange={(open) => !actionLoading && setStatusModalOpen(open)}>
        <DialogContent title="Update application stage" description={selectedApp ? `Record progress for ${selectedApp.candidateName}.` : undefined} className="max-w-md">
          <div className="space-y-4">
            <Field label="Stage" htmlFor="ja-stage" required>
              <Select id="ja-stage" value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                {Object.entries(STATUS_CONFIG).map(([val, conf]) => (
                  <option key={val} value={val}>{conf.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Interview date & time" htmlFor="ja-interview" hint="Optional">
              <Input id="ja-interview" type="datetime-local" value={interviewDate} onChange={(e) => setInterviewDate(e.target.value)} />
            </Field>
            <Field label="Interview notes" htmlFor="ja-notes" hint="Impressions, test scores or next steps">
              <Textarea id="ja-notes" rows={3} value={interviewNotes} onChange={(e) => setInterviewNotes(e.target.value)} />
            </Field>
          </div>
          <div className="mt-6 flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={() => setStatusModalOpen(false)} disabled={actionLoading}>Cancel</Button>
            <Button onClick={handleStatusUpdate} loading={actionLoading}>Save changes</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={convertModalOpen && Boolean(selectedApp)} onOpenChange={(open) => !actionLoading && setConvertModalOpen(open)}>
        <DialogContent
          title="Hire candidate"
          description={selectedApp ? `Creates an active employee record for ${selectedApp.candidateName}, with an employee ID, QR code and ID card, and completes on-boarding.` : undefined}
          className="max-w-2xl"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (canHire) void handleConvertToEmployee();
            }}
            className="space-y-6"
          >
            <fieldset className="space-y-3">
              <legend className="section-title mb-3">Placement</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Store" htmlFor="hire-location" required>
                  <Select id="hire-location" required value={convertForm.locationId} onChange={(e) => set({ locationId: e.target.value })}>
                    <option value="">Choose…</option>
                    {options.locations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </Select>
                </Field>
                <Field label="Department" htmlFor="hire-department" required>
                  <Select id="hire-department" required value={convertForm.departmentId} onChange={(e) => set({ departmentId: e.target.value })}>
                    <option value="">Choose…</option>
                    {options.departments.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </Select>
                </Field>
                <Field label="Designation" htmlFor="hire-designation" required>
                  <Select id="hire-designation" required value={convertForm.designationId} onChange={(e) => set({ designationId: e.target.value })}>
                    <option value="">Choose…</option>
                    {options.designations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </Select>
                </Field>
                <Field label="Employment type" htmlFor="hire-type">
                  <Select id="hire-type" value={convertForm.employmentTypeId} onChange={(e) => set({ employmentTypeId: e.target.value })}>
                    <option value="">Choose…</option>
                    {options.employmentTypes.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </Select>
                </Field>
                <Field label="Date of joining" htmlFor="hire-doj" required>
                  <Input id="hire-doj" type="date" required value={convertForm.dateOfJoining} onChange={(e) => set({ dateOfJoining: e.target.value })} />
                </Field>
                <Field label="Father / guardian name" htmlFor="hire-father">
                  <Input id="hire-father" value={convertForm.fatherName} onChange={(e) => set({ fatherName: e.target.value })} />
                </Field>
              </div>
            </fieldset>

            <fieldset className="space-y-3 border-t border-slate-100 pt-5">
              <legend className="section-title mb-3">PF & ESI <span className="font-normal text-slate-500">(optional)</span></legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="UAN number" htmlFor="hire-uan" hint="12 digits">
                  <Input id="hire-uan" inputMode="numeric" value={convertForm.uanNumber} onChange={(e) => set({ uanNumber: e.target.value })} />
                </Field>
                <Field label="ESIC number" htmlFor="hire-esic" hint="17 digits">
                  <Input id="hire-esic" inputMode="numeric" value={convertForm.esicNumber} onChange={(e) => set({ esicNumber: e.target.value })} />
                </Field>
              </div>
            </fieldset>

            <fieldset className="space-y-3 border-t border-slate-100 pt-5">
              <legend className="section-title mb-3">Bank details for payroll <span className="font-normal text-slate-500">(optional)</span></legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Bank name" htmlFor="hire-bank">
                  <Input id="hire-bank" placeholder="e.g. State Bank of India" value={convertForm.bankName} onChange={(e) => set({ bankName: e.target.value })} />
                </Field>
                <Field label="IFSC code" htmlFor="hire-ifsc">
                  <Input id="hire-ifsc" placeholder="e.g. SBIN0001234" value={convertForm.ifscCode} onChange={(e) => set({ ifscCode: e.target.value.toUpperCase() })} />
                </Field>
                <Field label="Account number" htmlFor="hire-account" hint="Stored encrypted">
                  <Input id="hire-account" type="password" autoComplete="off" value={convertForm.bankAccountNumber} onChange={(e) => set({ bankAccountNumber: e.target.value })} />
                </Field>
              </div>
            </fieldset>

            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" onClick={() => setConvertModalOpen(false)} disabled={actionLoading}>Cancel</Button>
              <Button type="submit" variant="success" loading={actionLoading} disabled={!canHire}>
                <UserCheck className="h-4 w-4" /> Confirm hire
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function stageChip(active: boolean) {
  return `inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors duration-fast ${
    active ? "border-brand-300 bg-brand-50 text-brand-800" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
  }`;
}
