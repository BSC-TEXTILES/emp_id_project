"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CornerDownLeft, Loader2, Search, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

export type PaletteItem = { href: string; label: string; group: string; icon: React.ElementType };

type EmployeeHit = {
  id: number;
  employeeCode: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  team: string | null;
  locationCode: string | null;
  photoUrl: string;
};

type Entry = { key: string; href: string; kind: "employee"; item: EmployeeHit } | { key: string; href: string; kind: "page"; item: PaletteItem };

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  const idx = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded-sm bg-amber-100 px-0.5 text-inherit">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

/**
 * Global search (Ctrl/⌘ K): employees from /api/search (already limited to the
 * caller's data scope) and the pages the user may open. Fully keyboard driven.
 */
export function CommandPalette({ open, onOpenChange, pages, canSearchEmployees }: { open: boolean; onOpenChange: (open: boolean) => void; pages: PaletteItem[]; canSearchEmployees: boolean }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [employees, setEmployees] = useState<EmployeeHit[]>([]);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const trimmed = query.trim();

  useEffect(() => {
    if (!open) {
      setQuery("");
      setEmployees([]);
      setSearchMessage(null);
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!trimmed || !canSearchEmployees) {
      setEmployees([]);
      setSearchMessage(null);
      setLoading(false);
      setError(null);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal, headers: { "x-requested-with": "bsc-hrms" }, cache: "no-store" });
        if (!res.ok) {
          setEmployees([]);
          setSearchMessage(null);
          setError(res.status === 429 ? "Too many searches. Wait a moment and try again." : res.status === 403 ? null : "Employee search is unavailable right now.");
          return;
        }
        const data = (await res.json()) as { employees?: EmployeeHit[]; message?: string | null };
        setEmployees(Array.isArray(data.employees) ? data.employees.slice(0, 8) : []);
        setSearchMessage(data.message ?? null);
        setError(null);
      } catch {
        if (!ctrl.signal.aborted) setError("Employee search is unavailable right now.");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [trimmed, canSearchEmployees]);

  const entries = useMemo<Entry[]>(() => {
    const lower = trimmed.toLowerCase();
    const matched = trimmed
      ? pages.filter((p) => p.label.toLowerCase().includes(lower) || p.group.toLowerCase().includes(lower)).slice(0, 8)
      : pages.slice(0, 8);
    return [
      ...employees.map((e) => ({ key: `e${e.id}`, href: `/dashboard/employees/${e.id}`, kind: "employee" as const, item: e })),
      ...matched.map((p) => ({ key: `p${p.href}`, href: p.href, kind: "page" as const, item: p })),
    ];
  }, [employees, pages, trimmed]);

  useEffect(() => setActive(0), [trimmed, entries.length]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function go(href: string) {
    onOpenChange(false);
    router.push(href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!entries.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % entries.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + entries.length) % entries.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = entries[active];
      if (target) go(target.href);
    }
  }

  const employeeEntries = entries.filter((e) => e.kind === "employee");
  const pageEntries = entries.filter((e) => e.kind === "page");

  const row = (entry: Entry, index: number) => {
    const selected = index === active;
    return (
      <button
        key={entry.key}
        type="button"
        role="option"
        aria-selected={selected}
        data-index={index}
        onMouseMove={() => setActive(index)}
        onClick={() => go(entry.href)}
        className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-fast", selected ? "bg-slate-100" : "hover:bg-slate-50")}
      >
        {entry.kind === "employee" ? (
          <>
            <img src={entry.item.photoUrl} alt="" className="h-8 w-8 shrink-0 rounded-full border border-slate-200 bg-slate-100 object-cover object-top" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900">
                <Highlight text={entry.item.fullName} query={trimmed} />
              </span>
              <span className="block truncate text-xs text-slate-500">
                <Highlight text={entry.item.employeeCode} query={trimmed} />
                {entry.item.locationCode ? ` · ${entry.item.locationCode}` : ""}
                {entry.item.designation || entry.item.department ? ` · ${entry.item.designation ?? entry.item.department}` : ""}
              </span>
            </span>
          </>
        ) : (
          <>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500">
              <entry.item.icon className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900">
                <Highlight text={entry.item.label} query={trimmed} />
              </span>
              <span className="block truncate text-xs text-slate-500">{entry.item.group}</span>
            </span>
          </>
        )}
        {selected ? <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden /> : null}
      </button>
    );
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay/40 backdrop-blur-[2px] data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
        <DialogPrimitive.Content
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-overlay data-[state=open]:animate-menu-in"
        >
          <DialogPrimitive.Title className="sr-only">Search</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Search employees and pages. Use the arrow keys to choose and Enter to open.</DialogPrimitive.Description>
          <div className="flex items-center gap-3 border-b border-slate-200 px-4">
            {loading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" /> : <Search className="h-4 w-4 shrink-0 text-slate-400" />}
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={canSearchEmployees ? "Search employees by name or ID, or jump to a page…" : "Jump to a page…"}
              aria-label="Search"
              role="combobox"
              aria-expanded
              aria-controls="command-palette-list"
              className="h-14 w-full bg-transparent text-[0.9375rem] text-slate-900 outline-none placeholder:text-slate-400"
            />
            <kbd className="hidden shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-2xs font-medium text-slate-500 sm:block">Esc</kbd>
          </div>
          <div id="command-palette-list" ref={listRef} role="listbox" className="max-h-[min(60vh,26rem)] overflow-y-auto overscroll-contain p-2">
            {error ? <p className="px-3 py-2 text-xs text-red-600">{error}</p> : null}
            {!loading && !error && trimmed && canSearchEmployees && employees.length === 0 && searchMessage ? (
              <div className="mx-2 mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <span className="font-semibold">Exact employee lookup:</span> {searchMessage}
              </div>
            ) : null}
            {employeeEntries.length ? (
              <div className="pb-1">
                <p className="eyebrow px-2.5 pb-1 pt-1.5">Employees</p>
                {employeeEntries.map((e) => row(e, entries.indexOf(e)))}
              </div>
            ) : null}
            {pageEntries.length ? (
              <div>
                <p className="eyebrow px-2.5 pb-1 pt-1.5">{trimmed ? "Pages" : "Go to"}</p>
                {pageEntries.map((e) => row(e, entries.indexOf(e)))}
              </div>
            ) : null}
            {!entries.length && !loading ? (
              <div className="flex flex-col items-center px-6 py-10 text-center">
                <UserRound className="h-6 w-6 text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-700">No results for “{trimmed}”</p>
                <p className="mt-0.5 text-xs text-slate-500">Try an employee ID, part of a name or a page name.</p>
              </div>
            ) : null}
          </div>
          <div className="hidden items-center gap-4 border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-2xs text-slate-500 sm:flex">
            <span>
              <kbd className="font-sans font-semibold">↑ ↓</kbd> to move
            </span>
            <span>
              <kbd className="font-sans font-semibold">Enter</kbd> to open
            </span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
