"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateRangePresets } from "@/components/ui/date-range-presets";
import { Select } from "@/components/ui/input";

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
  const rootRef = useRef<HTMLDivElement>(null);
  const activeCount = Object.values(filters).filter(Boolean).length;

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function apply(next: Record<string, string>) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    const qs = params.toString();
    router.push(qs ? `/dashboard?${qs}` : "/dashboard");
  }

  return (
    <div ref={rootRef} className="relative">
      <Button
        variant="outline"
        size="sm"
        className="h-9"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <SlidersHorizontal className="h-4 w-4" /> Filters
        {activeCount ? (
          <span className="ml-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand-700 px-1 text-2xs font-semibold text-white tabular-nums">
            {activeCount}
          </span>
        ) : null}
      </Button>
      {open ? (
        <div
          role="dialog"
          aria-label="Dashboard filters"
          className="absolute right-0 top-full z-30 mt-2 w-[min(92vw,360px)] origin-top-right animate-menu-in space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-overlay"
        >
          <div>
            <label className="field-label text-xs" htmlFor="dash-filter-location">Location</label>
            <Select id="dash-filter-location" className="h-9" value={filters.locationId ?? ""} onChange={(e) => apply({ locationId: e.target.value })}>
              <option value="">All locations</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="field-label text-xs" htmlFor="dash-filter-department">Department</label>
            <Select id="dash-filter-department" className="h-9" value={filters.departmentId ?? ""} onChange={(e) => apply({ departmentId: e.target.value })}>
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="field-label text-xs">Registration date range (IST)</label>
            <DateRangePresets
              compact
              preset={filters.preset ?? ""}
              from={filters.from ?? ""}
              to={filters.to ?? ""}
              onChange={(next) => apply({ preset: next.preset, from: next.from, to: next.to })}
            />
          </div>
          <div className="flex justify-end border-t border-slate-100 pt-3">
            <Button
              size="sm"
              variant="ghost"
              disabled={!activeCount}
              onClick={() => {
                setOpen(false);
                router.push("/dashboard");
              }}
            >
              <X className="h-3.5 w-3.5" /> Clear filters
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
