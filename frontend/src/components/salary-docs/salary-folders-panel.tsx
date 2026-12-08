"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  ArrowRight,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  Grid,
  History,
  List,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type FolderDashboard = {
  totalFolders: number;
  totalDocuments: number;
  uploadedThisMonth: number;
  employeesCovered: number;
  missingEmployeeDocs: number;
  recentlyUpdatedFolders: number;
  pendingDocumentation: number;
};

type FolderItem = {
  id: number;
  name: string;
  parentId: number | null;
  purpose: string;
  salaryMonth: string | null;
  financialYear: string | null;
  locationCode: string | null;
  employeeId: number | null;
  description: string | null;
  isArchived: boolean;
  documentCount: number;
  subfolderCount: number;
  updatedAt: string;
};

type DocItem = {
  id: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  locationCode: string;
  folderId: number | null;
  versionGroupId: string | null;
  version: number;
  financialYear: string;
  salaryMonth: string | null;
  docType: string;
  title: string;
  description: string | null;
  fileName: string;
  mimeType: string;
  fileSize: number;
  isArchived: boolean;
  createdAt: string;
};

type EmpOption = {
  id: number;
  employeeCode: string;
  fullName: string;
  locationCode: string;
  locationName: string;
};

type UploadQueueItem = {
  file: File;
  title: string;
  employeeId: string;
  docType: string;
  matchStatus: "MATCHED" | "AMBIGUOUS" | "UNIDENTIFIED" | "CHECKING";
  matchNote: string;
};

