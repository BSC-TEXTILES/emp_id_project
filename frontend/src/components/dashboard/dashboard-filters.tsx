"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

export function DashboardFilters({
  departments,
  locations,
  filters,
}: {
  departments: { id: number; name: string }[];
  locations: { id: number; name: string }[];
  filters: Record<string, string>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  function apply(next: Record<string, string>) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    router.push(`/dashboard?${params.toString()}`);
  }

  return (
    <div>
      <Button variant="outline" size="sm" onClick={() => setOpen((v) => !v)}>
        <SlidersHorizontal className="h-4 w-4" /> Filters
      </Button>
      {open ? (
        <div className="card mt-2 w-[min(92vw,380px)] space-y-3 p-4">
          <Select value={filters.locationId ?? ""} onChange={(e) => apply({ locationId: e.target.value })}>
            <option value="">All locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </Select>
          <Select value={filters.departmentId ?? ""} onChange={(e) => apply({ departmentId: e.target.value })}>
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="field-label text-xs">Registrations from</label>
              <Input type="date" className="h-9" value={filters.from ?? ""} onChange={(e) => apply({ from: e.target.value })} />
            </div>
            <div>
              <label className="field-label text-xs">To</label>
              <Input type="date" className="h-9" value={filters.to ?? ""} onChange={(e) => apply({ to: e.target.value })} />
            </div>
          </div>
          <Button size="sm" variant="ghost" onClick={() => router.push("/dashboard")}>
            <X className="h-3.5 w-3.5" /> Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
