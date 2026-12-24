"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowRightLeft,
  Building2,
  ChevronRight,
  Download,
  FileSpreadsheet,
  History,
  Layers,
  Network,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { BulkDeleteDialog } from "@/components/ui/bulk-delete-dialog";
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ComboSelect } from "@/components/ui/combo-select";
import { useI18n } from "@/components/i18n/i18n-provider";
import { localizedName } from "@/lib/i18n/dictionary";
import { cn } from "@/lib/utils";
import { SectionIdCardExportButton } from "./section-id-card-export";
import { OrgImportHistoryDialog, OrgImportWizard } from "./org-import-wizard";

type Subsection = { id: number; name: string; nameKn: string | null; sectionId: number; isActive: boolean; employeeCount: number };
type Section = {
  id: number;
  name: string;
  nameKn: string | null;
  departmentId: number | null;
  isActive: boolean;
  employeeCount: number;
  subsections: Subsection[];
};
type Department = {
  id: number;
  name: string;
  nameKn: string | null;
  storeId: number | null;
  floorId: number | null;
  isActive: boolean;
  sortOrder: number;
  employeeCount: number;
  sectionCount: number;
  sections: Section[];
};
type Floor = { id: number; name: string; locationId: number; isActive: boolean; employeeCount: number };
type Store = { id: number; name: string; nameKn: string | null; code: string; isActive: boolean; isStore: boolean };
type Hierarchy = { stores: Store[]; floors: Floor[]; departments: Department[]; unassignedSections?: Section[] };

type Entity = "departments" | "sections" | "subsections" | "floors";

type Editor = {
  entity: Entity;
  id?: number;
  name: string;
  nameKn: string;
  code: string;
  storeId: string;
  floorId: string;
  locationId: string;
  departmentId: string;
  sectionId: string;
  sortOrder: string;
  isActive: boolean;
};

type EmployeeRow = { id: number; fullName: string; employeeCode: string; department?: { name: string } | null; location?: { name: string } | null };

const ENTITY_LABEL: Record<Entity, string> = {
  departments: "department",
  sections: "section",
  subsections: "subsection",
  floors: "floor",
};

function emptyEditor(entity: Entity, parents: Partial<Editor> = {}): Editor {
  return {
    entity,
    name: "",
    nameKn: "",
    code: "",
    storeId: "",
    floorId: "",
    locationId: "",
    departmentId: "",
    sectionId: "",
    sortOrder: "0",
    isActive: true,
    ...parents,
  };
}

function toPayload(editor: Editor) {
  const base: Record<string, unknown> = {
    name: editor.name,
    nameKn: editor.nameKn || undefined,
    isActive: editor.isActive,
    sortOrder: Number(editor.sortOrder || 0),
  };
  if (editor.id) base.id = editor.id;
  if (editor.entity === "departments") {
    base.code = editor.code || undefined;
    if (editor.storeId) base.storeId = Number(editor.storeId);
    if (editor.floorId) base.floorId = Number(editor.floorId);
  }
  if (editor.entity === "sections" && editor.departmentId) base.departmentId = Number(editor.departmentId);
  if (editor.entity === "subsections" && editor.sectionId) base.sectionId = Number(editor.sectionId);
  if (editor.entity === "floors" && editor.locationId) base.locationId = Number(editor.locationId);
  return base;
}

function recordToEditor(entity: Entity, record: Record<string, unknown>): Editor {
  return {
    entity,
    id: Number(record.id),
    name: String(record.name ?? ""),
    nameKn: record.nameKn ? String(record.nameKn) : "",
    code: record.code ? String(record.code) : "",
    storeId: record.storeId ? String(record.storeId) : "",
    floorId: record.floorId ? String(record.floorId) : "",
    locationId: record.locationId ? String(record.locationId) : "",
    departmentId: record.departmentId ? String(record.departmentId) : "",
    sectionId: record.sectionId ? String(record.sectionId) : "",
    sortOrder: String(record.sortOrder ?? 0),
    isActive: record.isActive !== false,
  };
}

