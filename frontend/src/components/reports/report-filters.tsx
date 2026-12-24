"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Filter, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateRangePresets } from "@/components/ui/date-range-presets";
import { Input, Select } from "@/components/ui/input";

export function ReportFilters({
  departments,
  locations,
  teams = [],
  filters,
}: {
  departments: { id: number; name: string }[];
  locations: { id: number; name: string }[];
  teams?: { id: number; name: string }[];
  employees?: { id: number; employeeCode: string; fullName: string }[];
  filters: Record<string, string>;
}) {
  const router = useRouter();
  const [local, setLocal] = useState({
    q: filters.q ?? "",
    departmentId: filters.departmentId ?? "",
    locationId: filters.locationId ?? "",
    teamId: filters.teamId ?? "",
    statusCode: filters.statusCode ?? "",
    preset: filters.preset ?? "",
    from: filters.from ?? "",
    to: filters.to ?? "",
  });

  function apply() {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(local)) if (value) params.set(key, value);
    if (filters.employeeId) params.set("employeeId", filters.employeeId);
    router.push(`/dashboard/reports?${params.toString()}`);
  }

  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Filter className="h-4 w-4 text-slate-400" /> Export filters
        </h2>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setLocal({ q: "", departmentId: "", locationId: "", teamId: "", statusCode: "", preset: "", from: "", to: "" });
            router.push("/dashboard/reports");
          }}
        >
          <X className="h-3.5 w-3.5" /> Reset
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          placeholder="Employee ID, name, father or mobile"
          value={local.q}
          onChange={(e) => setLocal({ ...local, q: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && apply()}
        />
        <Select value={local.departmentId} onChange={(e) => setLocal({ ...local, departmentId: e.target.value })}>
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </Select>
        <Select value={local.locationId} onChange={(e) => setLocal({ ...local, locationId: e.target.value })}>
          <option value="">All locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </Select>
        <Select value={local.teamId} onChange={(e) => setLocal({ ...local, teamId: e.target.value })}>
          <option value="">All teams</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </Select>
        <Select value={local.statusCode} onChange={(e) => setLocal({ ...local, statusCode: e.target.value })}>
          <option value="">All employee statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="ON_LEAVE">On leave</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="TRANSFERRED">Transferred</option>
          <option value="DISABLED">Disabled</option>
          <option value="RESIGNED">Resigned</option>
          <option value="TERMINATED">Terminated</option>
        </Select>
        <div>
          <label className="field-label text-xs">Date range (IST)</label>
          <DateRangePresets
            compact
            preset={local.preset}
            from={local.from}
            to={local.to}
            onChange={(next) => setLocal({ ...local, ...next })}
          />
        </div>
      </div>
      <div className="mt-3">
        <Button size="sm" onClick={apply}>Apply filters</Button>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Filters apply to every export below. Sensitive identifiers remain masked according to your permissions.
      </p>
    </div>
  );
}
