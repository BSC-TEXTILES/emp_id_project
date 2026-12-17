"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, Users } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { AnimatedBar, AnimatedNumber } from "@/components/ui/animated-metrics";

export type DepartmentShareRow = {
  departmentId: number | null;
  name: string;
  count: number;
};

type DeptEmployee = {
  id: number;
  fullName: string;
};

export function DepartmentShareCard({
  rows,
  maxCount,
  canViewEmployees,
  locationId,
}: {
  rows: DepartmentShareRow[];
  maxCount: number;
  canViewEmployees: boolean;
  locationId?: string;
}) {
  const [selected, setSelected] = useState<DepartmentShareRow | null>(null);
  const [employees, setEmployees] = useState<DeptEmployee[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!selected || !canViewEmployees) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setSearch("");

    const params = new URLSearchParams({ pageSize: "500" });
    params.set("departmentId", selected.departmentId === null ? "none" : String(selected.departmentId));
    if (locationId) params.set("locationId", locationId);

    fetch(`/api/employees?${params.toString()}`, {
      signal: ctrl.signal,
      headers: { "x-requested-with": "bsc-hrms" },
      cache: "no-store",
    })
      .then((res) => res.json().then((d) => ({ ok: res.ok, d })))
      .then(({ ok, d }) => {
        if (ctrl.signal.aborted) return;
        if (!ok) {
          setError(d?.error ?? "Could not load employees.");
          setEmployees([]);
          return;
        }
        const list = Array.isArray(d?.rows) ? d.rows : Array.isArray(d?.employees) ? d.employees : [];
        setEmployees(
          list.map((r: { id: number; fullName: string }) => ({
            id: r.id,
            fullName: r.fullName,
          })),
        );
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setError("Could not load employees.");
          setEmployees([]);
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => ctrl.abort();
  }, [selected, canViewEmployees, locationId]);

  const filtered = search.trim()
    ? employees.filter((e) => e.fullName.toLowerCase().includes(search.trim().toLowerCase()))
    : employees;

  return (
    <>
      <Card className="lg:col-span-7">
        <CardHeader
          title="Departments & Workforce Share"
          description="Click a department to view its employees"
          action={
            canViewEmployees ? (
              <Link href="/dashboard/employees" className="text-xs font-medium text-brand-600 hover:underline">
                View directory
              </Link>
            ) : null
          }
        />
        <div className="space-y-3 px-5 py-4">
          {rows.length ? (
            rows.map((row) =>
              canViewEmployees ? (
                <button
                  key={row.departmentId ?? 0}
                  type="button"
                  onClick={() => setSelected(row)}
                  className="block w-full rounded-lg p-1.5 text-left transition hover:bg-slate-50"
                >
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-700">{row.name}</span>
                    <span className="font-semibold text-slate-900">
                      <AnimatedNumber value={row.count} />
                    </span>
                  </div>
                  <div className="mt-1">
                    <AnimatedBar percent={(row.count / maxCount) * 100} />
                  </div>
                </button>
              ) : (
                <div key={row.departmentId ?? 0} className="rounded-lg p-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-700">{row.name}</span>
                    <span className="font-semibold text-slate-900">
                      <AnimatedNumber value={row.count} />
                    </span>
                  </div>
                  <div className="mt-1">
                    <AnimatedBar percent={(row.count / maxCount) * 100} />
                  </div>
                </div>
              ),
            )
          ) : (
            <p className="text-sm text-slate-500">No employees recorded yet.</p>
          )}
        </div>
      </Card>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent
          title={selected ? `${selected.name} (${selected.count})` : "Department Employees"}
          description="Employee names in this department"
          className="max-w-md"
        >
          <div className="space-y-3">
            {employees.length > 6 ? (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter name..."
                  aria-label="Filter employee names"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            ) : null}

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
              {loading ? (
                <p className="px-4 py-6 text-center text-sm text-slate-500">Loading...</p>
              ) : error ? (
                <p className="px-4 py-6 text-center text-sm text-red-600">{error}</p>
              ) : filtered.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center text-sm text-slate-500">
                  <Users className="h-5 w-5 text-slate-400" />
                  <span>No employees found in this department.</span>
                </div>
              ) : (
                filtered.map((emp) => (
                  <Link
                    key={emp.id}
                    href={`/dashboard/employees/${emp.id}`}
                    className="block px-4 py-2.5 text-sm font-medium text-slate-800 transition hover:bg-slate-50 hover:text-brand-600"
                  >
                    {emp.fullName}
                  </Link>
                ))
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
