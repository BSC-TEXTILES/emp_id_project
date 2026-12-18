"use client";

import { useEffect, useState } from "react";
import { Calendar, Lock, RefreshCw } from "lucide-react";
import { formatDisplayDate, todayIst, type DateMode } from "@bsc/backend/lib/date";
import { cn } from "@/lib/utils";
import { Input } from "./input";

/**
 * Reusable Automatic / Manual date control backed by the server's Asia/Kolkata clock.
 * - New records default to AUTO with today's authoritative IST date.
 * - Existing records preserve their saved date and default to MANUAL unless changed.
 * - Switching from MANUAL back to AUTO refreshes the date from /api/system/date.
 */
export function DateModeField({
  label = "Record date",
  value,
  mode,
  onChange,
  onModeChange,
  canManual = true,
  maxDate,
  minDate,
  required = false,
  error,
  hint,
  id,
}: {
  label?: string;
  value: string;
  mode: DateMode;
  onChange: (nextIsoDate: string) => void;
  onModeChange: (nextMode: DateMode) => void;
  canManual?: boolean;
  maxDate?: string;
  minDate?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  id?: string;
}) {
  const [syncing, setSyncing] = useState(false);

  async function refreshFromServer() {
    setSyncing(true);
    try {
      const res = await fetch("/api/system/date", {
        headers: { "x-requested-with": "bsc-hrms" },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.isoDate === "string") {
          onChange(data.isoDate);
          return;
        }
      }
      onChange(todayIst());
    } catch {
      onChange(todayIst());
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    if (mode === "AUTO" && !value) {
      void refreshFromServer();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  function selectMode(next: DateMode) {
    if (next === "MANUAL" && !canManual) return;
    onModeChange(next);
    if (next === "AUTO") {
      void refreshFromServer();
    }
  }

  const resolvedMax = maxDate ?? todayIst();

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="field-label mb-0" htmlFor={id}>
          {label}{" "}
          {required ? (
            <span className="text-red-500">*</span>
          ) : (
            <span className="text-xs font-normal text-slate-400">(IST · DD-MM-YYYY)</span>
          )}
        </label>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs" role="group" aria-label="Date mode">
          <button
            type="button"
            onClick={() => selectMode("AUTO")}
            aria-pressed={mode === "AUTO"}
            className={cn(
              "rounded-md px-2.5 py-1 font-medium transition-colors",
              mode === "AUTO" ? "bg-brand-700 text-white" : "text-slate-600 hover:text-slate-900",
            )}
          >
            Automatic
          </button>
          <button
            type="button"
            disabled={!canManual}
            onClick={() => selectMode("MANUAL")}
            aria-pressed={mode === "MANUAL"}
            title={canManual ? "Select or edit date manually" : "You do not have permission for manual dates"}
            className={cn(
              "rounded-md px-2.5 py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              mode === "MANUAL" ? "bg-brand-700 text-white" : "text-slate-600 hover:text-slate-900",
            )}
          >
            Manual
          </button>
        </div>
      </div>

      {mode === "AUTO" ? (
        <div className="flex h-10 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800">
          <span className="inline-flex items-center gap-2 font-medium tabular-nums">
            <Calendar className="h-4 w-4 text-brand-600" />
            {value ? formatDisplayDate(value) : "Detecting IST date…"}
          </span>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="hidden sm:inline">Asia/Kolkata</span>
            <button
              type="button"
              onClick={() => void refreshFromServer()}
              disabled={syncing}
              title="Refresh date from server"
              className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
            </button>
          </div>
        </div>
      ) : (
        <div className="relative">
          <Input
            id={id}
            type="date"
            value={value}
            min={minDate}
            max={resolvedMax}
            disabled={!canManual}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={Boolean(error)}
          />
          {!canManual ? <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /> : null}
        </div>
      )}

      {hint && !error ? (
        <p className="field-hint">
          {hint} {value ? `(${formatDisplayDate(value)})` : ""}
        </p>
      ) : null}
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  );
}
