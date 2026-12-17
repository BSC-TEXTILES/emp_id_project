"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  History,
  Search,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  ACTION_LABELS,
  ALL_GRANTS,
  MODULES,
  MODULE_GROUPS,
  grantKey,
  type Grant,
  type ModuleAction,
  type ModuleDef,
} from "@bsc/backend/lib/modules";
import { formatDateTime } from "@bsc/backend/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";

type MatrixCol = "view" | "create" | "edit" | "delete" | "export" | "approve";
const MATRIX_COLS: MatrixCol[] = ["view", "create", "edit", "delete", "export", "approve"];
const EXTRA_ACTIONS: ModuleAction[] = ["upload", "download", "print", "manage"];

type AuditRow = {
  id: number;
  action: string;
  actorName: string | null;
  details: string | null;
  createdAt: string;
};

type ScopePayload = {
  dataScope: "ALL" | "LOCATIONS" | "DEPARTMENTS" | "SELECTED" | "OWN";
  locationIds: number[];
  departmentIds: number[];
  employees: { id: number; employeeCode: string; fullName: string }[];
  linkedEmployee: { id: number; employeeCode: string; fullName: string } | null;
  options: {
    scopes: { value: string; label: string }[];
    locations: { id: number; code: string; name: string; isActive: boolean }[];
    departments: { id: number; name: string; storeId: number | null; isActive: boolean }[];
  };
};

export type ManageAccessUser = {
  id: number;
  name: string;
  email: string;
  role: { id: number; code: string; name: string };
  location: { id: number; name: string } | null;
  employee?: { id: number; employeeCode: string; fullName: string } | null;
};

