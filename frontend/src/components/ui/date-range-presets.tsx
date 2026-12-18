"use client";

import { DATE_PRESETS, DATE_PRESET_LABELS, resolveDatePresetRange, type DatePreset } from "@bsc/backend/lib/date";
import { cn } from "@/lib/utils";
import { Input } from "./input";

export function DateRangePresets({
  preset,
  from,
  to,
  onChange,
  compact = false,
}: {
  preset: DatePreset | "" | string;
  from: string;
  to: string;
  onChange: (next: { preset: DatePreset | ""; from: string; to: string }) => void;
  compact?: boolean;
}) {
  function selectPreset(nextPreset: DatePreset | "") {
    if (!nextPreset) {
      onChange({ preset: "", from: "", to: "" });
      return;
    }
    if (nextPreset === "custom") {
      onChange({ preset: "custom", from, to });
      return;
    }
    const range = resolveDatePresetRange(nextPreset);
    onChange({ preset: nextPreset, from: range.from, to: range.to });
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date range presets">
        <button
          type="button"
          onClick={() => selectPreset("")}
          aria-pressed={!preset && !from && !to}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors",
            !preset && !from && !to
              ? "bg-brand-700 text-white ring-brand-700"
              : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
          )}
        >
          All Dates
        </button>
        {DATE_PRESETS.map((p) => {
          const active = preset === p;
          return (
            <button
              key={p}
              type="button"
              onClick={() => selectPreset(p)}
              aria-pressed={active}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors",
                active
                  ? "bg-brand-700 text-white ring-brand-700"
                  : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
              )}
            >
              {DATE_PRESET_LABELS[p]}
            </button>
          );
        })}
      </div>

      {preset === "custom" || (!preset && (from || to)) ? (
        <div className={cn("grid gap-2", compact ? "grid-cols-2" : "sm:grid-cols-2 max-w-md")}>
          <div>
            <label className="field-label text-xs">From Date</label>
            <Input
              type="date"
              className="h-9"
              value={from}
              max={to || undefined}
              onChange={(e) => onChange({ preset: "custom", from: e.target.value, to })}
            />
          </div>
          <div>
            <label className="field-label text-xs">To Date</label>
            <Input
              type="date"
              className="h-9"
              value={to}
              min={from || undefined}
              onChange={(e) => onChange({ preset: "custom", from, to: e.target.value })}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
