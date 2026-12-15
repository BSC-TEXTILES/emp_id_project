"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  History,
  Landmark,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  Upload,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { AnimatedNumber, ProgressRing } from "@/components/ui/animated-metrics";
import { cn } from "@/lib/utils";
import { SalaryFoldersPanel } from "./salary-folders-panel";

type Summary = {
  totalEmployees: number;
  completeDocumentation: number;
  incompleteDocumentation: number;
  pendingSalaryRecords: number;
  syncedRecords: number;
  failedSyncRecords: number;
};

type LocationItem = { id: number; code: string; name: string };

type EmployeeLite = {
  id: number;
  employeeCode: string;
  fullName: string;
  location: string;
  locationCode: string;
  department: string;
  designation: string;
  statusCode: string;
  documentCount: number;
};

type SalaryRecordRow = {
  id: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  location: string;
  locationCode: string;
  designation: string;
  department: string;
  salaryMonth: string;
  financialYear: string;
  basicPay: number;
  allowances: number;
  grossSalary: number;
  deductions: number;
  netSalary: number;
  paymentStatus: string;
  paymentDate: string | null;
  paymentReference: string | null;
  documentationStatus: string;
  syncStatus: string;
  syncSource: string;
  documentCount: number;
  remarks: string | null;
  updatedAt: string;
};

type SheetConfig = {
  id: number;
  name: string;
  spreadsheetId: string;
  spreadsheetUrl: string | null;
  sheetName: string;
  authMode: string;
  serviceAccountEmail: string | null;
  hasCredentials: boolean;
  syncDirection: string;
  syncSchedule: string;
  autoSyncEnabled: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: string;
  lastSyncMessage: string | null;
};

type SyncLogItem = {
  id: number;
  direction: string;
  triggerType: string;
  status: string;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  conflictCount: number;
  failedCount: number;
  startedAt: string;
  completedAt: string | null;
};

type EmployeeProfilePayload = {
  profile: {
    id: number;
    employeeCode: string;
    fullName: string;
    designation: string;
    department: string;
    location: string;
    locationCode: string;
    joiningDate: string | null;
    mobile: string;
    email: string | null;
    statusCode: string;
    photoPath: string | null;
  };
  bankDetails: {
    bankName: string;
    accountHolderName: string;
    accountNumberMasked: string;
    accountNumberUnmasked: string | null;
    ifscCode: string;
    branchName: string;
    verificationStatus: string;
  } | null;
  currentStructure: Record<string, unknown> | null;
  structures: Array<{
    id: number;
    effectiveFrom: string;
    basicPay: number;
    hra: number;
    da: number;
    specialAllowance: number;
    otherAllowances: number;
    pfDeduction: number;
    esiDeduction: number;
    ptDeduction: number;
    tdsDeduction: number;
    loanDeduction: number;
    otherDeductions: number;
    grossSalary: number;
    totalDeductions: number;
    netSalary: number;
    revisionReason: string | null;
    isCurrent: boolean;
  }>;
  records: SalaryRecordRow[];
  documents: Array<{
    id: number;
    financialYear: string;
    salaryMonth: string | null;
    docType: string;
    title: string;
    fileName: string;
    fileSize: number;
    notes: string | null;
    createdAt: string;
  }>;
  activeLoans: Array<{
    id: number;
    reference: string;
    principal: number;
    monthlyInstallment: number;
    status: string;
  }>;
};

const fmtInr = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(v || 0);

const fmtDateTime = (iso: string | null | undefined) => {
  if (!iso) return "Never";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
};

