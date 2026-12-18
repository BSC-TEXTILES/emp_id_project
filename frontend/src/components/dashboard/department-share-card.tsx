"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Search, Users } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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

  const totalCount = rows.reduce((sum, r) => sum + r.count, 0);
  const filtered = search.trim()
    ? employees.filter((e) => e.fullName.toLowerCase().includes(search.trim().toLowerCase()))
    : employees;

  return (
    <>
      <Card className="lg:col-span-7">
        <CardHeader
          title="Headcount by department"
          description="Select a department to list its employees"
          action={
            canViewEmployees ? (
              <Link href="/dashboard/employees" className="text-xs font-medium text-brand-700 hover:underline">
                View directory
              </Link>
            ) : null
          }
        />
        {rows.length ? (
          <ul className="space-y-1 px-3 py-3">
            {rows.map((row) => {
              const share = totalCount > 0 ? Math.round((row.count / totalCount) * 100) : 0;
              const body = (
                <>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className={row.departmentId ? "truncate font-medium text-slate-800" : "truncate font-medium text-slate-500"}>{row.name}</span>
                    <span className="flex shrink-0 items-center gap-2 tabular-nums">
                      <span className="font-semibold text-slate-900"><AnimatedNumber value={row.count} /></span>
                      <span className="w-9 text-right text-xs text-slate-500">{share}%</span>
                      {canViewEmployees ? <ChevronRight className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-slate-500" aria-hidden /> : null}
                    </span>
                  </div>
                  <AnimatedBar percent={(row.count / maxCount) * 100} colorClass="bg-[var(--chart-1)]" className="mt-1.5" />
                </>
              );
              return (
                <li key={row.departmentId ?? 0}>
                  {canViewEmployees ? (
                    <button
                      type="button"
                      onClick={() => setSelected(row)}
                      className="group block w-full rounded-lg px-2 py-2 text-left transition-colors duration-fast hover:bg-slate-50"
                    >
                      {body}
                    </button>
                  ) : (
                    <div className="px-2 py-2">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-slate-500">No employees recorded yet.</p>
        )}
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
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by name"
                  aria-label="Filter employee names"
                  className="h-9 pl-8"
                />
              </div>
            ) : null}

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
              {loading ? (
                <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading employees">
                  {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-5 w-2/3" />)}
                </div>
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