const HEADERS = { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" };

export function ManageAccessModal({
  user,
  actor,
  open,
  onOpenChange,
}: {
  user: ManageAccessUser | null;
  actor: { id: number; roleCode: string; grants: Grant[] };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"modules" | "scope">("modules");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set(MODULE_GROUPS));

  // Module permissions state
  const [grants, setGrants] = useState<Grant[]>([]);
  const [baseline, setBaseline] = useState<Grant[]>([]);
  const [mode, setMode] = useState<"custom" | "defaults">("custom");
  const [history, setHistory] = useState<AuditRow[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmFullOpen, setConfirmFullOpen] = useState(false);

  // Store & floor access state
  const [scopeLoading, setScopeLoading] = useState(false);
  const [scopeSaving, setScopeSaving] = useState(false);
  const [scopeData, setScopeData] = useState<ScopePayload | null>(null);
  const [dataScope, setDataScope] = useState<ScopePayload["dataScope"]>("ALL");
  const [locationIds, setLocationIds] = useState<number[]>([]);
  const [departmentIds, setDepartmentIds] = useState<number[]>([]);
  const [linkedEmployeeId, setLinkedEmployeeId] = useState<number | null>(null);

  const isSuperActor = actor.roleCode === "SUPER_ADMIN";
  const targetIsSuper = user?.role.code === "SUPER_ADMIN";
  const locked = useMemo(
    () => (isSuperActor ? new Set<Grant>() : new Set(ALL_GRANTS.filter((g) => !actor.grants.includes(g)))),
    [isSuperActor, actor.grants],
  );
  const canGrantFull = isSuperActor || ALL_GRANTS.every((g) => actor.grants.includes(g));
  const hasFullAccess = ALL_GRANTS.every((g) => grants.includes(g));

  useEffect(() => {
    if (!open || !user) return;
    setTab("modules");
    setQuery("");
    setShowHistory(false);
    setLoading(true);
    fetch(`/api/users/${user.id}/access`, { headers: { "x-requested-with": "bsc-hrms" }, cache: "no-store" })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok) {
          toast.error(d.error ?? "Could not load user access");
          return;
        }
        const eff: Grant[] = Array.isArray(d.effective) ? d.effective : [];
        const base: Grant[] = Array.isArray(d.baseline) ? d.baseline : [];
        setGrants(eff);
        setBaseline(base);
        const sameAsBase = eff.length === base.length && eff.every((g) => base.includes(g));
        setMode(sameAsBase ? "defaults" : "custom");
        setHistory(Array.isArray(d.history) ? d.history : []);
      })
      .catch(() => toast.error("Could not load user access"))
      .finally(() => setLoading(false));

    setScopeLoading(true);
    fetch(`/api/users/${user.id}/data-scope`, { headers: { "x-requested-with": "bsc-hrms" }, cache: "no-store" })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok) return;
        setScopeData(d);
        setDataScope(d.dataScope ?? "ALL");
        setLocationIds(Array.isArray(d.locationIds) ? d.locationIds : []);
        setDepartmentIds(Array.isArray(d.departmentIds) ? d.departmentIds : []);
        setLinkedEmployeeId(d.linkedEmployee?.id ?? null);
      })
      .catch(() => undefined)
      .finally(() => setScopeLoading(false));
  }, [open, user]);

  const selectedSet = useMemo(() => new Set(grants), [grants]);
  const canAdd = (g: Grant) => !locked.has(g) || selectedSet.has(g);

  const q = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      MODULE_GROUPS.map((group) => ({
        group,
        modules: MODULES.filter(
          (m) =>
            m.group === group &&
            (!q || m.label.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || group.toLowerCase().includes(q)),
        ),
      })).filter((g) => g.modules.length > 0),
    [q],
  );

  const visibleGrants = useMemo(
    () => groups.flatMap((g) => g.modules.flatMap((m) => (Object.keys(m.actions) as ModuleAction[]).map((a) => grantKey(m.key, a)))),
    [groups],
  );

  const grantedModuleCount = useMemo(
    () => MODULES.filter((m) => (Object.keys(m.actions) as ModuleAction[]).some((a) => selectedSet.has(grantKey(m.key, a)))).length,
    [selectedSet],
  );

  function applyNextGrants(next: Set<Grant>) {
    setMode("custom");
    setGrants(ALL_GRANTS.filter((g) => next.has(g)));
  }

  /**
   * Dependency rule:
   * - Granting any non-view action on a module automatically enables `view` (if defined).
   * - Removing `view` on a module automatically removes all other actions on that module.
   */
  function toggleAction(mod: ModuleDef, action: ModuleAction) {
    if (targetIsSuper) return;
    const key = grantKey(mod.key, action);
    const next = new Set(selectedSet);
    const modActions = Object.keys(mod.actions) as ModuleAction[];

    if (next.has(key)) {
      if (action === "view") {
        for (const a of modActions) next.delete(grantKey(mod.key, a));
      } else {
        next.delete(key);
      }
    } else {
      if (canAdd(key)) next.add(key);
      if (action !== "view" && mod.actions.view) {
        const viewKey = grantKey(mod.key, "view");
        if (canAdd(viewKey)) next.add(viewKey);
      }
    }
    applyNextGrants(next);
  }

  function toggleModuleAll(mod: ModuleDef) {
    if (targetIsSuper) return;
    const modGrants = (Object.keys(mod.actions) as ModuleAction[]).map((a) => grantKey(mod.key, a));
    const allOn = modGrants.every((g) => selectedSet.has(g));
    const next = new Set(selectedSet);
    if (allOn) {
      for (const g of modGrants) next.delete(g);
    } else {
      for (const g of modGrants) if (canAdd(g)) next.add(g);
    }
    applyNextGrants(next);
  }

  function toggleColumn(col: MatrixCol, targetMods: ModuleDef[]) {
    if (targetIsSuper) return;
    const applicable = targetMods.filter((m) => Boolean(m.actions[col]));
    if (!applicable.length) return;
    const allOn = applicable.every((m) => selectedSet.has(grantKey(m.key, col)));
    const next = new Set(selectedSet);
    for (const m of applicable) {
      const k = grantKey(m.key, col);
      if (allOn) {
        if (col === "view") {
          for (const a of Object.keys(m.actions) as ModuleAction[]) next.delete(grantKey(m.key, a));
        } else {
          next.delete(k);
        }
      } else {
        if (canAdd(k)) next.add(k);
        if (col !== "view" && m.actions.view) {
          const vk = grantKey(m.key, "view");
          if (canAdd(vk)) next.add(vk);
        }
      }
    }
    applyNextGrants(next);
  }

  function selectAllVisible() {
    const next = new Set(selectedSet);
    for (const g of visibleGrants) if (canAdd(g)) next.add(g);
    applyNextGrants(next);
  }

  function deselectAllVisible() {
    const next = new Set(selectedSet);
    for (const g of visibleGrants) next.delete(g);
    applyNextGrants(next);
  }

  function viewOnlyAll() {
    const next = new Set<Grant>();
    for (const m of MODULES) {
      if (m.actions.view) {
        const vk = grantKey(m.key, "view");
        if (canAdd(vk)) next.add(vk);
      }
    }
    applyNextGrants(next);
  }

  function useRoleDefaults() {
    setMode("defaults");
    setGrants([...baseline]);
  }

  async function savePermissions(fullAccessOverride = false) {
    if (!user) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/users/${user.id}/access`, {
        method: "PUT",
        headers: HEADERS,
        body: JSON.stringify(
          fullAccessOverride
            ? { fullAccess: true }
            : mode === "defaults"
              ? { reset: true }
              : { grants },
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not save permissions");
        return;
      }
      setGrants(Array.isArray(data.effective) ? data.effective : []);
      setBaseline(Array.isArray(data.baseline) ? data.baseline : baseline);
      setHistory(Array.isArray(data.history) ? data.history : history);
      toast.success(
        fullAccessOverride
          ? `Full project access granted to ${user.name}`
          : "Permissions saved. Changes apply immediately.",
      );
      router.refresh();
    } catch {
      toast.error("Failed to save permissions");
    } finally {
      setSaving(false);
    }
  }

  async function saveScope() {
    if (!user) return;
    setScopeSaving(true);
    try {
      const res = await fetch(`/api/users/${user.id}/data-scope`, {
        method: "PUT",
        headers: HEADERS,
        body: JSON.stringify({
          dataScope,
          locationIds,
          departmentIds: dataScope === "DEPARTMENTS" ? departmentIds : [],
          employeeIds: scopeData?.employees.map((e) => e.id) ?? [],
          employeeId: linkedEmployeeId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not save store & floor access");
        return;
      }
      toast.success("Store & floor access updated immediately.");
      router.refresh();
    } catch {
      toast.error("Failed to save store & floor access");
    } finally {
      setScopeSaving(false);
    }
  }

  if (!user) return null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent hideClose className="max-w-5xl overflow-hidden p-0" aria-label={`Manage Access for ${user.name}`}>
          {/* Enterprise Modal Header */}
          <div className="flex items-start justify-between gap-4 bg-gradient-to-r from-[#21454a] via-[#285358] to-[#1f3d42] px-6 py-4 text-raw-white">
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-raw-white/15 text-raw-white">
                <SlidersHorizontal className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold tracking-tight text-raw-white">
                  Access for @{user.email}
                </h2>
                <p className="mt-0.5 truncate text-xs text-raw-white/80">
                  Role: {user.role.name} · Changes apply to the user immediately, without signing in again.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Close modal"
              className="rounded-lg p-1.5 text-raw-white/80 transition hover:bg-raw-white/15 hover:text-raw-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Two Primary Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6">
            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={() => setTab("modules")}
                className={cn(
                  "inline-flex items-center gap-2 border-b-2 py-3 text-sm font-semibold transition-colors",
                  tab === "modules"
                    ? "border-brand-600 text-brand-700"
                    : "border-transparent text-slate-500 hover:text-slate-800",
                )}
              >
                <Shield className="h-4 w-4" /> Module permissions
              </button>
              <button
                type="button"
                onClick={() => setTab("scope")}
                className={cn(
                  "inline-flex items-center gap-2 border-b-2 py-3 text-sm font-semibold transition-colors",
                  tab === "scope"
                    ? "border-brand-600 text-brand-700"
                    : "border-transparent text-slate-500 hover:text-slate-800",
                )}
              >
                <Building2 className="h-4 w-4" /> Store &amp; Location Access
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <History className="h-3.5 w-3.5" />
              {showHistory ? "Hide audit history" : `Audit history (${history.length})`}
            </button>
          </div>

          {showHistory ? (
            <div className="max-h-56 overflow-y-auto border-b border-slate-200 bg-slate-50/70 px-6 py-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Permission Change Audit Trail</p>
              {history.length === 0 ? (
                <p className="text-xs text-slate-500">No permission changes recorded for this user yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {history.map((h) => (
                    <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-slate-800">{h.action.replace(/_/g, " ")}</span>
                        <span className="text-slate-500"> by {h.actorName || "System"}</span>
                        {h.details ? <p className="truncate text-[11px] text-slate-500">{h.details}</p> : null}
                      </div>
                      <span className="shrink-0 text-[11px] text-slate-400">{formatDateTime(h.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {tab === "modules" ? (
            <>
              {/* Toolbar */}
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/80 px-6 py-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="radio"
                    name="permMode"
                    checked={mode === "custom"}
                    onChange={() => setMode("custom")}
                    disabled={targetIsSuper}
                    className="accent-brand-600"
                  />
                  Custom permissions
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="radio"
                    name="permMode"
                    checked={mode === "defaults"}
                    onChange={useRoleDefaults}
                    disabled={targetIsSuper}
                    className="accent-brand-600"
                  />
                  Use {user.role.name} role defaults
                </label>

                <div className="flex flex-wrap items-center gap-1.5 sm:ml-2">
                  <button
                    type="button"
                    disabled={targetIsSuper}
                    onClick={selectAllVisible}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    disabled={targetIsSuper}
                    onClick={deselectAllVisible}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Deselect all
                  </button>
                  <button
                    type="button"
                    disabled={targetIsSuper}
                    onClick={viewOnlyAll}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    View only, all modules
                  </button>
                  {canGrantFull && !targetIsSuper ? (
                    hasFullAccess ? (
                      <button
                        type="button"
                        onClick={useRoleDefaults}
                        className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Revoke Full Access
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmFullOpen(true)}
                        className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-2.5 py-1 text-xs font-semibold text-raw-white shadow-sm hover:bg-brand-700"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" /> GRANT FULL PROJECT ACCESS
                      </button>
                    )
                  ) : null}
                </div>

                <div className="ml-auto flex items-center gap-2">
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    {grantedModuleCount} modules
                  </span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Filter modules..."
                      aria-label="Filter modules"
                      className="h-8 w-44 rounded-md border border-slate-300 bg-white pl-8 pr-2 text-xs focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                    />
                  </div>
                </div>
              </div>

              {/* Sticky-header Matrix Table */}
              <div className="max-h-[52vh] overflow-auto">
                {loading ? (
                  <p className="p-8 text-center text-sm text-slate-500">Loading permissions…</p>
                ) : targetIsSuper ? (
                  <p className="p-8 text-center text-sm text-slate-600">
                    Super Admin always holds full project access across every module and location.
                  </p>
                ) : (
                  <table className="w-full border-collapse text-left">
                    <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-6 py-2.5">Module</th>
                        {MATRIX_COLS.map((col) => {
                          const mods = groups.flatMap((g) => g.modules).filter((m) => Boolean(m.actions[col]));
                          const checked = mods.length > 0 && mods.every((m) => selectedSet.has(grantKey(m.key, col)));
                          return (
                            <th key={col} className="w-20 px-2 py-2.5 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <span>{ACTION_LABELS[col]}</span>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={mods.length === 0}
                                  onChange={() => toggleColumn(col, groups.flatMap((g) => g.modules))}
                                  aria-label={`Toggle ${col} for all visible modules`}
                                  className="h-3.5 w-3.5 rounded accent-brand-600"
                                />
                              </div>
                            </th>
                          );
                        })}
                        <th className="w-16 px-3 py-2.5 text-center">All</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {groups.map(({ group, modules }) => {
                        const isOpen = openGroups.has(group) || Boolean(q);
                        const groupGrants = modules.flatMap((m) => (Object.keys(m.actions) as ModuleAction[]).map((a) => grantKey(m.key, a)));
                        const groupGrantedModules = modules.filter((m) =>
                          (Object.keys(m.actions) as ModuleAction[]).some((a) => selectedSet.has(grantKey(m.key, a))),
                        ).length;
                        const groupAllOn = groupGrants.length > 0 && groupGrants.every((g) => selectedSet.has(g));

                        return (
                          <FragmentGroup
                            key={group}
                            group={group}
                            modules={modules}
                            isOpen={isOpen}
                            groupGrantedModules={groupGrantedModules}
                            groupAllOn={groupAllOn}
                            selectedSet={selectedSet}
                            locked={locked}
                            onToggleOpen={() =>
                              setOpenGroups((prev) => {
                                const next = new Set(prev);
                                if (next.has(group)) next.delete(group);
                                else next.add(group);
                                return next;
                              })
                            }
                            onToggleGroupCol={(col) => toggleColumn(col, modules)}
                            onToggleGroupAll={() => {
                              const next = new Set(selectedSet);
                              if (groupAllOn) {
                                for (const g of groupGrants) next.delete(g);
                              } else {
                                for (const g of groupGrants) if (canAdd(g)) next.add(g);
                              }
                              applyNextGrants(next);
                            }}
                            onToggleAction={toggleAction}
                            onToggleModuleAll={toggleModuleAll}
                          />
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
                <p className="text-xs text-slate-500">
                  Any action automatically includes View; removing View removes the rest.
                </p>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                    Close
                  </Button>
                  {!targetIsSuper ? (
                    <Button type="button" loading={saving} onClick={() => void savePermissions(false)}>
                      Save permissions
                    </Button>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Tab B: VM Store & Floor Access */}
              <div className="max-h-[58vh] space-y-5 overflow-y-auto px-6 py-5">
                {scopeLoading ? (
                  <p className="py-8 text-center text-sm text-slate-500">Loading store &amp; floor access…</p>
                ) : targetIsSuper ? (
                  <p className="py-8 text-center text-sm text-slate-600">
                    Super Admin has unrestricted access to all stores, floors, and employee records.
                  </p>
                ) : scopeData ? (
                  <>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Record &amp; Store Scope
                      </label>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {scopeData.options.scopes.map((opt) => (
                          <label
                            key={opt.value}
                            className={cn(
                              "flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition",
                              dataScope === opt.value ? "border-brand-500 bg-brand-50/70 font-medium text-brand-800" : "border-slate-200 hover:bg-slate-50",
                            )}
                          >
                            <input
                              type="radio"
                              name="dataScope"
                              checked={dataScope === opt.value}
                              onChange={() => setDataScope(opt.value as ScopePayload["dataScope"])}
                              className="accent-brand-600"
                            />
                            {opt.label}
                          </label>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Assigned Stores / Locations (BEL, DAV, SHI)
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setLocationIds(
                              locationIds.length === scopeData.options.locations.length
                                ? []
                                : scopeData.options.locations.map((l) => l.id),
                            )
                          }
                          className="text-xs font-medium text-brand-600 hover:underline"
                        >
                          {locationIds.length === scopeData.options.locations.length ? "Clear stores" : "Select all stores"}
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        {scopeData.options.locations.map((loc) => {
                          const checked = locationIds.includes(loc.id);
                          return (
                            <label
                              key={loc.id}
                              className={cn(
                                "flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition",
                                checked ? "border-brand-500 bg-brand-50/60 text-brand-900" : "border-slate-200 hover:bg-slate-50",
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setLocationIds((prev) => (prev.includes(loc.id) ? prev.filter((id) => id !== loc.id) : [...prev, loc.id]))
                                }
                                className="h-4 w-4 rounded accent-brand-600"
                              />
                              <span className="truncate font-medium">
                                {loc.code} — {loc.name}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {dataScope === "DEPARTMENTS" ? (
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Assigned Departments / Sections
                        </label>
                        <div className="grid gap-2 sm:grid-cols-3">
                          {scopeData.options.departments.map((dept) => {
                            const checked = departmentIds.includes(dept.id);
                            return (
                              <label
                                key={dept.id}
                                className={cn(
                                  "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs transition",
                                  checked ? "border-brand-500 bg-brand-50/60 font-medium text-brand-900" : "border-slate-200 hover:bg-slate-50",
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setDepartmentIds((prev) =>
                                      prev.includes(dept.id) ? prev.filter((id) => id !== dept.id) : [...prev, dept.id],
                                    )
                                  }
                                  className="h-3.5 w-3.5 rounded accent-brand-600"
                                />
                                <span className="truncate">{dept.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
                <p className="text-xs text-slate-500">
                  Store and module permissions work together on every backend endpoint.
                </p>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                    Close
                  </Button>
                  {!targetIsSuper ? (
                    <Button type="button" loading={scopeSaving} onClick={() => void saveScope()}>
                      Save store &amp; floor access
                    </Button>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmFullOpen}
        onOpenChange={setConfirmFullOpen}
        title="Grant Full Project Access?"
        description={`This grants ${user.name} (${user.email}) View, Create, Edit, Delete, Export, Approve, Upload, Download, Print, and Manage access across all modules.`}
        confirmLabel="Grant Full Access"
        onConfirm={async () => {
          setConfirmFullOpen(false);
          await savePermissions(true);
        }}
      />
    </>
  );
}

function FragmentGroup({
  group,
  modules,
  isOpen,
  groupGrantedModules,
  groupAllOn,
  selectedSet,
  locked,
  onToggleOpen,
  onToggleGroupCol,
  onToggleGroupAll,
  onToggleAction,
  onToggleModuleAll,
}: {
  group: string;
  modules: ModuleDef[];
  isOpen: boolean;
  groupGrantedModules: number;
  groupAllOn: boolean;
  selectedSet: Set<Grant>;
  locked: Set<Grant>;
  onToggleOpen: () => void;
  onToggleGroupCol: (col: MatrixCol) => void;
  onToggleGroupAll: () => void;
  onToggleAction: (mod: ModuleDef, action: ModuleAction) => void;
  onToggleModuleAll: (mod: ModuleDef) => void;
}) {
  return (
    <>
      <tr className="bg-slate-50/90">
        <td className="px-6 py-2.5">
          <button type="button" onClick={onToggleOpen} className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-800">
            {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-slate-500" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-500" />}
            <span>{group}</span>
            <span className="font-normal normal-case text-slate-500">
              {groupGrantedModules}/{modules.length} granted
            </span>
          </button>
        </td>
        {MATRIX_COLS.map((col) => {
          const applicable = modules.filter((m) => Boolean(m.actions[col]));
          const checked = applicable.length > 0 && applicable.every((m) => selectedSet.has(grantKey(m.key, col)));
          return (
            <td key={col} className="px-2 py-2.5 text-center">
              {applicable.length > 0 ? (
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleGroupCol(col)}
                  aria-label={`Toggle ${col} for ${group}`}
                  className="h-3.5 w-3.5 rounded accent-brand-600"
                />
              ) : null}
            </td>
          );
        })}
        <td className="px-3 py-2.5 text-center">
          <input
            type="checkbox"
            checked={groupAllOn}
            onChange={onToggleGroupAll}
            aria-label={`Toggle all permissions for ${group}`}
            className="h-3.5 w-3.5 rounded accent-brand-600"
          />
        </td>
      </tr>

      {isOpen
        ? modules.map((mod) => {
            const modActions = Object.keys(mod.actions) as ModuleAction[];
            const modAllOn = modActions.every((a) => selectedSet.has(grantKey(mod.key, a)));
            const extras = EXTRA_ACTIONS.filter((a) => Boolean(mod.actions[a]));

            return (
              <tr key={mod.key} className="hover:bg-slate-50/70">
                <td className="px-6 py-2.5 pl-10">
                  <p className="text-sm font-medium text-slate-800">{mod.label}</p>
                  <p className="text-[11px] text-slate-500">{mod.description}</p>
                  {extras.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {extras.map((extra) => {
                        const g = grantKey(mod.key, extra);
                        const on = selectedSet.has(g);
                        const isLocked = locked.has(g) && !on;
                        return (
                          <button
                            key={extra}
                            type="button"
                            disabled={isLocked}
                            onClick={() => onToggleAction(mod, extra)}
                            className={cn(
                              "rounded-md border px-2 py-0.5 text-[10px] font-semibold transition",
                              on
                                ? "border-brand-500 bg-brand-50 text-brand-700"
                                : "border-slate-200 bg-white text-slate-500 hover:border-slate-300",
                              isLocked && "cursor-not-allowed opacity-40",
                            )}
                          >
                            {ACTION_LABELS[extra]}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </td>
                {MATRIX_COLS.map((col) => {
                  const supported = Boolean(mod.actions[col]);
                  const g = grantKey(mod.key, col);
                  const checked = supported && selectedSet.has(g);
                  const isLocked = locked.has(g) && !checked;
                  return (
                    <td key={col} className="px-2 py-2.5 text-center">
                      {supported ? (
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isLocked}
                          onChange={() => onToggleAction(mod, col)}
                          aria-label={`${mod.label} ${ACTION_LABELS[col]}`}
                          className="h-4 w-4 rounded accent-brand-600 disabled:cursor-not-allowed disabled:opacity-40"
                        />
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  );
                })}
                <td className="px-3 py-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={modAllOn}
                    onChange={() => onToggleModuleAll(mod)}
                    aria-label={`All permissions for ${mod.label}`}
                    className="h-4 w-4 rounded accent-brand-600"
                  />
                </td>
              </tr>
            );
          })
        : null}
    </>
  );
}