export function SalaryDocumentationClient({
  permissions,
  roleCode,
  selfEmployeeId,
}: {
  permissions: string[];
  roleCode: string;
  selfEmployeeId: number | null;
}) {
  const isSuper = roleCode === "SUPER_ADMIN";
  const canEdit =
    isSuper || permissions.includes("salary_docs.create") || permissions.includes("salary_docs.edit") || permissions.includes("employees.edit");
  const canSync = isSuper || permissions.includes("salary_docs.sync") || permissions.includes("settings.manage");
  const canExport = isSuper || permissions.includes("salary_docs.export") || permissions.includes("salary_docs.view");

  const [tab, setTab] = useState<"register" | "folders" | "profile" | "sheets">("register");
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<Summary>({
    totalEmployees: 0,
    completeDocumentation: 0,
    incompleteDocumentation: 0,
    pendingSalaryRecords: 0,
    syncedRecords: 0,
    failedSyncRecords: 0,
  });
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [employees, setEmployees] = useState<EmployeeLite[]>([]);
  const [records, setRecords] = useState<SalaryRecordRow[]>([]);
  const [lastSync, setLastSync] = useState<{ lastSyncAt: string | null; lastSyncStatus: string; lastSyncMessage: string | null } | null>(null);

  // Filters
  const [q, setQ] = useState("");
  const [locationId, setLocationId] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [fyFilter, setFyFilter] = useState("");
  const [docStatusFilter, setDocStatusFilter] = useState("ALL");
  const [payStatusFilter, setPayStatusFilter] = useState("ALL");

  // Record Modal
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<SalaryRecordRow | null>(null);
  const [recEmpId, setRecEmpId] = useState("");
  const [recMonth, setRecMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [recBasic, setRecBasic] = useState("0");
  const [recAllowances, setRecAllowances] = useState("0");
  const [recDeductions, setRecDeductions] = useState("0");
  const [recPayStatus, setRecPayStatus] = useState("PENDING");
  const [recDocStatus, setRecDocStatus] = useState("COMPLETE");
  const [recPayDate, setRecPayDate] = useState("");
  const [recPayRef, setRecPayRef] = useState("");
  const [recRemarks, setRecRemarks] = useState("");
  const [savingRecord, setSavingRecord] = useState(false);

  // Employee Profile State
  const [selectedEmpId, setSelectedEmpId] = useState<number | null>(selfEmployeeId);
  const [empProfile, setEmpProfile] = useState<EmployeeProfilePayload | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  // Structure Revision Form
  const [revModalOpen, setRevModalOpen] = useState(false);
  const [revEffective, setRevEffective] = useState(() => new Date().toISOString().slice(0, 10));
  const [revBasic, setRevBasic] = useState("0");
  const [revHra, setRevHra] = useState("0");
  const [revDa, setRevDa] = useState("0");
  const [revSpecial, setRevSpecial] = useState("0");
  const [revOtherAllow, setRevOtherAllow] = useState("0");
  const [revPf, setRevPf] = useState("0");
  const [revEsi, setRevEsi] = useState("0");
  const [revPt, setRevPt] = useState("0");
  const [revTds] = useState("0");
  const [revLoan, setRevLoan] = useState("0");
  const [revOtherDed] = useState("0");
  const [revReason, setRevReason] = useState("");
  const [savingRev, setSavingRev] = useState(false);

  // Document Upload State
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docTitle, setDocTitle] = useState("");
  const [docType, setDocType] = useState("SALARY_SLIP");
  const [docFy, setDocFy] = useState("2026-27");
  const [docMonth] = useState("");
  const [docNotes, setDocNotes] = useState("");
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Google Sheets State
  const [configs, setConfigs] = useState<SheetConfig[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogItem[]>([]);
  const [cfgId, setCfgId] = useState<number | null>(null);
  const [cfgName, setCfgName] = useState("BSC Textiles Master Salary Sheet");
  const [cfgUrl, setCfgUrl] = useState("");
  const [cfgSheetName, setCfgSheetName] = useState("Sheet1");
  const [cfgAuthMode, setCfgAuthMode] = useState<"SERVICE_ACCOUNT" | "API_KEY">("SERVICE_ACCOUNT");
  const [cfgServiceJson, setCfgServiceJson] = useState("");
  const [cfgApiKey, setCfgApiKey] = useState("");
  const [cfgDirection, setCfgDirection] = useState("SHEET_TO_HRMS");
  const [cfgSchedule, setCfgSchedule] = useState("MANUAL");
  const [cfgAutoSync, setCfgAutoSync] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const loadMain = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (locationId) sp.set("locationId", locationId);
      if (monthFilter) sp.set("month", monthFilter);
      if (fyFilter) sp.set("financialYear", fyFilter);
      if (docStatusFilter !== "ALL") sp.set("docStatus", docStatusFilter);
      if (payStatusFilter !== "ALL") sp.set("paymentStatus", payStatusFilter);

      const res = await fetch(`/api/salary-docs?${sp.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load salary documentation");
      setSummary(data.summary);
      setLocations(data.locations ?? []);
      setEmployees(data.employees ?? []);
      setRecords(data.records ?? []);
      setLastSync(data.lastSync ?? null);
      if (!selectedEmpId && data.employees?.length > 0) {
        setSelectedEmpId(data.employees[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [q, locationId, monthFilter, fyFilter, docStatusFilter, payStatusFilter, selectedEmpId]);

  const loadSheets = useCallback(async () => {
    try {
      const res = await fetch("/api/salary-docs/sheets");
      if (!res.ok) return;
      const data = await res.json();
      const list: SheetConfig[] = data.configs ?? [];
      setConfigs(list);
      setSyncLogs(data.logs ?? []);
      if (list[0]) {
        const c = list[0];
        setCfgId(c.id);
        setCfgName(c.name);
        setCfgUrl(c.spreadsheetUrl || c.spreadsheetId);
        setCfgSheetName(c.sheetName);
        setCfgAuthMode(c.authMode === "API_KEY" ? "API_KEY" : "SERVICE_ACCOUNT");
        setCfgDirection(c.syncDirection);
        setCfgSchedule(c.syncSchedule);
        setCfgAutoSync(Boolean(c.autoSyncEnabled));
      }
    } catch {
      // ignore
    }
  }, []);

  const loadEmployeeProfile = useCallback(async (empId: number) => {
    setLoadingProfile(true);
    try {
      const res = await fetch(`/api/salary-docs/employee?employeeId=${empId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load employee salary profile");
      setEmpProfile(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load profile");
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    void loadMain();
  }, [loadMain]);

  useEffect(() => {
    if (canSync) void loadSheets();
  }, [canSync, loadSheets]);

  useEffect(() => {
    if (tab === "profile" && selectedEmpId) {
      void loadEmployeeProfile(selectedEmpId);
    }
  }, [tab, selectedEmpId, loadEmployeeProfile]);

  const computedGross = useMemo(() => (Number(recBasic) || 0) + (Number(recAllowances) || 0), [recBasic, recAllowances]);
  const computedNet = useMemo(() => computedGross - (Number(recDeductions) || 0), [computedGross, recDeductions]);

  function openCreateModal() {
    setEditingRecord(null);
    setRecEmpId(employees[0] ? String(employees[0].id) : "");
    setRecMonth(new Date().toISOString().slice(0, 7));
    setRecBasic("0");
    setRecAllowances("0");
    setRecDeductions("0");
    setRecPayStatus("PENDING");
    setRecDocStatus("COMPLETE");
    setRecPayDate("");
    setRecPayRef("");
    setRecRemarks("");
    setRecordModalOpen(true);
  }

  function openEditModal(row: SalaryRecordRow) {
    setEditingRecord(row);
    setRecEmpId(String(row.employeeId));
    setRecMonth(row.salaryMonth);
    setRecBasic(String(row.basicPay));
    setRecAllowances(String(row.allowances));
    setRecDeductions(String(row.deductions));
    setRecPayStatus(row.paymentStatus);
    setRecDocStatus(row.documentationStatus);
    setRecPayDate(row.paymentDate ?? "");
    setRecPayRef(row.paymentReference ?? "");
    setRecRemarks(row.remarks ?? "");
    setRecordModalOpen(true);
  }

  async function saveSalaryRecord(e: React.FormEvent) {
    e.preventDefault();
    setSavingRecord(true);
    try {
      const res = await fetch("/api/salary-docs", {
        method: editingRecord ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editingRecord
            ? {
                id: editingRecord.id,
                basicPay: Number(recBasic),
                allowances: Number(recAllowances),
                deductions: Number(recDeductions),
                paymentStatus: recPayStatus,
                documentationStatus: recDocStatus,
                paymentDate: recPayDate || null,
                paymentReference: recPayRef || null,
                remarks: recRemarks || null,
              }
            : {
                employeeId: Number(recEmpId),
                salaryMonth: recMonth,
                basicPay: Number(recBasic),
                allowances: Number(recAllowances),
                deductions: Number(recDeductions),
                paymentStatus: recPayStatus,
                documentationStatus: recDocStatus,
                paymentDate: recPayDate || null,
                paymentReference: recPayRef || null,
                remarks: recRemarks || null,
              },
        ),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save salary record");
      toast.success(editingRecord ? "Salary record updated" : "Salary record saved");
      setRecordModalOpen(false);
      await loadMain();
      if (tab === "profile" && selectedEmpId) await loadEmployeeProfile(selectedEmpId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSavingRecord(false);
    }
  }

  async function saveStructureRevision(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmpId) return;
    setSavingRev(true);
    try {
      const res = await fetch("/api/salary-docs/employee", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: selectedEmpId,
          effectiveFrom: revEffective,
          basicPay: Number(revBasic),
          hra: Number(revHra),
          da: Number(revDa),
          specialAllowance: Number(revSpecial),
          otherAllowances: Number(revOtherAllow),
          pfDeduction: Number(revPf),
          esiDeduction: Number(revEsi),
          ptDeduction: Number(revPt),
          tdsDeduction: Number(revTds),
          loanDeduction: Number(revLoan),
          otherDeductions: Number(revOtherDed),
          revisionReason: revReason || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save salary structure");
      toast.success("Salary structure revision saved");
      setRevModalOpen(false);
      await loadEmployeeProfile(selectedEmpId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save structure");
    } finally {
      setSavingRev(false);
    }
  }

  async function uploadSalaryDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmpId || !docFile) return;
    setUploadingDoc(true);
    try {
      const form = new FormData();
      form.append("file", docFile);
      form.set("employeeId", String(selectedEmpId));
      form.set("title", docTitle.trim() || docFile.name);
      form.set("docType", docType);
      form.set("financialYear", docFy);
      if (docMonth) form.set("salaryMonth", docMonth);
      if (docNotes) form.set("notes", docNotes);

      const res = await fetch("/api/salary-docs/documents", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Document upload failed");
      toast.success("Salary document uploaded");
      setDocFile(null);
      setDocTitle("");
      setDocNotes("");
      await loadEmployeeProfile(selectedEmpId);
      await loadMain();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingDoc(false);
    }
  }

  async function deleteSalaryDoc(docId: number) {
    try {
      const res = await fetch(`/api/salary-docs/documents?id=${docId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete document");
      toast.success("Document deleted");
      if (selectedEmpId) await loadEmployeeProfile(selectedEmpId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  }

  async function saveSheetConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingCfg(true);
    try {
      const res = await fetch("/api/salary-docs/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_config",
          id: cfgId,
          name: cfgName,
          spreadsheetUrl: cfgUrl,
          sheetName: cfgSheetName,
          authMode: cfgAuthMode,
          serviceAccountJson: cfgServiceJson || undefined,
          apiKey: cfgApiKey || undefined,
          syncDirection: cfgDirection,
          syncSchedule: cfgSchedule,
          autoSyncEnabled: cfgAutoSync,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save Google Sheet configuration");
      toast.success("Google Sheet connection saved securely");
      setCfgServiceJson("");
      setCfgApiKey("");
      await loadSheets();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save config");
    } finally {
      setSavingCfg(false);
    }
  }

  async function triggerSync(forceOverwrite = false) {
    if (!cfgId) {
      toast.error("Please save a Google Sheet configuration first");
      return;
    }
    setSyncing(true);
    try {
      const res = await fetch("/api/salary-docs/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync",
          configId: cfgId,
          direction: cfgDirection,
          forceOverwrite,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Google Sheets sync failed");
      toast.success(`Sync ${data.status}: ${data.message}`);
      await Promise.all([loadMain(), loadSheets()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed");
      await loadSheets();
    } finally {
      setSyncing(false);
    }
  }

  const exportQuery = useMemo(() => {
    const sp = new URLSearchParams();
    if (monthFilter) sp.set("month", monthFilter);
    if (fyFilter) sp.set("financialYear", fyFilter);
    if (locationId) sp.set("locationId", locationId);
    return sp.toString();
  }, [monthFilter, fyFilter, locationId]);

  return (
    <div className="space-y-5">
      {/* 6 Summary KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        {[
          { label: "Total Employees", value: summary.totalEmployees, icon: Users, tone: "text-slate-900 bg-slate-50 border-slate-200" },
          { label: "Complete Documentation", value: summary.completeDocumentation, icon: CheckCircle2, tone: "text-emerald-800 bg-emerald-50 border-emerald-200" },
          { label: "Incomplete Docs", value: summary.incompleteDocumentation, icon: AlertTriangle, tone: "text-amber-800 bg-amber-50 border-amber-200" },
          { label: "Pending Salary", value: summary.pendingSalaryRecords, icon: Clock, tone: "text-blue-800 bg-blue-50 border-blue-200" },
          { label: "Synced Records", value: summary.syncedRecords, icon: RefreshCw, tone: "text-indigo-800 bg-indigo-50 border-indigo-200" },
          { label: "Failed / Conflict", value: summary.failedSyncRecords, icon: XCircle, tone: "text-rose-800 bg-rose-50 border-rose-200" },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className={cn("animate-card-in rounded-xl border p-4 shadow-xs transition hover:-translate-y-0.5 hover:shadow-sm", kpi.tone)}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">{kpi.label}</span>
                <Icon className="h-4 w-4 opacity-70" />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="text-2xl font-bold">
                  {loading ? "—" : <AnimatedNumber value={kpi.value} />}
                </div>
                {!loading && kpi.label === "Complete Documentation" && summary.totalEmployees > 0 ? (
                  <ProgressRing
                    percent={(summary.completeDocumentation / summary.totalEmployees) * 100}
                    size={40}
                    strokeWidth={4}
                    color="var(--chart-good)"
                  />
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {/* Navigation Tabs + Quick Sync Status */}
      <div className="card flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("register")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors",
              tab === "register" ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
            )}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Salary Documentation Register
          </button>
          <button
            type="button"
            onClick={() => setTab("folders")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors",
              tab === "folders" ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
            )}
          >
            <FolderOpen className="h-3.5 w-3.5" /> Folders &amp; Documents
          </button>
          <button
            type="button"
            onClick={() => setTab("profile")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors",
              tab === "profile" ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
            )}
          >
            <UserCheck className="h-3.5 w-3.5" /> Employee Documentation Profile
          </button>
          {canSync && (
            <button
              type="button"
              onClick={() => setTab("sheets")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors",
                tab === "sheets" ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
              )}
            >
              <Settings2 className="h-3.5 w-3.5" /> Google Sheets Sync
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {lastSync && (
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
              Last Sync: <b>{fmtDateTime(lastSync.lastSyncAt)}</b> ({lastSync.lastSyncStatus})
            </span>
          )}
          {canSync && cfgId && (
            <Button size="sm" onClick={() => void triggerSync(false)} disabled={syncing}>
              {syncing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
              Sync Now
            </Button>
          )}
        </div>
      </div>

      {/* TAB 1: SALARY DOCUMENTATION TABLE */}
      {tab === "register" && (
        <div className="card space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search Emp No or Name..."
                  className="h-9 w-56 pl-8 text-xs"
                />
              </div>
              <Select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="h-9 w-36 text-xs">
                <option value="">All Locations</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} — {l.name}
                  </option>
                ))}
              </Select>
              <Input
                type="month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="h-9 w-40 text-xs"
                title="Filter by Salary Month"
              />
              <Input
                value={fyFilter}
                onChange={(e) => setFyFilter(e.target.value)}
                placeholder="FY (e.g. 2026-27)"
                className="h-9 w-36 text-xs"
              />
              <Select value={docStatusFilter} onChange={(e) => setDocStatusFilter(e.target.value)} className="h-9 w-36 text-xs">
                <option value="ALL">All Doc Status</option>
                <option value="COMPLETE">Complete</option>
                <option value="INCOMPLETE">Incomplete</option>
              </Select>
              <Select value={payStatusFilter} onChange={(e) => setPayStatusFilter(e.target.value)} className="h-9 w-36 text-xs">
                <option value="ALL">All Pay Status</option>
                <option value="PENDING">Pending</option>
                <option value="PROCESSED">Processed</option>
                <option value="PAID">Paid</option>
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canExport && (
                <>
                  <a
                    href={`/api/salary-docs/export?format=xlsx&${exportQuery}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <Download className="h-3.5 w-3.5" /> Excel Report
                  </a>
                  <a
                    href={`/api/salary-docs/export?format=pdf&${exportQuery}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    <FileText className="h-3.5 w-3.5" /> PDF Report
                  </a>
                </>
              )}
              {canEdit && (
                <Button size="sm" onClick={openCreateModal}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Salary Record
                </Button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Employee Number</th>
                  <th className="px-3 py-2.5">Employee Name</th>
                  <th className="px-3 py-2.5">Location</th>
                  <th className="px-3 py-2.5">Designation</th>
                  <th className="px-3 py-2.5">Month</th>
                  <th className="px-3 py-2.5">Financial Year</th>
                  <th className="px-3 py-2.5 text-right">Gross Salary</th>
                  <th className="px-3 py-2.5 text-right">Deductions</th>
                  <th className="px-3 py-2.5 text-right">Net Salary</th>
                  <th className="px-3 py-2.5">Payment Status</th>
                  <th className="px-3 py-2.5">Documentation Status</th>
                  <th className="px-3 py-2.5">Last Updated</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td colSpan={13} className="px-3 py-3">
                        <div className="h-4 w-full rounded bg-slate-100" />
                      </td>
                    </tr>
                  ))
                ) : records.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="px-4 py-10 text-center text-slate-500">
                      No monthly salary records found. Add a record or synchronize from Google Sheets.
                    </td>
                  </tr>
                ) : (
                  records.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 font-mono font-semibold text-brand-700">{row.employeeCode}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-900">{row.employeeName}</td>
                      <td className="px-3 py-2.5">{row.locationCode || row.location || "—"}</td>
                      <td className="px-3 py-2.5 text-slate-600">{row.designation || "—"}</td>
                      <td className="px-3 py-2.5 font-mono">{row.salaryMonth}</td>
                      <td className="px-3 py-2.5">{row.financialYear}</td>
                      <td className="px-3 py-2.5 text-right font-medium">{fmtInr(row.grossSalary)}</td>
                      <td className="px-3 py-2.5 text-right text-rose-700">{fmtInr(row.deductions)}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-emerald-700">{fmtInr(row.netSalary)}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            row.paymentStatus === "PAID"
                              ? "bg-emerald-100 text-emerald-800"
                              : row.paymentStatus === "PROCESSED"
                                ? "bg-blue-100 text-blue-800"
                                : "bg-amber-100 text-amber-800",
                          )}
                        >
                          {row.paymentStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            row.documentationStatus === "COMPLETE"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800",
                          )}
                        >
                          {row.documentationStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-500">{new Date(row.updatedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEmpId(row.employeeId);
                              setTab("profile");
                            }}
                            className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            title="View Employee Salary Profile"
                          >
                            <Eye className="inline h-3 w-3 mr-1" /> View
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              className="rounded border border-brand-200 bg-brand-50 px-2 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-100"
                            >
                              Edit
                            </button>
                          )}
                          {canExport && (
                            <a
                              href={`/api/salary-docs/export?format=pdf&month=${encodeURIComponent(row.salaryMonth)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              title="Download Monthly PDF"
                            >
                              <Download className="inline h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOM FOLDERS & DOCUMENT MANAGEMENT */}
      {tab === "folders" && <SalaryFoldersPanel canEdit={canEdit} />}

      {/* TAB 3: EMPLOYEE-WISE SALARY DOCUMENTATION PROFILE */}
      {tab === "profile" && (
        <div className="space-y-4">
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-slate-700">Select Employee:</span>
              <Select
                value={selectedEmpId ? String(selectedEmpId) : ""}
                onChange={(e) => setSelectedEmpId(Number(e.target.value))}
                className="h-9 w-80 text-xs"
              >
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeCode} — {e.fullName} ({e.locationCode || e.location || "HQ"})
                  </option>
                ))}
              </Select>
            </div>
            {canEdit && selectedEmpId && (
              <Button size="sm" onClick={() => setRevModalOpen(true)}>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Salary Structure / Revision
              </Button>
            )}
          </div>

          {loadingProfile ? (
            <div className="card p-8 text-center text-xs text-slate-500">
              <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-brand-600" />
              Loading employee salary documentation profile...
            </div>
          ) : empProfile ? (
            <div className="grid gap-4 lg:grid-cols-3">
              {/* Left Column: Employee Profile + Bank Details + Loans */}
              <div className="space-y-4">
                <div className="card p-4 space-y-2 text-xs">
                  <h3 className="text-sm font-bold text-slate-900">Employee Profile</h3>
                  <div className="grid grid-cols-2 gap-y-1.5 pt-1">
                    <span className="text-slate-500">Employee No:</span>
                    <span className="font-mono font-bold text-brand-700">{empProfile.profile.employeeCode}</span>
                    <span className="text-slate-500">Full Name:</span>
                    <span className="font-semibold">{empProfile.profile.fullName}</span>
                    <span className="text-slate-500">Designation:</span>
                    <span>{empProfile.profile.designation || "—"}</span>
                    <span className="text-slate-500">Department:</span>
                    <span>{empProfile.profile.department || "—"}</span>
                    <span className="text-slate-500">Location:</span>
                    <span>{empProfile.profile.locationCode || empProfile.profile.location || "—"}</span>
                    <span className="text-slate-500">Joining Date:</span>
                    <span>{empProfile.profile.joiningDate || "—"}</span>
                    <span className="text-slate-500">Mobile:</span>
                    <span>{empProfile.profile.mobile}</span>
                    <span className="text-slate-500">Email:</span>
                    <span className="truncate">{empProfile.profile.email || "—"}</span>
                    <span className="text-slate-500">Status:</span>
                    <span className="font-semibold">{empProfile.profile.statusCode}</span>
                  </div>
                </div>

                {empProfile.bankDetails && (
                  <div className="card p-4 space-y-2 text-xs">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Landmark className="h-4 w-4 text-brand-600" /> Bank Details
                    </h3>
                    <div className="grid grid-cols-2 gap-y-1.5 pt-1">
                      <span className="text-slate-500">Bank:</span>
                      <span className="font-semibold">{empProfile.bankDetails.bankName || "—"}</span>
                      <span className="text-slate-500">Account Holder:</span>
                      <span>{empProfile.bankDetails.accountHolderName || "—"}</span>
                      <span className="text-slate-500">Account No:</span>
                      <span className="font-mono">
                        {empProfile.bankDetails.accountNumberUnmasked || empProfile.bankDetails.accountNumberMasked}
                      </span>
                      <span className="text-slate-500">IFSC:</span>
                      <span className="font-mono">{empProfile.bankDetails.ifscCode || "—"}</span>
                      <span className="text-slate-500">Verification:</span>
                      <span className="font-semibold">{empProfile.bankDetails.verificationStatus}</span>
                    </div>
                  </div>
                )}

                {empProfile.activeLoans.length > 0 && (
                  <div className="card p-4 space-y-2 text-xs">
                    <h3 className="text-sm font-bold text-slate-900">Active Loan Deductions</h3>
                    {empProfile.activeLoans.map((l) => (
                      <div key={l.id} className="flex items-center justify-between rounded border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                        <span className="font-mono font-semibold">{l.reference}</span>
                        <span>EMI: <b>{fmtInr(l.monthlyInstallment)}</b></span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Right 2 Columns: Salary Structure + Revisions + Monthly Records + Documents */}
              <div className="space-y-4 lg:col-span-2">
                <div className="card p-4 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Salary Structure &amp; Revision History</h3>
                  {empProfile.structures.length === 0 ? (
                    <p className="text-xs text-slate-500">No salary structure configured yet for this employee.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <tr>
                            <th className="px-2.5 py-2">Effective From</th>
                            <th className="px-2.5 py-2 text-right">Basic</th>
                            <th className="px-2.5 py-2 text-right">HRA + Allow.</th>
                            <th className="px-2.5 py-2 text-right">Gross</th>
                            <th className="px-2.5 py-2 text-right">Deductions</th>
                            <th className="px-2.5 py-2 text-right">Net Salary</th>
                            <th className="px-2.5 py-2">Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {empProfile.structures.map((st) => (
                            <tr key={st.id} className={st.isCurrent ? "bg-emerald-50/40" : ""}>
                              <td className="px-2.5 py-2 font-mono">
                                {new Date(st.effectiveFrom).toISOString().slice(0, 10)}{" "}
                                {st.isCurrent && <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">CURRENT</span>}
                              </td>
                              <td className="px-2.5 py-2 text-right">{fmtInr(st.basicPay)}</td>
                              <td className="px-2.5 py-2 text-right">{fmtInr(st.grossSalary - st.basicPay)}</td>
                              <td className="px-2.5 py-2 text-right font-semibold">{fmtInr(st.grossSalary)}</td>
                              <td className="px-2.5 py-2 text-right text-rose-700">{fmtInr(st.totalDeductions)}</td>
                              <td className="px-2.5 py-2 text-right font-bold text-emerald-700">{fmtInr(st.netSalary)}</td>
                              <td className="px-2.5 py-2 text-slate-600">{st.revisionReason || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Monthly Payment History */}
                <div className="card p-4 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Monthly Salary Records &amp; Payment History</h3>
                  {empProfile.records.length === 0 ? (
                    <p className="text-xs text-slate-500">No monthly salary records yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <tr>
                            <th className="px-2.5 py-2">Month</th>
                            <th className="px-2.5 py-2">FY</th>
                            <th className="px-2.5 py-2 text-right">Gross</th>
                            <th className="px-2.5 py-2 text-right">Deductions</th>
                            <th className="px-2.5 py-2 text-right">Net</th>
                            <th className="px-2.5 py-2">Payment</th>
                            <th className="px-2.5 py-2">Docs</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {empProfile.records.map((r) => (
                            <tr key={r.id}>
                              <td className="px-2.5 py-2 font-mono">{r.salaryMonth}</td>
                              <td className="px-2.5 py-2">{r.financialYear}</td>
                              <td className="px-2.5 py-2 text-right">{fmtInr(r.grossSalary)}</td>
                              <td className="px-2.5 py-2 text-right text-rose-700">{fmtInr(r.deductions)}</td>
                              <td className="px-2.5 py-2 text-right font-bold text-emerald-700">{fmtInr(r.netSalary)}</td>
                              <td className="px-2.5 py-2 font-semibold">{r.paymentStatus}</td>
                              <td className="px-2.5 py-2 font-semibold">{r.documentationStatus}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Supporting Documents, Salary Slips & Previous FY Records */}
                <div className="card p-4 space-y-3">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <FolderOpen className="h-4 w-4 text-brand-600" /> Salary Slips, Revision Letters &amp; Supporting Documents
                  </h3>
                  {canEdit && (
                    <form onSubmit={uploadSalaryDoc} className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-6">
                      <Input
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                        placeholder="Document title"
                        className="h-8 text-xs sm:col-span-2"
                        required
                      />
                      <Select value={docType} onChange={(e) => setDocType(e.target.value)} className="h-8 text-xs">
                        <option value="SALARY_SLIP">Salary Slip</option>
                        <option value="REVISION_LETTER">Revision Letter</option>
                        <option value="TAX_FORM16">Form 16 / Tax</option>
                        <option value="BANK_PROOF">Bank Proof</option>
                        <option value="SUPPORTING_DOC">Supporting Doc</option>
                      </Select>
                      <Input
                        value={docFy}
                        onChange={(e) => setDocFy(e.target.value)}
                        placeholder="FY (2026-27)"
                        className="h-8 text-xs"
                      />
                      <Input
                        type="file"
                        onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                        className="h-8 text-xs"
                        required
                      />
                      <Button type="submit" size="sm" disabled={uploadingDoc || !docFile} className="h-8">
                        <Upload className="mr-1 h-3.5 w-3.5" /> {uploadingDoc ? "Uploading..." : "Upload"}
                      </Button>
                    </form>
                  )}

                  {empProfile.documents.length === 0 ? (
                    <p className="text-xs text-slate-500">No supporting documents uploaded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {empProfile.documents.map((doc) => (
                        <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div>
                            <div className="font-semibold text-slate-900">{doc.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {doc.docType} · FY {doc.financialYear} {doc.salaryMonth ? `· ${doc.salaryMonth}` : ""} · {doc.fileName}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <a
                              href={`/api/salary-docs/documents?id=${doc.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium hover:bg-slate-100"
                            >
                              View
                            </a>
                            <a
                              href={`/api/salary-docs/documents?id=${doc.id}&download=1`}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium hover:bg-slate-100"
                            >
                              Download
                            </a>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => void deleteSalaryDoc(doc.id)}
                                className="rounded border border-rose-200 p-1 text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* TAB 3: GOOGLE SHEETS INTEGRATION & SYNC */}
      {tab === "sheets" && canSync && (
        <div className="grid gap-4 lg:grid-cols-2">
          <form onSubmit={saveSheetConfig} className="card space-y-3 p-5">
            <h3 className="text-sm font-bold text-slate-900">Google Spreadsheet Connection</h3>
            <p className="text-xs text-slate-500">
              Connect your Google Spreadsheet using a Service Account JSON key (required for two-way sync) or API Key (read-only). Credentials are encrypted with AES-256-GCM before storing in MySQL.
            </p>
            <div className="space-y-2 text-xs">
              <label className="block font-semibold text-slate-700">Configuration Name</label>
              <Input value={cfgName} onChange={(e) => setCfgName(e.target.value)} required className="h-9 text-xs" />

              <label className="block font-semibold text-slate-700">Google Spreadsheet URL or ID</label>
              <Input
                value={cfgUrl}
                onChange={(e) => setCfgUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                required
                className="h-9 text-xs"
              />

              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700">Worksheet Tab Name</label>
                  <Input value={cfgSheetName} onChange={(e) => setCfgSheetName(e.target.value)} className="h-9 text-xs" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700">Auth Mode</label>
                  <Select
                    value={cfgAuthMode}
                    onChange={(e) => setCfgAuthMode(e.target.value as "SERVICE_ACCOUNT" | "API_KEY")}
                    className="h-9 text-xs"
                  >
                    <option value="SERVICE_ACCOUNT">Service Account JSON (Two-Way)</option>
                    <option value="API_KEY">API Key (Read-Only)</option>
                  </Select>
                </div>
              </div>

              {cfgAuthMode === "SERVICE_ACCOUNT" ? (
                <div>
                  <label className="block font-semibold text-slate-700">
                    Service Account JSON {configs[0]?.hasCredentials ? "(Leave blank to keep existing encrypted key)" : ""}
                  </label>
                  <textarea
                    value={cfgServiceJson}
                    onChange={(e) => setCfgServiceJson(e.target.value)}
                    rows={3}
                    placeholder='{"type":"service_account","client_email":"...","private_key":"..."}'
                    className="w-full rounded-lg border border-slate-300 p-2 font-mono text-[11px]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block font-semibold text-slate-700">Google API Key</label>
                  <Input
                    type="password"
                    value={cfgApiKey}
                    onChange={(e) => setCfgApiKey(e.target.value)}
                    placeholder={configs[0]?.hasCredentials ? "•••••••• (Saved)" : "AIza..."}
                    className="h-9 text-xs"
                  />
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700">Sync Direction</label>
                  <Select value={cfgDirection} onChange={(e) => setCfgDirection(e.target.value)} className="h-9 text-xs">
                    <option value="SHEET_TO_HRMS">Google Sheets → HRMS</option>
                    <option value="HRMS_TO_SHEET">HRMS → Google Sheets</option>
                    <option value="TWO_WAY">Two-Way Synchronization</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700">Sync Schedule</label>
                  <Select value={cfgSchedule} onChange={(e) => setCfgSchedule(e.target.value)} className="h-9 text-xs">
                    <option value="MANUAL">Manual Only</option>
                    <option value="HOURLY">Hourly Scheduled</option>
                    <option value="DAILY">Daily Scheduled</option>
                  </Select>
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={cfgAutoSync} onChange={(e) => setCfgAutoSync(e.target.checked)} />
                Enable Scheduled Automatic Synchronization
              </label>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="submit" size="sm" disabled={savingCfg}>
                {savingCfg ? "Saving..." : "Save Connection"}
              </Button>
              {cfgId && (
                <>
                  <Button type="button" size="sm" variant="outline" onClick={() => void triggerSync(false)} disabled={syncing}>
                    <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", syncing && "animate-spin")} />
                    Sync Now
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void triggerSync(true)} disabled={syncing}>
                    Force Sync (Resolve Conflicts)
                  </Button>
                </>
              )}
            </div>
          </form>

          <div className="card space-y-3 p-5">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <History className="h-4 w-4 text-slate-500" /> Synchronization History &amp; Audit
            </h3>
            {syncLogs.length === 0 ? (
              <p className="text-xs text-slate-500">No synchronization runs recorded yet.</p>
            ) : (
              <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                {syncLogs.map((log) => (
                  <div key={log.id} className="space-y-1 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {log.direction} ({log.triggerType})
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-bold",
                          log.status === "SUCCESS"
                            ? "bg-emerald-100 text-emerald-800"
                            : log.status === "PARTIAL"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-rose-100 text-rose-800",
                        )}
                      >
                        {log.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Created: <b>{log.createdCount}</b> · Updated: <b>{log.updatedCount}</b> · Skipped: <b>{log.skippedCount}</b> · Conflicts: <b>{log.conflictCount}</b> · Failed: <b>{log.failedCount}</b>
                    </div>
                    <div className="text-[11px] text-slate-400">{fmtDateTime(log.startedAt)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Monthly Salary Record Dialog */}
      <Dialog open={recordModalOpen} onOpenChange={setRecordModalOpen}>
        <DialogContent className="max-w-lg">
          <form onSubmit={saveSalaryRecord} className="space-y-3">
            <h3 className="text-base font-bold text-slate-900">
              {editingRecord ? `Edit Salary Record — ${editingRecord.employeeCode}` : "Add Monthly Salary Record"}
            </h3>
            {!editingRecord && (
              <div>
                <label className="text-xs font-semibold text-slate-700">Employee</label>
                <Select value={recEmpId} onChange={(e) => setRecEmpId(e.target.value)} className="mt-1 h-9 text-xs" required>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.employeeCode} — {e.fullName}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-slate-700">Salary Month</label>
                <Input
                  type="month"
                  value={recMonth}
                  onChange={(e) => setRecMonth(e.target.value)}
                  disabled={Boolean(editingRecord)}
                  required
                  className="mt-1 h-9 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Basic Pay (₹)</label>
                <Input type="number" step="0.01" value={recBasic} onChange={(e) => setRecBasic(e.target.value)} className="mt-1 h-9 text-xs" required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Allowances (₹)</label>
                <Input type="number" step="0.01" value={recAllowances} onChange={(e) => setRecAllowances(e.target.value)} className="mt-1 h-9 text-xs" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Total Deductions (₹)</label>
                <Input type="number" step="0.01" value={recDeductions} onChange={(e) => setRecDeductions(e.target.value)} className="mt-1 h-9 text-xs" />
              </div>
            </div>

            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs flex justify-between">
              <span>Gross Salary: <b>{fmtInr(computedGross)}</b></span>
              <span>Net Salary: <b className="text-emerald-700">{fmtInr(computedNet)}</b></span>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-slate-700">Payment Status</label>
                <Select value={recPayStatus} onChange={(e) => setRecPayStatus(e.target.value)} className="mt-1 h-9 text-xs">
                  <option value="PENDING">PENDING</option>
                  <option value="PROCESSED">PROCESSED</option>
                  <option value="PAID">PAID</option>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Documentation Status</label>
                <Select value={recDocStatus} onChange={(e) => setRecDocStatus(e.target.value)} className="mt-1 h-9 text-xs">
                  <option value="COMPLETE">COMPLETE</option>
                  <option value="INCOMPLETE">INCOMPLETE</option>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Payment Date</label>
                <Input type="date" value={recPayDate} onChange={(e) => setRecPayDate(e.target.value)} className="mt-1 h-9 text-xs" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Payment Reference</label>
                <Input value={recPayRef} onChange={(e) => setRecPayRef(e.target.value)} placeholder="UTR / Ref No" className="mt-1 h-9 text-xs" />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700">Remarks</label>
              <Input value={recRemarks} onChange={(e) => setRecRemarks(e.target.value)} className="mt-1 h-9 text-xs" />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRecordModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingRecord}>
                {savingRecord ? "Saving..." : "Save Record"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Salary Structure / Revision Dialog */}
      <Dialog open={revModalOpen} onOpenChange={setRevModalOpen}>
        <DialogContent className="max-w-lg">
          <form onSubmit={saveStructureRevision} className="space-y-3">
            <h3 className="text-base font-bold text-slate-900">Configure Salary Structure / Revision</h3>
            <div className="grid gap-2 sm:grid-cols-2 text-xs">
              <div>
                <label className="font-semibold">Effective From</label>
                <Input type="date" value={revEffective} onChange={(e) => setRevEffective(e.target.value)} required className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">Basic Pay (₹)</label>
                <Input type="number" step="0.01" value={revBasic} onChange={(e) => setRevBasic(e.target.value)} required className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">HRA (₹)</label>
                <Input type="number" step="0.01" value={revHra} onChange={(e) => setRevHra(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">DA (₹)</label>
                <Input type="number" step="0.01" value={revDa} onChange={(e) => setRevDa(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">Special Allowance (₹)</label>
                <Input type="number" step="0.01" value={revSpecial} onChange={(e) => setRevSpecial(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">Other Allowances (₹)</label>
                <Input type="number" step="0.01" value={revOtherAllow} onChange={(e) => setRevOtherAllow(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">PF Deduction (₹)</label>
                <Input type="number" step="0.01" value={revPf} onChange={(e) => setRevPf(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">ESI Deduction (₹)</label>
                <Input type="number" step="0.01" value={revEsi} onChange={(e) => setRevEsi(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">PT / TDS (₹)</label>
                <Input type="number" step="0.01" value={revPt} onChange={(e) => setRevPt(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">Loan Deduction (₹)</label>
                <Input type="number" step="0.01" value={revLoan} onChange={(e) => setRevLoan(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
            </div>
            <div className="text-xs">
              <label className="font-semibold">Revision Reason</label>
              <Input value={revReason} onChange={(e) => setRevReason(e.target.value)} placeholder="Annual appraisal / joining structure" className="mt-1 h-8 text-xs" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRevModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingRev}>
                {savingRev ? "Saving..." : "Save Structure"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
