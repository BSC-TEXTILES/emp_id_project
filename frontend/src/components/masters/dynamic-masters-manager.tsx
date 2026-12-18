"use client";

import { useEffect, useState } from "react";
import { Download, Pencil, Plus, Power, Search } from "lucide-react";
import { toast } from "sonner";
import { formatDisplayDate, todayIst, type DateMode } from "@bsc/backend/lib/date";
import { DYNAMIC_MASTER_CATEGORIES, getMasterCategoryMeta, type DynamicMasterCategory } from "@bsc/backend/lib/dynamic-masters-shared";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { DateModeField } from "@/components/ui/date-mode-field";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";

type MasterRow = {
  id: number;
  category: string;
  name: string;
  code: string | null;
  description: string | null;
  locationId: number | null;
  locationCode: string | null;
  locationName: string | null;
  isActive: boolean;
  businessDate: string;
  dateMode: DateMode;
  createdByName: string | null;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
};

const HEADERS = { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" };

export function DynamicMastersManager({
  locations,
  canManage,
}: {
  locations: { id: number; code: string; name: string }[];
  canManage: boolean;
}) {
  const [category, setCategory] = useState<DynamicMasterCategory>("brand");
  const [q, setQ] = useState("");
  const [includeInactive, setIncludeInactive] = useState(true);
  const [items, setItems] = useState<MasterRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MasterRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [desc, setDesc] = useState("");
  const [locationId, setLocationId] = useState("");
  const [isActive, setIsActive] = useState("true");
  const [businessDate, setBusinessDate] = useState(todayIst());
  const [dateMode, setDateMode] = useState<DateMode>("AUTO");
  const [tick, setTick] = useState(0);

  const meta = getMasterCategoryMeta(category);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    const sp = new URLSearchParams({ category, limit: "250" });
    if (includeInactive) sp.set("includeInactive", "1");
    if (q.trim()) sp.set("q", q.trim());

    fetch(`/api/masters/dynamic?${sp.toString()}`, {
      signal: ctrl.signal,
      headers: { "x-requested-with": "bsc-hrms" },
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((d) => {
        if (!ctrl.signal.aborted) setItems(Array.isArray(d.items) ? d.items : []);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => ctrl.abort();
  }, [category, q, includeInactive, tick]);

  function openCreate() {
    setEditing(null);
    setName("");
    setCode("");
    setDesc("");
    setLocationId("");
    setIsActive("true");
    setBusinessDate(todayIst());
    setDateMode("AUTO");
    setModalOpen(true);
  }

  function openEdit(row: MasterRow) {
    setEditing(row);
    setName(row.name);
    setCode(row.code ?? "");
    setDesc(row.description ?? "");
    setLocationId(row.locationId ? String(row.locationId) : "");
    setIsActive(row.isActive ? "true" : "false");
    setBusinessDate(row.businessDate || todayIst());
    setDateMode(row.dateMode);
    setModalOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(`${meta.label} name is required`);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/masters/dynamic", {
        method: editing ? "PATCH" : "POST",
        headers: HEADERS,
        body: JSON.stringify({
          ...(editing ? { id: editing.id } : { category }),
          name: name.trim(),
          code: code.trim() || null,
          description: desc.trim() || null,
          locationId: locationId ? Number(locationId) : null,
          isActive: isActive === "true",
          businessDate,
          dateMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error ?? "Could not save record");
        return;
      }
      toast.success(editing ? `${meta.label} updated` : `${meta.label} created`);
      setModalOpen(false);
      setTick((t) => t + 1);
    } catch {
      toast.error("Failed to save record");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(row: MasterRow) {
    const res = await fetch("/api/masters/dynamic", {
      method: "PATCH",
      headers: HEADERS,
      body: JSON.stringify({ id: row.id, isActive: !row.isActive }),
    }).catch(() => null);
    if (!res?.ok) {
      toast.error("Could not update status");
      return;
    }
    toast.success(`${row.name} marked ${!row.isActive ? "Active" : "Inactive"}`);
    setTick((t) => t + 1);
  }

  function exportCsv() {
    const headers = ["ID", "Category", "Name", "Code", "Location", "Business Date", "Status", "Created By", "Description"];
    const rows = items.map((r) => [
      r.id,
      r.category,
      r.name,
      r.code ?? "",
      r.locationName ?? "Global",
      formatDisplayDate(r.businessDate),
      r.isActive ? "Active" : "Inactive",
      r.createdByName ?? "",
      r.description ?? "",
    ]);
    const esc = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = [headers, ...rows].map((row) => row.map(esc).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bsc-${category}-masters-${todayIst()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card className="mt-6">
      <CardHeader
        title="Dynamic Master Data (Brands, Categories & Attributes)"
        description="Manage company-wide and store-specific brands, categories, manufacturers, product types, colors, sizes, and vendors."
        action={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={exportCsv} disabled={items.length === 0}>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            {canManage ? (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" /> Add {meta.label}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="border-b border-slate-100 px-5 py-3 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {DYNAMIC_MASTER_CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setCategory(c.key)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors",
                category === c.key
                  ? "bg-brand-700 text-white ring-brand-700"
                  : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
              )}
            >
              {c.plural}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Search ${meta.plural.toLowerCase()}...`}
              className="h-9 pl-8 text-xs"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
              className="rounded accent-brand-600"
            />
            Show inactive records
          </label>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="table-head">
            <tr>
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5">Code</th>
              <th className="px-4 py-2.5">Scope</th>
              <th className="px-4 py-2.5">Business Date</th>
              <th className="px-4 py-2.5">Created By</th>
              <th className="px-4 py-2.5">Status</th>
              {canManage ? <th className="px-4 py-2.5 text-right">Actions</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                  Loading {meta.plural.toLowerCase()}…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                  No {meta.plural.toLowerCase()} found.
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="table-cell font-medium text-slate-900">
                    {row.name}
                    {row.description ? <p className="text-xs font-normal text-slate-500">{row.description}</p> : null}
                  </td>
                  <td className="table-cell font-mono text-xs text-slate-600">{row.code ?? "—"}</td>
                  <td className="table-cell text-xs">{row.locationName ? `${row.locationCode} · ${row.locationName}` : "Global (All Stores)"}</td>
                  <td className="table-cell text-xs tabular-nums">
                    {formatDisplayDate(row.businessDate)}
                    <span className="ml-1 text-[10px] text-slate-400">({row.dateMode})</span>
                  </td>
                  <td className="table-cell text-xs text-slate-600">{row.createdByName ?? "—"}</td>
                  <td className="table-cell">
                    <Badge tone={row.isActive ? "green" : "slate"}>{row.isActive ? "Active" : "Inactive"}</Badge>
                  </td>
                  {canManage ? (
                    <td className="table-cell text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => openEdit(row)} title={`Edit ${meta.label}`}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void toggleStatus(row)} title={row.isActive ? "Deactivate" : "Activate"}>
                          <Power className={cn("h-3.5 w-3.5", row.isActive ? "text-amber-600" : "text-emerald-600")} />
                        </Button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent
          title={editing ? `Edit ${meta.label}` : `Add New ${meta.label}`}
          description="Saved permanently to MySQL and immediately available in all dropdowns."
          className="max-w-md"
        >
          <form onSubmit={save} className="space-y-4">
            <Field label={`${meta.label} Name`} required>
              <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={`${meta.label} Code`} hint="Auto-generated if blank">
                <Input value={code} onChange={(e) => setCode(e.target.value)} />
              </Field>
              <Field label="Status">
                <Select value={isActive} onChange={(e) => setIsActive(e.target.value)}>
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </Select>
              </Field>
            </div>
            <Field label="Store / Scope">
              <Select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">Global (All Locations)</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} — {l.name}
                  </option>
                ))}
              </Select>
            </Field>
            <DateModeField label="Business Date" value={businessDate} mode={dateMode} onChange={setBusinessDate} onModeChange={setDateMode} />
            <Field label="Description">
              <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saving}>
                {editing ? "Save changes" : `Save ${meta.label}`}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
