"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { todayIst, type DateMode } from "@bsc/backend/lib/date";
import { getMasterCategoryMeta, type DynamicMasterCategory } from "@bsc/backend/lib/dynamic-masters-shared";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { DateModeField } from "./date-mode-field";
import { Dialog, DialogContent } from "./dialog";
import { Field, Input, Select, Textarea } from "./input";

export type DynamicOption = {
  id: number;
  name: string;
  code: string | null;
  locationCode: string | null;
};

const HEADERS = { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" };

/**
 * Reusable searchable master-data dropdown with inline "+ Add New {Label}"
 * modal backed by /api/masters/dynamic (MySQL).
 */
export function DynamicMasterSelect({
  category,
  label,
  value,
  onChange,
  locations = [],
  placeholder,
  required = false,
  canCreate = true,
  hint,
  error,
}: {
  category: DynamicMasterCategory;
  label?: string;
  value: string;
  onChange: (nextName: string, item?: DynamicOption) => void;
  locations?: { id: number; code: string; name: string }[];
  placeholder?: string;
  required?: boolean;
  canCreate?: boolean;
  hint?: string;
  error?: string;
}) {
  const meta = getMasterCategoryMeta(category);
  const displayLabel = label ?? meta.label;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<DynamicOption[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);

  // Add-new modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formName, setFormName] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formLocationId, setFormLocationId] = useState("");
  const [formActive, setFormActive] = useState("true");
  const [formDate, setFormDate] = useState(todayIst());
  const [formDateMode, setFormDateMode] = useState<DateMode>("AUTO");
  const [duplicateItem, setDuplicateItem] = useState<DynamicOption | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const sp = new URLSearchParams({ category, limit: "60" });
        if (q.trim()) sp.set("q", q.trim());
        const res = await fetch(`/api/masters/dynamic?${sp.toString()}`, {
          signal: ctrl.signal,
          headers: { "x-requested-with": "bsc-hrms" },
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          if (!ctrl.signal.aborted && Array.isArray(data.items)) {
            setItems(data.items);
          }
        }
      } catch {
        // aborted or transient network error
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, q, category]);

  function openAddModal() {
    setFormName(q.trim());
    setFormCode("");
    setFormDesc("");
    setFormLocationId("");
    setFormActive("true");
    setFormDate(todayIst());
    setFormDateMode("AUTO");
    setDuplicateItem(null);
    setFormError(null);
    setOpen(false);
    setModalOpen(true);
  }

  async function saveNew(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = formName.trim();
    if (!trimmed) {
      setFormError(`${displayLabel} name is required`);
      return;
    }
    setSaving(true);
    setFormError(null);
    setDuplicateItem(null);
    try {
      const res = await fetch("/api/masters/dynamic", {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({
          category,
          name: trimmed,
          code: formCode.trim() || null,
          description: formDesc.trim() || null,
          locationId: formLocationId ? Number(formLocationId) : null,
          isActive: formActive === "true",
          businessDate: formDate,
          dateMode: formDateMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data?.details?.existing) {
        setDuplicateItem(data.details.existing);
        setFormError(data.error ?? `This ${displayLabel.toLowerCase()} already exists.`);
        return;
      }
      if (!res.ok) {
        setFormError(data?.error ?? `Could not save ${displayLabel.toLowerCase()}`);
        return;
      }
      const created: DynamicOption = data.item;
      setItems((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
      onChange(created.name, created);
      toast.success(`${displayLabel} "${created.name}" saved to database`);
      setModalOpen(false);
      setQ("");
    } catch {
      setFormError(`Could not save ${displayLabel.toLowerCase()}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Field label={displayLabel} required={required} hint={hint} error={error}>
      <div ref={boxRef} className="relative">
        <div className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left focus:outline-none"
          >
            <span className={cn("truncate", !value && "text-slate-400")}>
              {value || placeholder || `Select ${displayLabel.toLowerCase()}`}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          </button>
          {value ? (
            <button
              type="button"
              onClick={() => onChange("")}
              aria-label={`Clear ${displayLabel}`}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {open ? (
          <div className="absolute z-30 mt-1 w-full rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="border-b border-slate-100 p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={`Search ${displayLabel.toLowerCase()}...`}
                  className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none"
                  autoFocus
                />
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto p-1">
              {loading && items.length === 0 ? (
                <p className="flex items-center justify-center gap-2 py-4 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
                </p>
              ) : items.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">No results found</p>
              ) : (
                items.map((item) => {
                  const selected = value.toLowerCase() === item.name.toLowerCase();
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onChange(item.name, item);
                        setOpen(false);
                        setQ("");
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors",
                        selected ? "bg-brand-50 font-semibold text-brand-800" : "text-slate-700 hover:bg-slate-50",
                      )}
                    >
                      <span className="truncate">
                        {item.name}
                        {item.code ? <span className="ml-1.5 text-[11px] text-slate-400">({item.code})</span> : null}
                      </span>
                      {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-brand-600" /> : null}
                    </button>
                  );
                })
              )}
            </div>

            {canCreate ? (
              <div className="border-t border-slate-100 bg-slate-50/70 p-1.5">
                <button
                  type="button"
                  onClick={openAddModal}
                  className="flex w-full items-center gap-1.5 rounded-md px-2.5 py-1.5 text-left text-xs font-semibold text-brand-700 hover:bg-brand-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Add New {displayLabel}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent
          title={`Add New ${displayLabel}`}
          description={`Save a new ${displayLabel.toLowerCase()} permanently in the MySQL database.`}
          className="max-w-md"
        >
          <form onSubmit={saveNew} className="space-y-4">
            <Field label={`${displayLabel} Name`} required error={formError ?? undefined}>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder={`Enter ${displayLabel.toLowerCase()} name`}
                autoFocus
              />
            </Field>

            {duplicateItem ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <span>Existing: <strong>{duplicateItem.name}</strong></span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onChange(duplicateItem.name, duplicateItem);
                    setModalOpen(false);
                  }}
                >
                  Select existing
                </Button>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={`${displayLabel} Code`} hint="Auto-generated if blank">
                <Input value={formCode} onChange={(e) => setFormCode(e.target.value)} placeholder={`e.g. ${meta.codePrefix}-0001`} />
              </Field>
              <Field label="Status">
                <Select value={formActive} onChange={(e) => setFormActive(e.target.value)}>
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </Select>
              </Field>
            </div>

            {locations.length > 0 ? (
              <Field label="Store / Scope" hint="Global is available across BEL, DAV & SHI">
                <Select value={formLocationId} onChange={(e) => setFormLocationId(e.target.value)}>
                  <option value="">Global (All Locations)</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}

            <DateModeField
              label="Creation Date"
              value={formDate}
              mode={formDateMode}
              onChange={setFormDate}
              onModeChange={setFormDateMode}
            />

            <Field label="Description">
              <Textarea value={formDesc} onChange={(e) => setFormDesc(e.target.value)} placeholder="Optional notes" />
            </Field>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saving}>
                Save {displayLabel}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Field>
  );
}
