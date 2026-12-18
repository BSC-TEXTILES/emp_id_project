"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Search, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

type Emp = { id: number; employeeCode: string; fullName: string };
type ScopeData = {
  userId: number;
  isSuperAdmin: boolean;
  role: { code: string; name: string };
  dataScope: string;
  primaryLocationId: number | null;
  locationIds: number[];
  departmentIds: number[];
  employees: Emp[];
  linkedEmployee: Emp | null;
  options: {
    scopes: { value: string; label: string }[];
    locations: { id: number; code: string; name: string; isActive: boolean }[];
    departments: { id: number; name: string; storeId: number | null; isActive: boolean }[];
  };
};

const SCOPE_HELP: Record<string, string> = {
  ALL: "Every employee record (within the locations below).",
  DEPARTMENTS: "Only employees of the selected departments.",
  SELECTED: "Only the employees picked below.",
  OWN: "Only the employee record linked to this login: own profile, documents and records.",
};

function EmployeePicker({ onPick, exclude, placeholder }: { onPick: (e: Emp) => void; exclude: number[]; placeholder: string }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Emp[]>([]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/employees?q=${encodeURIComponent(term)}&pageSize=8`, { signal: controller.signal }).catch(() => null);
      const data = await res?.json().catch(() => null);
      if (data?.rows) setResults(data.rows.map((r: Emp) => ({ id: r.id, employeeCode: r.employeeCode, fullName: r.fullName })));
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [q]);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-md border border-slate-300 py-2 pl-8 pr-3 text-sm focus:border-brand-500 focus:outline-none"
      />
      {results.filter((r) => !exclude.includes(r.id)).length ? (
        <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border border-slate-200 bg-white shadow-overlay">
          {results
            .filter((r) => !exclude.includes(r.id))
            .map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"
                  onClick={() => {
                    onPick(r);
                    setQ("");
                    setResults([]);
                  }}
                >
                  <span className="font-mono text-xs text-slate-500">{r.employeeCode}</span> {r.fullName}
                </button>
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  );
}

function CheckList<T extends { id: number }>({
  items,
  selected,
  onChange,
  label,
}: {
  items: T[];
  selected: number[];
  onChange: (ids: number[]) => void;
  label: (item: T) => string;
}) {
  return (
    <div>
      <div className="mb-1 flex gap-3 text-xs">
        <button type="button" className="text-brand-700 hover:underline" onClick={() => onChange(items.map((i) => i.id))}>
          Select all
        </button>
        <button type="button" className="text-slate-500 hover:underline" onClick={() => onChange([])}>
          Deselect all
        </button>
      </div>
      <div className="grid max-h-56 grid-cols-1 gap-1 overflow-auto rounded-md border border-slate-200 p-2 sm:grid-cols-2">
        {items.map((item) => (
          <label key={item.id} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
            <input
              type="checkbox"
              checked={selected.includes(item.id)}
              onChange={(e) => onChange(e.target.checked ? [...selected, item.id] : selected.filter((x) => x !== item.id))}
            />
            {label(item)}
          </label>
        ))}
      </div>
    </div>
  );
}

/** Record-level and location access for one user (enforced on the server by lib/scope.ts). */
export function DataScopeEditor({ userId, editable }: { userId: number; editable: boolean }) {
  const router = useRouter();
  const [data, setData] = useState<ScopeData | null>(null);
  const [scope, setScope] = useState("ALL");
  const [locations, setLocations] = useState<number[]>([]);
  const [departments, setDepartments] = useState<number[]>([]);
  const [employees, setEmployees] = useState<Emp[]>([]);
  const [linked, setLinked] = useState<Emp | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  const apply = useCallback((d: ScopeData) => {
    setData(d);
    setScope(d.dataScope);
    setLocations(d.locationIds.filter((id) => id !== d.primaryLocationId));
    setDepartments(d.departmentIds);
    setEmployees(d.employees);
    setLinked(d.linkedEmployee);
  }, []);

  const load = useCallback(async () => {
    const res = await fetch(`/api/users/${userId}/data-scope`).catch(() => null);
    const d = await res?.json().catch(() => null);
    if (res?.ok && d) apply(d);
    else toast.error(d?.error ?? "Could not load data access");
  }, [userId, apply]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleDepartments = useMemo(() => {
    if (!data) return [];
    const locs = [...locations, ...(data.primaryLocationId ? [data.primaryLocationId] : [])];
    return data.options.departments.filter((d) => !locs.length || d.storeId == null || locs.includes(d.storeId));
  }, [data, locations]);

  async function save(reset = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    const payload = reset
      ? { dataScope: "ALL", locationIds: [], departmentIds: [], employeeIds: [], employeeId: linked?.id ?? null }
      : {
          dataScope: scope,
          locationIds: locations,
          departmentIds: departments,
          employeeIds: employees.map((e) => e.id),
          employeeId: linked?.id ?? null,
        };
    const res = await fetch(`/api/users/${userId}/data-scope`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    inFlight.current = false;
    setSaving(false);
    if (!res?.ok) {
      toast.error(d?.error ?? "Could not save data access", {
        description: d?.fieldErrors ? Object.values(d.fieldErrors).join(", ") : undefined,
      });
      return;
    }
    toast.success(reset ? "Data access reset to all records" : "Data access saved. It applies immediately.");
    await load();
    router.refresh();
  }

  if (!data) {
    return (
      <Card className="lg:col-span-3">
        <CardHeader title="Data access" description="Loading…" />
      </Card>
    );
  }

  const primary = data.options.locations.find((l) => l.id === data.primaryLocationId);
  const disabled = !editable || data.isSuperAdmin || saving;

  return (
    <Card className="lg:col-span-3">
      <CardHeader
        title="Data access (record level)"
        description="Which employee records this user can see and act on, in every module, page, API, file and export."
      />
      <CardBody className="space-y-5">
        {data.isSuperAdmin ? (
          <p className="flex items-center gap-2 text-sm text-slate-600">
            <ShieldCheck className="h-4 w-4 text-emerald-600" /> Super Admin always has access to all records.
          </p>
        ) : null}

        <fieldset disabled={disabled} className="space-y-5">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-800">Records</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {data.options.scopes.map((s) => (
                <label
                  key={s.value}
                  className={`cursor-pointer rounded-lg border p-3 text-sm ${scope === s.value ? "border-brand-600 bg-brand-50" : "border-slate-200"}`}
                >
                  <input type="radio" name="scope" className="mr-2" checked={scope === s.value} onChange={() => setScope(s.value)} />
                  <span className="font-medium">{s.label}</span>
                  <span className="mt-1 block text-xs text-slate-500">{SCOPE_HELP[s.value]}</span>
                </label>
              ))}
            </div>
          </div>

          {scope === "DEPARTMENTS" ? (
            <div>
              <h3 className="mb-1 text-sm font-semibold text-slate-800">Departments</h3>
              <CheckList items={visibleDepartments} selected={departments} onChange={setDepartments} label={(d) => d.name + (d.isActive ? "" : " (inactive)")} />
            </div>
          ) : null}

          {scope === "SELECTED" ? (
            <div>
              <h3 className="mb-1 text-sm font-semibold text-slate-800">Employees</h3>
              <EmployeePicker placeholder="Search by name or Employee ID…" exclude={employees.map((e) => e.id)} onPick={(e) => setEmployees((p) => [...p, e])} />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {employees.map((e) => (
                  <span key={e.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs">
                    <span className="font-mono">{e.employeeCode}</span> {e.fullName}
                    <button type="button" aria-label={`Remove ${e.fullName}`} onClick={() => setEmployees((p) => p.filter((x) => x.id !== e.id))}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {!employees.length ? <span className="text-xs text-slate-500">No employees selected.</span> : null}
              </div>
            </div>
          ) : null}

          <div>
            <h3 className="mb-1 text-sm font-semibold text-slate-800">Locations</h3>
            <p className="mb-2 text-xs text-slate-500">
              {primary ? (
                <>
                  Always limited to <strong>{primary.name}</strong> (set on the user account). Tick more locations to add them.
                </>
              ) : (
                <>Leave all unticked for every location.</>
              )}
            </p>
            <CheckList
              items={data.options.locations.filter((l) => l.id !== data.primaryLocationId)}
              selected={locations}
              onChange={setLocations}
              label={(l) => `${l.code} · ${l.name}`}
            />
          </div>

          <div>
            <h3 className="mb-1 text-sm font-semibold text-slate-800">Linked employee record</h3>
            <p className="mb-2 text-xs text-slate-500">The employee this login belongs to. Required for “Own records only”.</p>
            {linked ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-sm">
                <span className="font-mono text-xs">{linked.employeeCode}</span> {linked.fullName}
                <button type="button" aria-label="Unlink employee" onClick={() => setLinked(null)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ) : (
              <EmployeePicker placeholder="Search the employee to link…" exclude={[]} onPick={setLinked} />
            )}
          </div>
        </fieldset>

        {editable && !data.isSuperAdmin ? (
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" size="sm" onClick={() => apply(data)} disabled={saving}>
              Undo changes
            </Button>
            <Button variant="outline" size="sm" onClick={() => save(true)} disabled={saving}>
              Reset to default
            </Button>
            <Button size="sm" loading={saving} onClick={() => save(false)}>
              Save data access
            </Button>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