export function OrgManager({
  initialHierarchy,
  canManage,
  canTransfer,
  canDelete = false,
}: {
  initialHierarchy: Hierarchy;
  canManage: boolean;
  canTransfer: boolean;
  canDelete?: boolean;
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [hierarchy, setHierarchy] = useState<Hierarchy>(initialHierarchy);
  const [search, setSearch] = useState("");
  const [storeFilter, setStoreFilter] = useState("");
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<number | null>(
    initialHierarchy.departments[0]?.id ?? null,
  );
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ entity: Entity; record: Record<string, unknown> } | null>(null);
  const [selectedSectionIds, setSelectedSectionIds] = useState<number[]>([]);
  const [bulkDeleteSectionsOpen, setBulkDeleteSectionsOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferEmployee, setTransferEmployee] = useState<EmployeeRow | null>(null);
  const [employeeQuery, setEmployeeQuery] = useState("");
  const [employeeResults, setEmployeeResults] = useState<EmployeeRow[]>([]);
  const [searchingEmployees, setSearchingEmployees] = useState(false);
  const [transferTarget, setTransferTarget] = useState({ storeId: "", floorId: "", departmentId: "", sectionId: "", subsectionId: "", reason: "" });
  const [transferring, setTransferring] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/org/hierarchy?includeInactive=1", { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const data = (await response.json()) as Hierarchy;
    setHierarchy(data);
    const validSectionIds = new Set([
      ...data.departments.flatMap((d) => d.sections.map((s) => s.id)),
      ...(data.unassignedSections ?? []).map((s) => s.id),
    ]);
    setSelectedSectionIds((prev) => prev.filter((id) => validSectionIds.has(id)));
    router.refresh();
  }, [router]);

  const allSectionsList = useMemo(
    () => [
      ...hierarchy.departments.flatMap((d) => d.sections),
      ...(hierarchy.unassignedSections ?? []),
    ],
    [hierarchy.departments, hierarchy.unassignedSections],
  );

  const filteredRetailSections = useMemo(
    () =>
      (hierarchy.unassignedSections ?? []).filter(
        (section) => !search.trim() || section.name.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    [hierarchy.unassignedSections, search],
  );

  function toggleSectionSelection(id: number) {
    setSelectedSectionIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectRetailSections() {
    const ids = filteredRetailSections.map((s) => s.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedSectionIds.includes(id));
    if (allSelected) {
      const idSet = new Set(ids);
      setSelectedSectionIds((prev) => prev.filter((id) => !idSet.has(id)));
    } else {
      setSelectedSectionIds((prev) => [...new Set([...prev, ...ids])]);
    }
  }

  const departments = useMemo(() => {
    const term = search.trim().toLowerCase();
    return hierarchy.departments.filter((department) => {
      if (storeFilter && department.storeId && String(department.storeId) !== storeFilter) return false;
      if (!term) return true;
      if (department.name.toLowerCase().includes(term) || (department.nameKn ?? "").toLowerCase().includes(term)) return true;
      return department.sections.some(
        (section) =>
          section.name.toLowerCase().includes(term) ||
          section.subsections.some((subsection) => subsection.name.toLowerCase().includes(term)),
      );
    });
  }, [hierarchy.departments, search, storeFilter]);

  const selected = hierarchy.departments.find((department) => department.id === selectedDepartmentId) ?? departments[0] ?? null;

  const storeLabel = (id: number | null) => {
    const store = hierarchy.stores.find((item) => item.id === id);
    return store ? localizedName(store, locale) : t("org.global");
  };

  async function saveEditor() {
    if (!editor) return;
    if (editor.name.trim().length < 2) {
      toast.error("Enter a name with at least 2 characters");
      return;
    }
    if (editor.entity === "subsections" && !editor.sectionId) {
      toast.error(t("org.parentSection") + " — " + t("common.required"));
      return;
    }
    if (editor.entity === "floors" && !editor.locationId) {
      toast.error(t("org.store") + " — " + t("common.required"));
      return;
    }

    setSaving(true);
    const response = await fetch(`/api/org/${editor.entity}`, {
      method: editor.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify(toPayload(editor)),
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setSaving(false);
    if (!response || !response.ok) {
      toast.error(data?.error ?? "Could not save the record");
      return;
    }
    toast.success(editor.id ? "Record updated" : "Record created");
    setEditor(null);
    await refresh();
  }

  async function toggleActive(entity: Entity, record: Record<string, unknown>) {
    const payload = toPayload(recordToEditor(entity, { ...record, isActive: record.isActive !== false ? false : true }));
    const response = await fetch(`/api/org/${entity}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    if (!response || !response.ok) {
      toast.error(data?.error ?? "Could not update the record");
      return;
    }
    toast.success(record.isActive ? "Record deactivated" : "Record activated");
    await refresh();
  }

  useEffect(() => {
    if (!transferOpen) return;
    const term = employeeQuery.trim();
    if (term.length < 2) {
      setEmployeeResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchingEmployees(true);
      try {
        const response = await fetch(`/api/employees?q=${encodeURIComponent(term)}&pageSize=8`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));
        setEmployeeResults(Array.isArray(data.rows) ? data.rows : []);
      } catch {
        /* ignored — the request is aborted while typing */
      } finally {
        setSearchingEmployees(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [employeeQuery, transferOpen]);

  async function submitTransfer() {
    if (!transferEmployee) {
      toast.error("Select an employee");
      return;
    }
    const payload: Record<string, unknown> = {};
    for (const key of ["storeId", "floorId", "departmentId", "sectionId", "subsectionId"] as const) {
      const value = transferTarget[key];
      if (value) payload[key] = Number(value);
    }
    if (transferTarget.reason.trim()) payload.reason = transferTarget.reason.trim();
    if (Object.keys(payload).length === 0 || (Object.keys(payload).length === 1 && payload.reason)) {
      toast.error("Select the new assignment");
      return;
    }
    setTransferring(true);
    const response = await fetch(`/api/employees/${transferEmployee.id}/transfer`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setTransferring(false);
    if (!response || !response.ok) {
      toast.error(data?.error ?? "Could not transfer the employee");
      return;
    }
    toast.success(`Transferred: ${data.fromPath} → ${data.toPath}`);
    setTransferOpen(false);
    setTransferEmployee(null);
    setEmployeeQuery("");
    setTransferTarget({ storeId: "", floorId: "", departmentId: "", sectionId: "", subsectionId: "", reason: "" });
    await refresh();
  }

  const transferStore = transferTarget.storeId ? Number(transferTarget.storeId) : null;
  const transferDepartment = transferTarget.departmentId ? Number(transferTarget.departmentId) : null;
  const transferSection = transferTarget.sectionId ? Number(transferTarget.sectionId) : null;

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("org.search")}
              className="pl-9"
              aria-label={t("org.search")}
            />
          </div>
          <Select value={storeFilter} onChange={(event) => setStoreFilter(event.target.value)} className="w-auto" aria-label={t("org.store")}>
            <option value="">{t("common.all")} — {t("org.store")}</option>
            {hierarchy.stores.map((store) => (
              <option key={store.id} value={store.id}>{localizedName(store, locale)}</option>
            ))}
          </Select>
          {canManage ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" /> Import CSV / Excel
              </Button>
              <Button size="sm" variant="outline" onClick={() => window.location.assign("/api/org/import?export=xlsx")}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
              </Button>
              <Button size="sm" variant="outline" onClick={() => window.location.assign("/api/org/import?export=csv")}>
                <Download className="h-3.5 w-3.5" /> Export CSV
              </Button>
              <Button size="sm" variant="outline" onClick={() => window.location.assign("/api/org/import?template=1")}>
                <Download className="h-3.5 w-3.5" /> Template
              </Button>
              <SectionIdCardExportButton size="sm" variant="outline" />
              <Button size="sm" variant="outline" onClick={() => setHistoryOpen(true)}>
                <History className="h-4 w-4" /> Import History
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditor(emptyEditor("floors", { locationId: storeFilter }))}>
                <Layers className="h-4 w-4" /> {t("org.addFloor")}
              </Button>
              <Button size="sm" onClick={() => setEditor(emptyEditor("departments", { storeId: storeFilter }))}>
                <Plus className="h-4 w-4" /> {t("org.addDepartment")}
              </Button>
            </>
          ) : null}
        </div>

        <div className="grid gap-0 lg:grid-cols-[320px_1fr]">
          <div className="border-b border-slate-200 lg:border-b-0 lg:border-r">
            <div className="max-h-[560px] overflow-y-auto">
              {departments.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-slate-500">{t("org.noMatch")}</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {departments.map((department) => (
                    <li key={department.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedDepartmentId(department.id)}
                        className={cn(
                          "flex w-full items-start gap-2 px-4 py-3 text-left transition",
                          selected?.id === department.id ? "bg-brand-50" : "hover:bg-slate-50",
                        )}
                      >
                        <Network className={cn("mt-0.5 h-4 w-4 shrink-0", selected?.id === department.id ? "text-brand-700" : "text-slate-400")} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-slate-800">{localizedName(department, locale)}</span>
                            {!department.isActive ? <Badge tone="slate">{t("common.inactive")}</Badge> : null}
                            <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-slate-300" />
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-slate-500">
                            {department.sectionCount} {t("common.sections")} · {department.employeeCount} {t("common.employees")}
                            {department.storeId ? ` · ${storeLabel(department.storeId)}` : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="min-w-0 p-4 sm:p-5">
            {!selected ? (
              <p className="py-8 text-center text-sm text-slate-500">{t("org.selectDepartment")}</p>
            ) : (
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-slate-900">{localizedName(selected, locale)}</h2>
                      <Badge tone={selected.isActive ? "green" : "slate"}>
                        {selected.isActive ? t("common.active") : t("common.inactive")}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {storeLabel(selected.storeId)}
                      {selected.floorId ? ` · ${hierarchy.floors.find((floor) => floor.id === selected.floorId)?.name ?? ""}` : ""}
                      {selected.nameKn ? ` · ${selected.nameKn}` : ""}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {selected.employeeCount} {t("common.employees")} · {selected.sections.length} {t("common.sections")}
                    </p>
                  </div>
                  {canManage ? (
                    <div className="flex flex-wrap gap-1">
                      {canDelete && selectedSectionIds.length > 0 ? (
                        <Button size="sm" variant="danger" onClick={() => setBulkDeleteSectionsOpen(true)}>
                          <Trash2 className="h-3.5 w-3.5" /> Delete Selected ({selectedSectionIds.length})
                        </Button>
                      ) : null}
                      <Button size="sm" variant="outline" onClick={() => setEditor(emptyEditor("sections", { departmentId: String(selected.id), storeId: selected.storeId ? String(selected.storeId) : "" }))}>
                        <Plus className="h-3.5 w-3.5" /> {t("org.addSection")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditor(recordToEditor("departments", selected as unknown as Record<string, unknown>))}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => toggleActive("departments", selected as unknown as Record<string, unknown>)}>
                        {selected.isActive ? t("action.deactivate") : t("action.activate")}
                      </Button>
                      {canDelete ? (
                      <Button size="sm" variant="ghost" onClick={() => setDeleteTarget({ entity: "departments", record: selected as unknown as Record<string, unknown> })}>
                        <Trash2 className="h-3.5 w-3.5 text-red-600" />
                      </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 space-y-3">
                  {selected.sections.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
                      {t("org.selectDepartment")}
                    </p>
                  ) : (
                    selected.sections.map((section) => (
                      <div key={section.id} className="rounded-lg border border-slate-200">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-3 py-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {canDelete ? (
                              <input
                                type="checkbox"
                                aria-label={`Select section ${section.name}`}
                                checked={selectedSectionIds.includes(section.id)}
                                onChange={() => toggleSectionSelection(section.id)}
                                className="h-4 w-4 rounded border-slate-300 text-brand-700"
                              />
                            ) : null}
                            <span className="text-sm font-semibold text-slate-800">{section.name}</span>
                            {!section.isActive ? <Badge tone="slate">{t("common.inactive")}</Badge> : null}
                            <span className="text-xs text-slate-500">
                              {section.employeeCount} {t("common.employees")} · {section.subsections.length}
                            </span>
                          </div>
                          {canManage ? (
                            <div className="flex items-center gap-1">
                              <Button size="sm" variant="ghost" onClick={() => setEditor(emptyEditor("subsections", { sectionId: String(section.id), departmentId: String(selected.id) }))}>
                                <Plus className="h-3.5 w-3.5" /> {t("org.addSubsection")}
                              </Button>
                              <SectionIdCardExportButton
                                size="sm"
                                variant="ghost"
                                label="ID Card Details"
                                preselectedSectionId={section.id}
                              />
                              <Button size="sm" variant="ghost" onClick={() => setEditor(recordToEditor("sections", section as unknown as Record<string, unknown>))}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => toggleActive("sections", section as unknown as Record<string, unknown>)}>
                                {section.isActive ? t("action.deactivate") : t("action.activate")}
                              </Button>
                              {canDelete ? (
                              <Button size="sm" variant="ghost" onClick={() => setDeleteTarget({ entity: "sections", record: section as unknown as Record<string, unknown> })}>
                                <Trash2 className="h-3.5 w-3.5 text-red-600" />
                              </Button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                        <ul className="divide-y divide-slate-100">
                          {section.subsections.length === 0 ? (
                            <li className="px-3 py-2 text-xs text-slate-500">No subsections</li>
                          ) : (
                            section.subsections.map((subsection) => (
                              <li key={subsection.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm text-slate-700">{subsection.name}</span>
                                  {!subsection.isActive ? <Badge tone="slate">{t("common.inactive")}</Badge> : null}
                                  <span className="text-xs text-slate-500">{subsection.employeeCount}</span>
                                </div>
                                {canManage ? (
                                  <div className="flex items-center gap-1">
                                    <Button size="sm" variant="ghost" onClick={() => setEditor(recordToEditor("subsections", subsection as unknown as Record<string, unknown>))}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button size="sm" variant="ghost" onClick={() => toggleActive("subsections", subsection as unknown as Record<string, unknown>)}>
                                      {subsection.isActive ? t("action.deactivate") : t("action.activate")}
                                    </Button>
                                    {canDelete ? (
                                    <Button size="sm" variant="ghost" onClick={() => setDeleteTarget({ entity: "subsections", record: subsection as unknown as Record<string, unknown> })}>
                                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                                    </Button>
                                    ) : null}
                                  </div>
                                ) : null}
                              </li>
                            ))
                          )}
                        </ul>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t("registration.floor")}
            description={t("org.subtitle")}
            action={
              canManage ? (
                <Button size="sm" variant="outline" onClick={() => setEditor(emptyEditor("floors", { locationId: storeFilter }))}>
                  <Plus className="h-4 w-4" /> {t("org.addFloor")}
                </Button>
              ) : null
            }
          />
          <ul className="divide-y divide-slate-100">
            {hierarchy.floors.length === 0 ? (
              <li className="px-4 py-6 text-center text-sm text-slate-500">No floors configured.</li>
            ) : (
              hierarchy.floors.map((floor) => {
                const store = hierarchy.stores.find((item) => item.id === floor.locationId);
                return (
                  <li key={floor.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <div>
                      <p className="text-sm font-medium text-slate-800">{floor.name}</p>
                      <p className="text-xs text-slate-500">{store ? localizedName(store, locale) : "—"} · {floor.employeeCount} {t("common.employees")}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      {!floor.isActive ? <Badge tone="slate">{t("common.inactive")}</Badge> : null}
                      {canManage ? (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setEditor(recordToEditor("floors", floor as unknown as Record<string, unknown>))}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => toggleActive("floors", floor as unknown as Record<string, unknown>)}>
                            {floor.isActive ? t("action.deactivate") : t("action.activate")}
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </Card>

        <Card>
          <CardHeader
            title={t("org.transferTitle")}
            description="Move an employee between departments or sections. Every transfer is recorded in the assignment history."
            action={
              canTransfer ? (
                <Button size="sm" onClick={() => setTransferOpen(true)}>
                  <ArrowRightLeft className="h-4 w-4" /> {t("action.transfer")}
                </Button>
              ) : null
            }
          />
          <div className="space-y-2 px-4 py-4 text-sm text-slate-600">
            <p className="flex items-start gap-2">
              <Building2 className="mt-0.5 h-4 w-4 text-slate-400" />
              Organisational assignment never grants system permissions. Access is controlled separately by role-based permissions.
            </p>
            <p className="flex items-start gap-2">
              <Layers className="mt-0.5 h-4 w-4 text-slate-400" />
              Departments that do not need subsections can be used without selecting one.
            </p>
          </div>
        </Card>
      </div>

      {(hierarchy.unassignedSections ?? []).length > 0 ? (
        <Card>
          <CardHeader
            title="Retail & Store Floor Sections"
            description="All configured retail sections across stores (available in registration, employee edit, and section ID card exports)."
            action={
              <div className="flex flex-wrap items-center gap-2">
                {canDelete && filteredRetailSections.length > 0 ? (
                  <Button size="sm" variant="outline" onClick={toggleSelectRetailSections}>
                    {filteredRetailSections.every((s) => selectedSectionIds.includes(s.id))
                      ? "Clear Selection"
                      : `Select All (${filteredRetailSections.length})`}
                  </Button>
                ) : null}
                {canDelete && selectedSectionIds.length > 0 ? (
                  <Button size="sm" variant="danger" onClick={() => setBulkDeleteSectionsOpen(true)}>
                    <Trash2 className="h-4 w-4" /> Delete Selected ({selectedSectionIds.length})
                  </Button>
                ) : null}
                {canManage ? (
                  <Button size="sm" variant="outline" onClick={() => setEditor(emptyEditor("sections"))}>
                    <Plus className="h-4 w-4" /> {t("org.addSection")}
                  </Button>
                ) : null}
              </div>
            }
          />
          <div className="grid gap-2.5 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredRetailSections.length === 0 ? (
              <p className="col-span-full py-6 text-center text-sm text-slate-500">{t("org.noMatch")}</p>
            ) : (
              filteredRetailSections.map((section) => (
                <div
                  key={section.id}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors",
                    selectedSectionIds.includes(section.id)
                      ? "border-rose-300 bg-rose-50/50"
                      : "border-slate-200 bg-slate-50/60",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {canDelete ? (
                      <input
                        type="checkbox"
                        aria-label={`Select section ${section.name}`}
                        checked={selectedSectionIds.includes(section.id)}
                        onChange={() => toggleSectionSelection(section.id)}
                        className="h-4 w-4 shrink-0 rounded border-slate-300 text-brand-700"
                      />
                    ) : null}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">{section.name}</p>
                      <p className="text-xs text-slate-500">
                        {section.employeeCount} {t("common.employees")}
                        {!section.isActive ? ` · ${t("common.inactive")}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <SectionIdCardExportButton
                      size="sm"
                      variant="ghost"
                      label="Export"
                      preselectedSectionId={section.id}
                    />
                    {canManage ? (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setEditor(recordToEditor("sections", section as unknown as Record<string, unknown>))}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {canDelete ? (
                          <Button size="sm" variant="ghost" onClick={() => setDeleteTarget({ entity: "sections", record: section as unknown as Record<string, unknown> })}>
                            <Trash2 className="h-3.5 w-3.5 text-red-600" />
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      ) : null}

      <Dialog open={!!editor} onOpenChange={(open) => !open && setEditor(null)}>
        <DialogContent
          title={`${editor?.id ? t("action.edit") : t("action.add")} ${editor ? ENTITY_LABEL[editor.entity] : ""}`}
          description="Changes are written to the database and recorded in the audit log."
        >
          {editor ? (
            <div className="space-y-4">
              <Field label={`${t("common.name")} (English)`} required>
                <Input value={editor.name} onChange={(event) => setEditor({ ...editor, name: event.target.value })} />
              </Field>
              {editor.entity !== "floors" ? (
                <Field label={t("org.nameKn")}>
                  <Input value={editor.nameKn} onChange={(event) => setEditor({ ...editor, nameKn: event.target.value })} className="font-kannada" />
                </Field>
              ) : null}

              {editor.entity === "departments" ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={t("org.store")}>
                      <ComboSelect
                        value={editor.storeId}
                        onChange={(value) => setEditor({ ...editor, storeId: value, floorId: "" })}
                        options={hierarchy.stores.map((store) => ({ value: String(store.id), label: localizedName(store, locale), hint: store.code }))}
                        emptyLabel={t("org.global")}
                        placeholder={t("org.global")}
                      />
                    </Field>
                    <Field label={t("org.floor")}>
                      <ComboSelect
                        value={editor.floorId}
                        onChange={(value) => setEditor({ ...editor, floorId: value })}
                        options={hierarchy.floors
                          .filter((floor) => !editor.storeId || floor.locationId === Number(editor.storeId))
                          .map((floor) => ({ value: String(floor.id), label: floor.name }))}
                        emptyLabel={t("org.floor")}
                        placeholder={t("org.floor")}
                      />
                    </Field>
                  </div>
                  <Field label={t("org.code")} hint="Optional short code, e.g. SAREE">
                    <Input value={editor.code} onChange={(event) => setEditor({ ...editor, code: event.target.value.toUpperCase() })} />
                  </Field>
                </>
              ) : null}

              {editor.entity === "sections" ? (
                <Field label={t("org.parentDepartment")} hint="Leave blank for a standalone retail section available across departments">
                  <ComboSelect
                    value={editor.departmentId}
                    onChange={(value) => setEditor({ ...editor, departmentId: value })}
                    options={hierarchy.departments.map((department) => ({ value: String(department.id), label: localizedName(department, locale) }))}
                    emptyLabel="Standalone (No Department)"
                    placeholder="Standalone (No Department)"
                  />
                </Field>
              ) : null}

              {editor.entity === "subsections" ? (
                <Field label={t("org.parentSection")} required>
                  <ComboSelect
                    value={editor.sectionId}
                    onChange={(value) => setEditor({ ...editor, sectionId: value })}
                    options={[
                      ...hierarchy.departments.flatMap((department) =>
                        department.sections.map((section) => ({
                          value: String(section.id),
                          label: section.name,
                          hint: department.name,
                        })),
                      ),
                      ...(hierarchy.unassignedSections ?? []).map((section) => ({
                        value: String(section.id),
                        label: section.name,
                        hint: "Retail Section",
                      })),
                    ]}
                    placeholder={t("common.select")}
                  />
                </Field>
              ) : null}

              {editor.entity === "floors" ? (
                <Field label={t("org.store")} required>
                  <ComboSelect
                    value={editor.locationId}
                    onChange={(value) => setEditor({ ...editor, locationId: value })}
                    options={hierarchy.stores.map((store) => ({ value: String(store.id), label: localizedName(store, locale), hint: store.code }))}
                    placeholder={t("common.select")}
                  />
                </Field>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Sort order">
                  <Input type="number" min={0} max={999} value={editor.sortOrder} onChange={(event) => setEditor({ ...editor, sortOrder: event.target.value })} />
                </Field>
                <label className="flex items-end gap-2 pb-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 text-brand-700"
                    checked={editor.isActive}
                    onChange={(event) => setEditor({ ...editor, isActive: event.target.checked })}
                  />
                  {t("common.active")}
                </label>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <Button variant="outline" onClick={() => setEditor(null)}>{t("action.cancel")}</Button>
                <Button onClick={saveEditor} loading={saving}>{t("action.save")}</Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        recordType={{ departments: "Department", sections: "Section", subsections: "Subsection", floors: "Floor" }[deleteTarget?.entity ?? "departments"] ?? "Record"}
        recordName={String(deleteTarget?.record.name ?? "")}
        recordId={String(deleteTarget?.record.code ?? deleteTarget?.record.id ?? "")}
        endpoint={`/api/org/${deleteTarget?.entity ?? "departments"}?id=${String(deleteTarget?.record.id ?? 0)}`}
        consequences={[t("org.inUse")]}
        onDeleted={() => {
          setDeleteTarget(null);
          void refresh();
        }}
      />

      <BulkDeleteDialog
        open={bulkDeleteSectionsOpen}
        onOpenChange={setBulkDeleteSectionsOpen}
        title={`Delete ${selectedSectionIds.length} selected section(s)?`}
        description="Unused selected sections and their empty subsections will be permanently deleted. Sections currently assigned to employees, registrations, or transfer history will be safely skipped."
        items={allSectionsList
          .filter((s) => selectedSectionIds.includes(s.id))
          .map((s) => ({
            id: s.id,
            label: s.name,
            sublabel: `${s.employeeCount} emp`,
          }))}
        endpoint="/api/org/bulk-delete"
        extraPayload={{ entity: "sections" }}
        consequences={[
          "Unused sections and their subsections are permanently removed.",
          "Any section currently referenced by employees or registrations is skipped without data loss.",
        ]}
        onCompleted={() => {
          setSelectedSectionIds([]);
          void refresh();
        }}
      />

      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent title={t("org.transferTitle")} description="Select an employee and the new organisational assignment." className="max-w-2xl">
          <div className="space-y-4">
            <Field label={`${t("common.employee")} (${t("action.search")})`} required>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={employeeQuery}
                  onChange={(event) => {
                    setEmployeeQuery(event.target.value);
                    setTransferEmployee(null);
                  }}
                  placeholder="Search by name or employee ID"
                  className="pl-9"
                />
              </div>
            </Field>

            {transferEmployee ? (
              <div className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
                {transferEmployee.fullName} · <span className="font-mono">{transferEmployee.employeeCode}</span>
                <button type="button" className="ml-2 text-xs underline" onClick={() => setTransferEmployee(null)}>
                  change
                </button>
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200">
                {searchingEmployees ? (
                  <p className="px-3 py-2 text-sm text-slate-500">{t("common.loading")}</p>
                ) : employeeQuery.trim().length < 2 ? (
                  <p className="px-3 py-2 text-sm text-slate-500">Type at least 2 characters to search.</p>
                ) : employeeResults.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-slate-500">{t("common.noResults")}</p>
                ) : (
                  employeeResults.map((employee) => (
                    <button
                      key={employee.id}
                      type="button"
                      onClick={() => setTransferEmployee(employee)}
                      className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 hover:bg-slate-50"
                    >
                      <span className="font-medium text-slate-800">{employee.fullName}</span>
                      <span className="text-xs text-slate-500">{employee.employeeCode}</span>
                    </button>
                  ))
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("registration.store")}>
                <ComboSelect
                  value={transferTarget.storeId}
                  onChange={(value) => setTransferTarget({ ...transferTarget, storeId: value, floorId: "", departmentId: "", sectionId: "", subsectionId: "" })}
                  options={hierarchy.stores.map((store) => ({ value: String(store.id), label: localizedName(store, locale), hint: store.code }))}
                  emptyLabel={t("org.global")}
                  placeholder={t("common.select")}
                />
              </Field>
              <Field label={t("registration.floor")}>
                <ComboSelect
                  value={transferTarget.floorId}
                  onChange={(value) => setTransferTarget({ ...transferTarget, floorId: value })}
                  options={hierarchy.floors.filter((floor) => !transferStore || floor.locationId === transferStore).map((floor) => ({ value: String(floor.id), label: floor.name }))}
                  emptyLabel={t("common.select")}
                  placeholder={t("common.select")}
                />
              </Field>
              <Field label={t("registration.department")}>
                <ComboSelect
                  value={transferTarget.departmentId}
                  onChange={(value) => {
                    const department = hierarchy.departments.find((item) => String(item.id) === value);
                    setTransferTarget({
                      ...transferTarget,
                      departmentId: value,
                      sectionId: "",
                      subsectionId: "",
                      storeId: department?.storeId ? String(department.storeId) : transferTarget.storeId,
                      floorId: department?.floorId ? String(department.floorId) : transferTarget.floorId,
                    });
                  }}
                  options={hierarchy.departments
                    .filter((department) => department.isActive)
                    .filter((department) => !transferStore || !department.storeId || department.storeId === transferStore)
                    .map((department) => ({ value: String(department.id), label: localizedName(department, locale) }))}
                  emptyLabel={t("common.select")}
                  placeholder={t("common.select")}
                />
              </Field>
              <Field label={t("registration.sectionField")}>
                <ComboSelect
                  value={transferTarget.sectionId}
                  onChange={(value) => setTransferTarget({ ...transferTarget, sectionId: value, subsectionId: "" })}
                  options={[
                    ...(hierarchy.departments
                      .find((department) => department.id === transferDepartment)
                      ?.sections.filter((section) => section.isActive)
                      .map((section) => ({ value: String(section.id), label: section.name })) ?? []),
                    ...(hierarchy.unassignedSections ?? [])
                      .filter((section) => section.isActive)
                      .map((section) => ({ value: String(section.id), label: section.name })),
                  ]}
                  emptyLabel={t("common.select")}
                  placeholder={t("common.select")}
                />
              </Field>
              <Field label={t("registration.subsection")}>
                <ComboSelect
                  value={transferTarget.subsectionId}
                  onChange={(value) => setTransferTarget({ ...transferTarget, subsectionId: value })}
                  options={[
                    ...hierarchy.departments.flatMap((department) => department.sections),
                    ...(hierarchy.unassignedSections ?? []),
                  ]
                    .find((section) => section.id === transferSection)
                    ?.subsections.filter((subsection) => subsection.isActive)
                    .map((subsection) => ({ value: String(subsection.id), label: subsection.name })) ?? []}
                  emptyLabel={t("common.select")}
                  placeholder={transferSection ? t("common.select") : t("registration.sectionField")}
                  disabled={!transferSection}
                />
              </Field>
              <Field label={t("org.transferReason")}>
                <Input value={transferTarget.reason} onChange={(event) => setTransferTarget({ ...transferTarget, reason: event.target.value })} maxLength={255} />
              </Field>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <Button variant="outline" onClick={() => setTransferOpen(false)}>{t("action.cancel")}</Button>
              <Button onClick={submitTransfer} loading={transferring} disabled={!transferEmployee}>
                <ArrowRightLeft className="h-4 w-4" /> {t("action.transfer")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <OrgImportWizard open={importOpen} onOpenChange={setImportOpen} onCommitted={refresh} />
      <OrgImportHistoryDialog open={historyOpen} onOpenChange={setHistoryOpen} />
    </div>
  );
}
