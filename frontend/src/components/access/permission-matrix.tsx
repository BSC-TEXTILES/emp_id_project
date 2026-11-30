"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { ACTIONS, ACTION_LABELS, MODULES, MODULE_GROUPS, grantKey, type Grant, type ModuleAction } from "@bsc/backend/lib/modules";
import { cn } from "@/lib/utils";

export type GrantSource = "super" | "role" | "team" | "user";

/**
 * Module × action permission editor.
 *  - value: the selected grants.
 *  - baseline: grants that come from role + team (marks additions/restrictions).
 *  - locked: grants the current administrator may not hand out (cannot be added).
 */
export function PermissionMatrix({
  value,
  onChange,
  baseline,
  locked,
  readOnly = false,
  toolbarExtra,
}: {
  value: Grant[];
  onChange?: (next: Grant[]) => void;
  baseline?: Grant[];
  locked?: Set<Grant>;
  readOnly?: boolean;
  toolbarExtra?: React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set(MODULE_GROUPS));
  const selected = useMemo(() => new Set(value), [value]);
  const base = useMemo(() => (baseline ? new Set(baseline) : null), [baseline]);

  const q = query.trim().toLowerCase();
  const groups = MODULE_GROUPS.map((group) => ({
    group,
    modules: MODULES.filter(
      (m) => m.group === group && (!q || m.label.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || group.toLowerCase().includes(q)),
    ),
  })).filter((g) => g.modules.length);

  const visibleGrants = groups.flatMap((g) => g.modules.flatMap((m) => (Object.keys(m.actions) as ModuleAction[]).map((a) => grantKey(m.key, a))));
  const canAdd = (g: Grant) => !locked?.has(g) || selected.has(g);

  function update(add: Grant[], remove: Grant[]) {
    if (readOnly || !onChange) return;
    const next = new Set(selected);
    for (const g of remove) next.delete(g);
    for (const g of add) if (canAdd(g)) next.add(g);
    onChange([...next]);
  }

  function toggle(g: Grant) {
    if (selected.has(g)) update([], [g]);
    else update([g], []);
  }

  function setGroupOpen(group: string, isOpen: boolean) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (isOpen) next.add(group);
      else next.delete(group);
      return next;
    });
  }

  const total = visibleGrants.length;
  const on = visibleGrants.filter((g) => selected.has(g)).length;

  return (
    <div className="rounded-lg border border-slate-200">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search modules"
            aria-label="Search modules"
            className="h-8 w-full rounded-md border border-slate-300 bg-white pl-8 pr-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
        </div>
        <ToolbarButton onClick={() => setOpen(new Set(MODULE_GROUPS))}>Expand all</ToolbarButton>
        <ToolbarButton onClick={() => setOpen(new Set())}>Collapse all</ToolbarButton>
        {!readOnly ? (
          <>
            <ToolbarButton onClick={() => update(visibleGrants, [])}>Select all</ToolbarButton>
            <ToolbarButton onClick={() => update([], visibleGrants)}>Clear all</ToolbarButton>
          </>
        ) : null}
        {toolbarExtra}
        <span className="ml-auto text-xs text-slate-500">
          {on} of {total} selected
        </span>
      </div>

      {groups.length === 0 ? <p className="px-4 py-6 text-center text-sm text-slate-500">No modules match “{query}”.</p> : null}

      {groups.map(({ group, modules }) => {
        const isOpen = open.has(group) || !!q;
        const groupGrants = modules.flatMap((m) => (Object.keys(m.actions) as ModuleAction[]).map((a) => grantKey(m.key, a)));
        const groupOn = groupGrants.filter((g) => selected.has(g)).length;
        return (
          <div key={group} className="border-b border-slate-100 last:border-b-0">
            <button
              type="button"
              onClick={() => setGroupOpen(group, !isOpen)}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              {isOpen ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
              {group}
              <span className="ml-auto text-xs font-normal text-slate-500">
                {groupOn}/{groupGrants.length}
              </span>
            </button>
            {isOpen ? (
              <div className="overflow-x-auto pb-2">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-1.5 text-left font-medium">Module</th>
                      <th className="px-1 py-1.5 font-medium">Access</th>
                      {ACTIONS.map((a) => (
                        <th key={a} className="px-1 py-1.5 font-medium">
                          {ACTION_LABELS[a]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {modules.map((m) => {
                      const grants = (Object.keys(m.actions) as ModuleAction[]).map((a) => grantKey(m.key, a));
                      const anyOn = grants.some((g) => selected.has(g));
                      return (
                        <tr key={m.key} className="border-t border-slate-100 hover:bg-slate-50/60">
                          <td className="px-3 py-2">
                            <p className="font-medium text-slate-800">{m.label}</p>
                            <p className="text-xs text-slate-500">{m.description}</p>
                          </td>
                          <td className="px-1 py-2 text-center">
                            <Switch
                              checked={anyOn}
                              disabled={readOnly}
                              label={`${m.label} access`}
                              onChange={() => (anyOn ? update([], grants) : update(grants, []))}
                            />
                          </td>
                          {ACTIONS.map((a) => {
                            if (!m.actions[a]) {
                              return (
                                <td key={a} className="px-1 py-2 text-center text-slate-300" title="Not applicable to this module">
                                  —
                                </td>
                              );
                            }
                            const g = grantKey(m.key, a);
                            const checked = selected.has(g);
                            const inBase = base?.has(g);
                            const added = base && checked && !inBase;
                            const restricted = base && !checked && inBase;
                            const lockedOut = !canAdd(g);
                            return (
                              <td key={a} className="px-1 py-2 text-center">
                                <label
                                  className={cn(
                                    "inline-flex h-7 w-7 items-center justify-center rounded-md",
                                    added && "bg-emerald-50 ring-1 ring-emerald-300",
                                    restricted && "bg-red-50 ring-1 ring-red-300",
                                  )}
                                  title={
                                    lockedOut
                                      ? "You cannot grant access you do not have yourself"
                                      : added
                                        ? "Individually granted (not from role or team)"
                                        : restricted
                                          ? "Individually restricted (role or team would allow it)"
                                          : `${m.label}: ${ACTION_LABELS[a]}`
                                  }
                                >
                                  <input
                                    type="checkbox"
                                    className="h-4 w-4 rounded border-slate-300 text-brand-700 disabled:opacity-40"
                                    checked={checked}
                                    disabled={readOnly || lockedOut}
                                    onChange={() => toggle(g)}
                                    aria-label={`${m.label}: ${ACTION_LABELS[a]}`}
                                  />
                                </label>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        );
      })}

      {base ? (
        <div className="flex flex-wrap gap-4 border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded bg-emerald-50 ring-1 ring-emerald-300" /> Extra access for this user
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded bg-red-50 ring-1 ring-red-300" /> Restricted for this user
          </span>
          <span>Unmarked boxes follow the role and team.</span>
        </div>
      ) : null}
    </div>
  );
}

function ToolbarButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
    >
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: () => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        checked ? "bg-brand-600" : "bg-slate-300",
      )}
    >
      <span className={cn("inline-block h-4 w-4 rounded-full bg-white shadow transition-transform", checked ? "translate-x-4" : "translate-x-0.5")} />
    </button>
  );
}

/** Small text summary of a grant list, grouped by module. */
export function summarizeGrants(grants: Grant[]): { module: string; actions: string[] }[] {
  const set = new Set(grants);
  return MODULES.map((m) => ({
    module: m.label,
    actions: (Object.keys(m.actions) as ModuleAction[]).filter((a) => set.has(grantKey(m.key, a))).map((a) => ACTION_LABELS[a]),
  })).filter((r) => r.actions.length);
}
