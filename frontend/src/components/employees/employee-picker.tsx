"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Search, User, X } from "lucide-react";
import { Input } from "@/components/ui/input";

export type PickedEmployee = {
  id: number;
  employeeCode: string;
  fullName: string;
  mobile: string;
  department?: { name: string } | null;
  location?: { name: string } | null;
  designation?: { name: string } | null;
};

export function EmployeePicker({
  selectedId,
  selectedDisplay,
  onSelect,
  required = false,
  error,
  label = "Select Employee",
  placeholder = "Search by name, Employee ID (e.g. BSC-DVG-0001), or mobile...",
}: {
  selectedId?: number | null;
  selectedDisplay?: string | null;
  onSelect: (employee: PickedEmployee | null) => void;
  required?: boolean;
  error?: string;
  label?: string;
  placeholder?: string;
}) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<PickedEmployee[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [currentSelected, setCurrentSelected] = useState<PickedEmployee | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleSearch(val: string) {
    setQuery(val);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    if (!val.trim()) {
      setResults([]);
      setIsOpen(false);
      return;
    }

    debounceTimer.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/employees?q=${encodeURIComponent(val.trim())}&pageSize=15`);
        if (res.ok) {
          const data = await res.json();
          setResults(data.rows || []);
          setIsOpen(true);
        }
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    }, 300);
  }

  function handleSelect(emp: PickedEmployee) {
    setCurrentSelected(emp);
    onSelect(emp);
    setIsOpen(false);
    setQuery("");
  }

  function handleClear() {
    setCurrentSelected(null);
    onSelect(null);
    setQuery("");
    setResults([]);
  }

  const displayText = currentSelected
    ? `${currentSelected.fullName} (${currentSelected.employeeCode})`
    : selectedDisplay || null;

  return (
    <div className="space-y-1" ref={containerRef}>
      {label && (
        <label className="block text-xs font-semibold text-slate-700">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      )}

      {selectedId && displayText ? (
        <div className="flex items-center justify-between rounded-lg border border-slate-300 bg-slate-50/80 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 overflow-hidden">
            <User className="h-4 w-4 shrink-0 text-brand-600" />
            <span className="font-semibold text-slate-900 truncate" title={displayText}>
              {displayText}
            </span>
          </div>
          <button
            type="button"
            onClick={handleClear}
            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition-colors"
            title="Change Employee"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              type="text"
              className="pl-8 text-xs"
              placeholder={placeholder}
              value={query}
              onChange={(e) => handleSearch(e.target.value)}
              onFocus={() => {
                if (results.length > 0) setIsOpen(true);
              }}
            />
            {loading && (
              <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-slate-400" />
            )}
          </div>

          {isOpen && (
            <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-overlay">
              {results.length === 0 ? (
                <div className="p-3 text-center text-xs text-slate-500">
                  {loading ? "Searching employees..." : "No matching active employees found"}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 py-1 text-xs">
                  {results.map((emp) => (
                    <li key={emp.id}>
                      <button
                        type="button"
                        onClick={() => handleSelect(emp)}
                        className="flex w-full items-start justify-between px-3 py-2 text-left hover:bg-brand-50/60 transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {emp.fullName} <span className="font-mono text-brand-700 font-bold">({emp.employeeCode})</span>
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {emp.department?.name || "No Dept"} · {emp.location?.name || "All Locations"} · {emp.mobile}
                          </p>
                        </div>
                        {selectedId === emp.id && (
                          <Check className="h-4 w-4 text-brand-600 shrink-0 mt-0.5" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