const fmtSize = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(2)} MB`);

export function SalaryFoldersPanel({ canEdit }: { canEdit: boolean }) {
  const [parentId, setParentId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(true);

  const [dashboard, setDashboard] = useState<FolderDashboard>({
    totalFolders: 0,
    totalDocuments: 0,
    uploadedThisMonth: 0,
    employeesCovered: 0,
    missingEmployeeDocs: 0,
    recentlyUpdatedFolders: 0,
    pendingDocumentation: 0,
  });
  const [breadcrumbs, setBreadcrumbs] = useState<Array<{ id: number; name: string }>>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [allFolders, setAllFolders] = useState<Array<{ id: number; name: string; parentId: number | null }>>([]);
  const [documents, setDocuments] = useState<DocItem[]>([]);
  const [employees, setEmployees] = useState<EmpOption[]>([]);

  // Filters
  const [q, setQ] = useState("");
  const [salaryMonth, setSalaryMonth] = useState("");
  const [financialYear, setFinancialYear] = useState("");
  const [locationCode, setLocationCode] = useState("");
  const [employeeCode, setEmployeeCode] = useState("");

  // Create/Rename/Move Folder Modal
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<FolderItem | null>(null);
  const [fName, setFName] = useState("");
  const [fPurpose, setFPurpose] = useState("MONTHLY_SALARY");
  const [fMonth, setFMonth] = useState("");
  const [fFy, setFFy] = useState("2026-27");
  const [fLoc, setFLoc] = useState("");
  const [fEmpId, setFEmpId] = useState("");
  const [fParentId, setFParentId] = useState<string>("");
  const [savingFolder, setSavingFolder] = useState(false);

  // Add Documents Modal (Multi-file + Auto-ID)
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [uMonth, setUMonth] = useState("");
  const [uFy, setUFy] = useState("2026-27");
  const [uDesc, setUDesc] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [replaceDocId, setReplaceDocId] = useState<number | null>(null);

  // Preview / Version History / Move Document Modals
  const [previewDoc, setPreviewDoc] = useState<DocItem | null>(null);
  const [versionsDoc, setVersionsDoc] = useState<DocItem | null>(null);
  const [versionList, setVersionList] = useState<DocItem[]>([]);
  const [moveDoc, setMoveDoc] = useState<DocItem | null>(null);
  const [moveTargetFolderId, setMoveTargetFolderId] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      sp.set("parentId", parentId ? String(parentId) : "root");
      if (includeArchived) sp.set("includeArchived", "1");
      if (q.trim()) sp.set("q", q.trim());
      if (salaryMonth) sp.set("salaryMonth", salaryMonth);
      if (financialYear.trim()) sp.set("financialYear", financialYear.trim());
      if (locationCode) sp.set("locationCode", locationCode);
      if (employeeCode.trim()) sp.set("employeeCode", employeeCode.trim());

      const res = await fetch(`/api/salary-docs/folders?${sp.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load folders");
      setDashboard(data.dashboard);
      setBreadcrumbs(data.breadcrumbs ?? []);
      setFolders(data.folders ?? []);
      setAllFolders(data.allFolders ?? []);
      setDocuments(data.documents ?? []);
      setEmployees(data.employees ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load folders");
    } finally {
      setLoading(false);
    }
  }, [parentId, includeArchived, q, salaryMonth, financialYear, locationCode, employeeCode]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreateFolder() {
    setEditingFolder(null);
    setFName("");
    setFPurpose("MONTHLY_SALARY");
    setFMonth("");
    setFFy("2026-27");
    setFLoc("");
    setFEmpId("");
    setFParentId(parentId ? String(parentId) : "");
    setFolderModalOpen(true);
  }

  function openEditFolder(folder: FolderItem) {
    setEditingFolder(folder);
    setFName(folder.name);
    setFPurpose(folder.purpose);
    setFMonth(folder.salaryMonth ?? "");
    setFFy(folder.financialYear ?? "");
    setFLoc(folder.locationCode ?? "");
    setFEmpId(folder.employeeId ? String(folder.employeeId) : "");
    setFParentId(folder.parentId ? String(folder.parentId) : "");
    setFolderModalOpen(true);
  }

  async function submitFolder(e: React.FormEvent) {
    e.preventDefault();
    setSavingFolder(true);
    try {
      const res = await fetch("/api/salary-docs/folders", {
        method: editingFolder ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editingFolder
            ? {
                id: editingFolder.id,
                name: fName,
                parentId: fParentId ? Number(fParentId) : null,
                purpose: fPurpose,
                salaryMonth: fMonth || null,
                financialYear: fFy || null,
                locationCode: fLoc || null,
              }
            : {
                action: "create",
                name: fName,
                parentId: fParentId ? Number(fParentId) : null,
                purpose: fPurpose,
                salaryMonth: fMonth || null,
                financialYear: fFy || null,
                locationCode: fLoc || null,
                employeeId: fEmpId ? Number(fEmpId) : null,
              },
        ),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save folder");
      toast.success(editingFolder ? "Folder updated" : `Folder '${fName}' created`);
      setFolderModalOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save folder");
    } finally {
      setSavingFolder(false);
    }
  }

  async function toggleArchiveFolder(folder: FolderItem) {
    try {
      const res = await fetch("/api/salary-docs/folders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: folder.id, isArchived: !folder.isArchived }),
      });
      if (!res.ok) throw new Error("Failed to update folder");
      toast.success(folder.isArchived ? "Folder restored" : "Folder archived");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    }
  }

  async function deleteFolder(folder: FolderItem) {
    if (!window.confirm(`Delete folder '${folder.name}' permanently?`)) return;
    try {
      const res = await fetch(`/api/salary-docs/folders?id=${folder.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete folder");
      toast.success("Folder deleted");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  }

  async function handleFilesSelected(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const initial: UploadQueueItem[] = incoming.map((file) => ({
      file,
      title: file.name.replace(/\.[^.]+$/, ""),
      employeeId: "",
      docType: /\.xlsx?$/i.test(file.name) ? "SALARY_STATEMENT" : "SALARY_SLIP",
      matchStatus: "CHECKING",
      matchNote: "Identifying Employee Number...",
    }));
    setUploadQueue((prev) => [...prev, ...initial]);

    try {
      const form = new FormData();
      incoming.forEach((f) => form.append("files", f));
      const res = await fetch("/api/salary-docs/folders", { method: "POST", body: form });
      const data = await res.json();
      if (res.ok && Array.isArray(data.detections)) {
        type DetectionEntry = {
          fileName: string;
          status: "MATCHED" | "AMBIGUOUS" | "UNIDENTIFIED";
          employeeId?: number;
          employeeCode?: string;
          employeeName?: string;
          locationCode?: string;
          candidates?: Array<{ id: number }>;
        };
        const list = data.detections as DetectionEntry[];
        const detMap = new Map<string, DetectionEntry>(list.map((d) => [d.fileName, d]));
        setUploadQueue((prev) =>
          prev.map((item) => {
            const det = detMap.get(item.file.name);
            if (!det) return item;
            if (det.status === "MATCHED") {
              return {
                ...item,
                employeeId: String(det.employeeId),
                matchStatus: "MATCHED",
                matchNote: `Matched: ${det.employeeCode} — ${det.employeeName} (${det.locationCode || "HQ"})`,
              };
            }
            if (det.status === "AMBIGUOUS") {
              return {
                ...item,
                matchStatus: "AMBIGUOUS",
                matchNote: `Ambiguous (${det.candidates?.length ?? 2} matches) — please select employee`,
              };
            }
            return {
              ...item,
              matchStatus: "UNIDENTIFIED",
              matchNote: "No Employee Number detected — select manually",
            };
          }),
        );
      }
    } catch {
      setUploadQueue((prev) =>
        prev.map((item) =>
          item.matchStatus === "CHECKING" ? { ...item, matchStatus: "UNIDENTIFIED", matchNote: "Select employee manually" } : item,
        ),
      );
    }
  }

  async function submitDocuments(e: React.FormEvent) {
    e.preventDefault();
    if (uploadQueue.length === 0) return;
    if (uploadQueue.some((item) => !item.employeeId)) {
      toast.error("Please map every file to an employee before saving.");
      return;
    }
    setUploading(true);
    setUploadProgress(25);
    try {
      const form = new FormData();
      uploadQueue.forEach((item) => form.append("files", item.file));
      if (parentId) form.set("folderId", String(parentId));
      if (replaceDocId) form.set("replaceDocumentId", String(replaceDocId));
      if (uMonth) form.set("salaryMonth", uMonth);
      if (uFy) form.set("financialYear", uFy);
      if (uDesc) form.set("description", uDesc);
      form.set(
        "mappings",
        JSON.stringify(
          uploadQueue.map((item) => ({
            employeeId: Number(item.employeeId),
            title: item.title,
            docType: item.docType,
          })),
        ),
      );

      setUploadProgress(65);
      const res = await fetch("/api/salary-docs/documents", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setUploadProgress(100);
      toast.success(replaceDocId ? "New document version saved" : `${uploadQueue.length} document(s) uploaded`);
      setUploadModalOpen(false);
      setUploadQueue([]);
      setReplaceDocId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  }

  async function attachSyncedToFolder() {
    if (!parentId) return;
    try {
      const res = await fetch("/api/salary-docs/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "attach_sync_records",
          folderId: parentId,
          salaryMonth: salaryMonth || undefined,
          financialYear: financialYear || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to attach synchronized records");
      toast.success(
        data.duplicateSkipped
          ? "Synced summary already attached to this folder (duplicate prevented)"
          : `Attached ${data.count} synchronized salary record(s) to folder`,
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Attach failed");
    }
  }

  async function openVersionHistory(doc: DocItem) {
    setVersionsDoc(doc);
    try {
      const res = await fetch(`/api/salary-docs/documents?history=1&versionGroupId=${encodeURIComponent(doc.versionGroupId || "")}`);
      const data = await res.json();
      setVersionList(data.versions ?? [doc]);
    } catch {
      setVersionList([doc]);
    }
  }

  async function submitMoveDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!moveDoc) return;
    try {
      const res = await fetch("/api/salary-docs/documents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: moveDoc.id,
          folderId: moveTargetFolderId ? Number(moveTargetFolderId) : null,
        }),
      });
      if (!res.ok) throw new Error("Failed to move document");
      toast.success("Document moved");
      setMoveDoc(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Move failed");
    }
  }

  async function deleteDoc(doc: DocItem) {
    if (!window.confirm(`Delete '${doc.title}'?`)) return;
    try {
      const res = await fetch(`/api/salary-docs/documents?id=${doc.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      toast.success("Document deleted");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  }

  return (
    <div className="space-y-4">
      {/* Folder Dashboard Metrics */}
      <div className="grid gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        {[
          { label: "Total Folders", value: dashboard.totalFolders },
          { label: "Total Documents", value: dashboard.totalDocuments },
          { label: "Uploaded This Month", value: dashboard.uploadedThisMonth },
          { label: "Employees Covered", value: dashboard.employeesCovered },
          { label: "Missing Emp Docs", value: dashboard.missingEmployeeDocs },
          { label: "Recently Updated", value: dashboard.recentlyUpdatedFolders },
          { label: "Pending Docs", value: dashboard.pendingDocumentation },
        ].map((m) => (
          <div key={m.label} className="rounded-lg border border-slate-200 bg-white p-3 shadow-2xs">
            <div className="text-[11px] font-medium text-slate-500">{m.label}</div>
            <div className="mt-1 text-lg font-bold text-slate-900">{loading ? "—" : m.value}</div>
          </div>
        ))}
      </div>

      {/* Main Toolbar + Breadcrumbs */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Breadcrumbs */}
          <nav className="flex flex-wrap items-center gap-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setParentId(null)}
              className={cn("rounded px-2 py-1 hover:bg-slate-100", !parentId ? "font-bold text-brand-700" : "text-slate-600")}
            >
              Salary Documentation
            </button>
            {breadcrumbs.map((bc) => (
              <span key={bc.id} className="inline-flex items-center gap-1">
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                <button
                  type="button"
                  onClick={() => setParentId(bc.id)}
                  className={cn("rounded px-2 py-1 hover:bg-slate-100", parentId === bc.id ? "font-bold text-brand-700" : "text-slate-600")}
                >
                  {bc.name}
                </button>
              </span>
            ))}
          </nav>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <>
                <Button size="sm" onClick={openCreateFolder}>
                  <FolderPlus className="mr-1.5 h-3.5 w-3.5" /> + Create New Folder
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setReplaceDocId(null);
                    setUploadQueue([]);
                    setUploadModalOpen(true);
                  }}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" /> + Add Documents
                </Button>
              </>
            )}
            {parentId && (
              <>
                <a
                  href={`/api/salary-docs/documents?zip=1&folderId=${parentId}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <Download className="h-3.5 w-3.5" /> Download ZIP
                </a>
                {canEdit && (
                  <Button size="sm" variant="outline" onClick={() => void attachSyncedToFolder()}>
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Attach Synced Records
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Search, Filters & View Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search folders or files..." className="h-8 w-48 pl-8 text-xs" />
            </div>
            <Input type="month" value={salaryMonth} onChange={(e) => setSalaryMonth(e.target.value)} className="h-8 w-36 text-xs" />
            <Input value={financialYear} onChange={(e) => setFinancialYear(e.target.value)} placeholder="FY (2026-27)" className="h-8 w-28 text-xs" />
            <Select value={locationCode} onChange={(e) => setLocationCode(e.target.value)} className="h-8 w-28 text-xs">
              <option value="">All Locs</option>
              <option value="BEL">BEL</option>
              <option value="DAV">DAV</option>
              <option value="SHI">SHI</option>
              <option value="HQ">HQ</option>
            </Select>
            <Input value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} placeholder="Emp No..." className="h-8 w-28 text-xs" />
          </div>

          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} />
              Show Archived
            </label>
            <div className="inline-flex rounded-md border border-slate-200 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={cn("rounded px-2 py-1", viewMode === "grid" ? "bg-slate-200 text-slate-900" : "text-slate-500")}
                title="Folder Grid View"
              >
                <Grid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={cn("rounded px-2 py-1", viewMode === "list" ? "bg-slate-200 text-slate-900" : "text-slate-500")}
                title="List View"
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Folders Section */}
      {folders.length > 0 && (
        <div className={viewMode === "grid" ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-4" : "card divide-y divide-slate-100"}>
          {folders.map((folder) =>
            viewMode === "grid" ? (
              <div
                key={folder.id}
                className={cn(
                  "group rounded-xl border bg-white p-4 shadow-2xs transition-all hover:border-brand-300",
                  folder.isArchived ? "border-amber-200 bg-amber-50/30" : "border-slate-200",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <button type="button" onClick={() => setParentId(folder.id)} className="flex items-start gap-2.5 text-left">
                    <Folder className="mt-0.5 h-6 w-6 shrink-0 text-amber-500 fill-amber-100" />
                    <div>
                      <div className="text-sm font-bold text-slate-900 group-hover:text-brand-700">{folder.name}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {folder.subfolderCount} folder(s) · {folder.documentCount} file(s)
                      </div>
                    </div>
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                  <span>
                    {folder.salaryMonth || folder.financialYear || folder.purpose}
                    {folder.locationCode ? ` · ${folder.locationCode}` : ""}
                  </span>
                  {canEdit && (
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => openEditFolder(folder)} title="Rename / Move" className="rounded p-1 hover:bg-slate-100">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => void toggleArchiveFolder(folder)} title={folder.isArchived ? "Restore" : "Archive"} className="rounded p-1 hover:bg-slate-100">
                        {folder.isArchived ? <RotateCcw className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                      </button>
                      <button type="button" onClick={() => void deleteFolder(folder)} title="Delete" className="rounded p-1 text-rose-600 hover:bg-rose-50">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div key={folder.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-slate-50">
                <button type="button" onClick={() => setParentId(folder.id)} className="flex items-center gap-2.5 font-semibold text-slate-900 hover:text-brand-700">
                  <Folder className="h-4 w-4 text-amber-500 fill-amber-100" />
                  <span>{folder.name}</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    ({folder.subfolderCount} subfolders, {folder.documentCount} files)
                  </span>
                </button>
                {canEdit && (
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => openEditFolder(folder)} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-100">Rename/Move</button>
                    <button type="button" onClick={() => void toggleArchiveFolder(folder)} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-100">
                      {folder.isArchived ? "Restore" : "Archive"}
                    </button>
                    <button type="button" onClick={() => void deleteFolder(folder)} className="rounded border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50">Delete</button>
                  </div>
                )}
              </div>
            ),
          )}
        </div>
      )}

      {/* Documents List inside Current Folder */}
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
            <tr>
              <th className="px-3 py-2.5">Document</th>
              <th className="px-3 py-2.5">Employee</th>
              <th className="px-3 py-2.5">Loc</th>
              <th className="px-3 py-2.5">Month / FY</th>
              <th className="px-3 py-2.5">Version</th>
              <th className="px-3 py-2.5">Size</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {documents.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  {folders.length === 0 ? "This folder is empty. Click + Create New Folder or + Add Documents." : "No documents directly inside this folder."}
                </td>
              </tr>
            ) : (
              documents.map((doc) => (
                <tr key={doc.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      {doc.fileName.endsWith(".xlsx") || doc.fileName.endsWith(".xls") ? (
                        <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <FileText className="h-4 w-4 text-blue-600" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-900">{doc.title}</div>
                        <div className="text-[11px] text-slate-500">{doc.fileName} · {doc.docType}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="font-mono font-semibold text-brand-700">{doc.employeeCode}</span> — {doc.employeeName}
                  </td>
                  <td className="px-3 py-2.5">{doc.locationCode || "—"}</td>
                  <td className="px-3 py-2.5">{doc.salaryMonth ? `${doc.salaryMonth} · ` : ""}FY {doc.financialYear}</td>
                  <td className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => void openVersionHistory(doc)}
                      className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] hover:bg-slate-200"
                    >
                      <History className="h-3 w-3" /> v{doc.version ?? 1}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-slate-500">{fmtSize(doc.fileSize)}</td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button type="button" onClick={() => setPreviewDoc(doc)} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-100" title="Preview">
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <a href={`/api/salary-docs/documents?id=${doc.id}&download=1`} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-100" title="Download">
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setReplaceDocId(doc.id);
                              setUploadQueue([]);
                              setUploadModalOpen(true);
                            }}
                            className="rounded border border-slate-200 px-2 py-1 text-[11px] hover:bg-slate-100"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMoveDoc(doc);
                              setMoveTargetFolderId(doc.folderId ? String(doc.folderId) : "");
                            }}
                            className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-100"
                            title="Move to Folder"
                          >
                            <FolderInput className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" onClick={() => void deleteDoc(doc)} className="rounded border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50" title="Delete">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Folder Dialog */}
      <Dialog open={folderModalOpen} onOpenChange={setFolderModalOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={submitFolder} className="space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">{editingFolder ? "Update / Move Folder" : "Create New Salary Folder"}</h3>
            <div>
              <label className="font-semibold">Folder Name</label>
              <Input value={fName} onChange={(e) => setFName(e.target.value)} placeholder="e.g. November 2026 Salary" required className="mt-1 h-9 text-xs" />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="font-semibold">Purpose</label>
                <Select value={fPurpose} onChange={(e) => setFPurpose(e.target.value)} className="mt-1 h-9 text-xs">
                  <option value="MONTHLY_SALARY">Monthly Salary</option>
                  <option value="FINANCIAL_YEAR">Financial Year</option>
                  <option value="EMPLOYEE">Individual Employee</option>
                  <option value="REVISION">Salary Revision Documents</option>
                  <option value="JOINING">Employee Joining Documents</option>
                  <option value="ANNUAL_STATEMENTS">Annual Salary Statements</option>
                  <option value="BONUS">Bonus &amp; Incentive Records</option>
                  <option value="CUSTOM">Custom Folder</option>
                </Select>
              </div>
              <div>
                <label className="font-semibold">Parent Folder</label>
                <Select value={fParentId} onChange={(e) => setFParentId(e.target.value)} className="mt-1 h-9 text-xs">
                  <option value="">Root (Salary Documentation)</option>
                  {allFolders
                    .filter((f) => f.id !== editingFolder?.id)
                    .map((f) => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                </Select>
              </div>
              <div>
                <label className="font-semibold">Month (Optional)</label>
                <Input type="month" value={fMonth} onChange={(e) => setFMonth(e.target.value)} className="mt-1 h-9 text-xs" />
              </div>
              <div>
                <label className="font-semibold">Financial Year</label>
                <Input value={fFy} onChange={(e) => setFFy(e.target.value)} placeholder="2026-27" className="mt-1 h-9 text-xs" />
              </div>
              <div>
                <label className="font-semibold">Location (Optional)</label>
                <Select value={fLoc} onChange={(e) => setFLoc(e.target.value)} className="mt-1 h-9 text-xs">
                  <option value="">All / None</option>
                  <option value="BEL">BEL</option>
                  <option value="DAV">DAV</option>
                  <option value="SHI">SHI</option>
                  <option value="HQ">HQ</option>
                </Select>
              </div>
              {!editingFolder && (
                <div>
                  <label className="font-semibold">Employee (Optional)</label>
                  <Select value={fEmpId} onChange={(e) => setFEmpId(e.target.value)} className="mt-1 h-9 text-xs">
                    <option value="">None</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>{e.employeeCode} — {e.fullName}</option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setFolderModalOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={savingFolder}>{savingFolder ? "Saving..." : "Save Folder"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Multi-File Upload & Auto-Employee Mapping Dialog */}
      <Dialog open={uploadModalOpen} onOpenChange={setUploadModalOpen}>
        <DialogContent className="max-w-2xl">
          <form onSubmit={submitDocuments} className="space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">
              {replaceDocId ? "Replace Document (Creates New Version)" : "Add Documents & Auto-Identify Employees"}
            </h3>

            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (e.dataTransfer.files?.length) void handleFilesSelected(e.dataTransfer.files);
              }}
              className={cn(
                "rounded-xl border-2 border-dashed p-5 text-center transition-colors",
                dragging ? "border-brand-600 bg-brand-50" : "border-slate-300 bg-slate-50",
              )}
            >
              <Upload className="mx-auto mb-1.5 h-6 w-6 text-slate-400" />
              <p className="font-medium text-slate-700">Drag &amp; drop PDF, Excel (XLS/XLSX), Word, or Images here</p>
              <input
                type="file"
                multiple={!replaceDocId}
                onChange={(e) => e.target.files && void handleFilesSelected(e.target.files)}
                className="mt-2 text-xs"
              />
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              <div>
                <label className="font-semibold">Salary Month</label>
                <Input type="month" value={uMonth} onChange={(e) => setUMonth(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">Financial Year</label>
                <Input value={uFy} onChange={(e) => setUFy(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-semibold">Description</label>
                <Input value={uDesc} onChange={(e) => setUDesc(e.target.value)} placeholder="Optional notes" className="mt-1 h-8 text-xs" />
              </div>
            </div>

            {uploadQueue.length > 0 && (
              <div className="max-h-60 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-2">
                {uploadQueue.map((item, idx) => (
                  <div key={`${item.file.name}-${idx}`} className="grid gap-2 rounded border border-slate-100 bg-white p-2 sm:grid-cols-12 items-center">
                    <div className="sm:col-span-4">
                      <Input
                        value={item.title}
                        onChange={(e) =>
                          setUploadQueue((prev) => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))
                        }
                        className="h-8 text-xs"
                      />
                      <div className={cn(
                        "mt-0.5 text-[10px] font-medium",
                        item.matchStatus === "MATCHED" ? "text-emerald-700" : item.matchStatus === "AMBIGUOUS" ? "text-amber-700" : "text-rose-700",
                      )}>
                        {item.matchNote}
                      </div>
                    </div>
                    <div className="sm:col-span-5">
                      <Select
                        value={item.employeeId}
                        onChange={(e) =>
                          setUploadQueue((prev) => prev.map((x, i) => (i === idx ? { ...x, employeeId: e.target.value } : x)))
                        }
                        className="h-8 text-xs"
                        required
                      >
                        <option value="">-- Select Employee --</option>
                        {employees.map((e) => (
                          <option key={e.id} value={e.id}>{e.employeeCode} — {e.fullName} ({e.locationCode || "HQ"})</option>
                        ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-3 flex items-center gap-1">
                      <Select
                        value={item.docType}
                        onChange={(e) =>
                          setUploadQueue((prev) => prev.map((x, i) => (i === idx ? { ...x, docType: e.target.value } : x)))
                        }
                        className="h-8 text-xs"
                      >
                        <option value="SALARY_SLIP">Salary Slip</option>
                        <option value="SALARY_STATEMENT">Statement</option>
                        <option value="REVISION_LETTER">Revision</option>
                        <option value="SUPPORTING_DOC">Supporting</option>
                      </Select>
                      <button
                        type="button"
                        onClick={() => setUploadQueue((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded p-1 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {uploading && (
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div className="h-full bg-brand-600 transition-all" style={{ width: `${uploadProgress}%` }} />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setUploadModalOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={uploading || uploadQueue.length === 0}>
                {uploading ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Saving...</> : "Save Documents"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Preview Modal */}
      <Dialog open={Boolean(previewDoc)} onOpenChange={(o) => !o && setPreviewDoc(null)}>
        <DialogContent className="max-w-3xl">
          {previewDoc && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">{previewDoc.title} ({previewDoc.fileName})</h3>
                <a href={`/api/salary-docs/documents?id=${previewDoc.id}&download=1`} className="text-xs font-semibold text-brand-700 hover:underline">
                  Download
                </a>
              </div>
              {previewDoc.mimeType.startsWith("image/") ? (
                <img src={`/api/salary-docs/documents?id=${previewDoc.id}`} alt={previewDoc.title} className="max-h-[70vh] mx-auto rounded border" />
              ) : previewDoc.mimeType === "application/pdf" ? (
                <iframe src={`/api/salary-docs/documents?id=${previewDoc.id}`} className="h-[70vh] w-full rounded border" title={previewDoc.title} />
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
                  Inline preview is available for PDF and images. Use Download above to open {previewDoc.fileName}.
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Version History Modal */}
      <Dialog open={Boolean(versionsDoc)} onOpenChange={(o) => !o && setVersionsDoc(null)}>
        <DialogContent className="max-w-lg">
          <div className="space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900">Document Version History — {versionsDoc?.title}</h3>
            <div className="divide-y divide-slate-100 rounded border border-slate-200">
              {versionList.map((v) => (
                <div key={v.id} className="flex items-center justify-between px-3 py-2">
                  <div>
                    <span className="font-mono font-bold">v{v.version}</span> · {v.fileName}
                    <div className="text-[11px] text-slate-500">{new Date(v.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</div>
                  </div>
                  <a href={`/api/salary-docs/documents?id=${v.id}&download=1`} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-100">
                    Download
                  </a>
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Move Document Modal */}
      <Dialog open={Boolean(moveDoc)} onOpenChange={(o) => !o && setMoveDoc(null)}>
        <DialogContent className="max-w-sm">
          <form onSubmit={submitMoveDoc} className="space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900">Move Document — {moveDoc?.title}</h3>
            <Select value={moveTargetFolderId} onChange={(e) => setMoveTargetFolderId(e.target.value)} className="h-9 text-xs">
              <option value="">Root (Salary Documentation)</option>
              {allFolders.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </Select>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setMoveDoc(null)}>Cancel</Button>
              <Button type="submit" size="sm">Move <ArrowRight className="ml-1 h-3.5 w-3.5" /></Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
