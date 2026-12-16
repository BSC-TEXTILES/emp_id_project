"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type SearchableNavItem = {
  href: string;
  label: string;
  icon: React.ElementType;
};

type EmployeeHit = {
  id: number;
  employeeCode: string;
  fullName: string;
  statusCode: string;
  designation: string | null;
  department: string | null;
  team: string | null;
  section: string | null;
  location: string | null;
  locationCode: string | null;
  photoUrl: string;
};

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-amber-200/80 px-0.5 text-slate-950">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export function SidebarSearch({
  collapsed,
  navItems,
  onExpandRequest,
  onNavigate,
}: {
  collapsed: boolean;
  navItems: SearchableNavItem[];
  onExpandRequest: () => void;
  onNavigate: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [employees, setEmployees] = useState<EmployeeHit[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  const trimmed = query.trim();

  const matchingModules = useMemo(() => {
    if (!trimmed) return [];
    const lower = trimmed.toLowerCase();
    return navItems.filter((item) => item.label.toLowerCase().includes(lower)).slice(0, 5);
  }, [navItems, trimmed]);

  useEffect(() => {
    if (!trimmed) {
      setEmployees([]);
      setSearchError(null);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setSearchError(null);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: ctrl.signal,
          headers: { "x-requested-with": "bsc-hrms" },
          cache: "no-store",
        });
        if (!res.ok) {
          if (!ctrl.signal.aborted) {
            setEmployees([]);
            setSearchError(res.status === 429 ? "Too many searches. Please wait a moment." : "Could not load search results.");
          }
          return;
        }
        const data = await res.json();
        if (!ctrl.signal.aborted) {
          setEmployees(Array.isArray(data.employees) ? data.employees : []);
          setSearchError(null);
        }
      } catch {
        if (!ctrl.signal.aborted) {
          setSearchError("Search connection failed.");
        }
      } finally {
        if (!ctrl.signal.aborted) {
          setLoading(false);
        }
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [trimmed]);

  const combined = useMemo(() => {
    const entries: Array<{ kind: "employee"; href: string; item: EmployeeHit } | { kind: "module"; href: string; item: SearchableNavItem }> = [];
    for (const emp of employees) entries.push({ kind: "employee", href: `/dashboard/employees/${emp.id}`, item: emp });
    for (const mod of matchingModules) entries.push({ kind: "module", href: mod.href, item: mod });
    return entries;
  }, [employees, matchingModules]);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmed, combined.length]);

  function selectHref(href: string) {
    setOpen(false);
    setQuery("");
    onNavigate();
    router.push(href);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
      setOpen(true);
      return;
    }
    if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (combined.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % combined.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + combined.length) % combined.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = combined[activeIndex];
      if (target) selectHref(target.href);
    }
  }

  if (collapsed) {
    return (
      <div className="px-3 pt-3 pb-1">
        <button
          type="button"
          onClick={() => {
            onExpandRequest();
            setTimeout(() => inputRef.current?.focus(), 120);
          }}
          title="Search employees & modules"
          aria-label="Search employees and modules"
          className="flex w-full items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
        >
          <Search className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative px-3 pt-3 pb-1">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => trimmed && setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search name, ID, team, module..."
          aria-label="Global sidebar search"
          className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setEmployees([]);
              setOpen(false);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-3 w-3" />
          </button>
        ) : null}
      </div>

      {open && trimmed ? (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-3 right-3 top-full z-40 mt-1.5 max-h-80 min-w-[280px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
            {loading && combined.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-xs text-slate-400">Searching...</p>
            ) : searchError && combined.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-xs text-red-600">{searchError}</p>
            ) : combined.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-xs text-slate-500">
                No matching employees or modules found.
              </p>
            ) : (
              <div className="space-y-1">
                {employees.length > 0 ? (
                  <div>
                    <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Employees
                    </p>
                    {employees.map((emp, idx) => {
                      const active = activeIndex === idx;
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          onClick={() => selectHref(`/dashboard/employees/${emp.id}`)}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors",
                            active ? "bg-brand-50 text-brand-900" : "hover:bg-slate-50",
                          )}
                        >
                          <img
                            src={emp.photoUrl}
                            alt={emp.fullName}
                            className="h-7 w-7 shrink-0 rounded-full border border-slate-200 object-cover object-top bg-slate-100"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-slate-800">
                              <Highlight text={emp.fullName} query={trimmed} />
                            </p>
                            <p className="truncate text-[10px] text-slate-500">
                              <Highlight text={emp.employeeCode} query={trimmed} />
                              {emp.locationCode ? ` · ${emp.locationCode}` : ""}
                              {emp.team || emp.department ? ` · ${emp.team || emp.department}` : ""}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {matchingModules.length > 0 ? (
                  <div>
                    <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Modules
                    </p>
                    {matchingModules.map((mod, mIdx) => {
                      const idx = employees.length + mIdx;
                      const active = activeIndex === idx;
                      const Icon = mod.icon;
                      return (
                        <button
                          key={mod.href}
                          type="button"
                          onClick={() => selectHref(mod.href)}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                            active ? "bg-brand-50 text-brand-900" : "text-slate-700 hover:bg-slate-50",
                          )}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="truncate font-medium">
                            <Highlight text={mod.label} query={trimmed} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
