"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";

export type ComboOption = { value: string; label: string; hint?: string; group?: string };

/**
 * Searchable single-select combobox with full keyboard support.
 * Used for store, floor, department, section and subsection selection.
 */
export function ComboSelect({
  value,
  options,
  onChange,
  placeholder = "Select",
  disabled,
  emptyLabel,
  id,
  className,
  size = "md",
}: {
  value: string;
  options: ComboOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Optional entry that clears the selection (e.g. "All stores"). */
  emptyLabel?: string;
  id?: string;
  className?: string;
  size?: "md" | "sm";
}) {
  const generatedId = useId();
  const listboxId = `${id ?? generatedId}-listbox`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const allOptions = useMemo<ComboOption[]>(() => {
    const list = emptyLabel !== undefined ? [{ value: "", label: emptyLabel }, ...options] : options;
    return list;
  }, [emptyLabel, options]);

  const selected = allOptions.find((option) => option.value === value);
  const display = open ? query : selected?.label ?? "";

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return allOptions;
    return allOptions.filter(
      (option) =>
        option.label.toLowerCase().includes(term) ||
        (option.hint ?? "").toLowerCase().includes(term) ||
        (option.group ?? "").toLowerCase().includes(term),
    );
  }, [allOptions, query]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (container.current && !container.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) setHighlighted(0);
  }, [open, query]);

  function choose(option: ComboOption) {
    onChange(option.value);
    setOpen(false);
    setQuery("");
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlighted((index) => Math.min(filtered.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      if (open && filtered[highlighted]) {
        event.preventDefault();
        choose(filtered[highlighted]);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
      setQuery("");
    } else if (event.key === "Tab") {
      setOpen(false);
      setQuery("");
    }
  }

  const inputClasses = cn(
    "w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:cursor-not-allowed disabled:bg-slate-50",
    size === "sm" ? "h-9" : "h-10",
    className,
  );

  return (
    <div className="relative" ref={container}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        id={id}
        ref={input}
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[highlighted] ? `${listboxId}-${highlighted}` : undefined}
        autoComplete="off"
        disabled={disabled}
        value={display}
        placeholder={selected ? selected.label : placeholder}
        onFocus={() => {
          if (!disabled) {
            setOpen(true);
            setQuery("");
          }
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={inputClasses}
      />
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />

      {open ? (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full animate-menu-in overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-overlay"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-sm text-slate-500">No matches</li>
          ) : (
            filtered.map((option, index) => (
              <li key={`${option.value}-${option.label}`} id={`${listboxId}-${index}`} role="option" aria-selected={option.value === value}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                  onMouseEnter={() => setHighlighted(index)}
                  className={cn(
                    "flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-sm",
                    index === highlighted ? "bg-brand-50 text-brand-900" : "text-slate-700",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{option.label}</span>
                    {option.hint ? <span className="block truncate text-xs text-slate-500">{option.hint}</span> : null}
                  </span>
                  {option.value === value ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" /> : null}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
