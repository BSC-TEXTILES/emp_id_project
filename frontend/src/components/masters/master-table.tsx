"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export type MasterItem = { id: number | string; name: string; isActive: boolean; [key: string]: unknown };
export type MasterField = {
  key: string;
  label: string;
  type?: "text" | "number" | "select";
  required?: boolean;
  options?: { value: string | number; label: string }[];
  hint?: string;
};

export function MasterTable({
  type,
  title,
  description,
  items,
  idKey = "id",
  fields,
  columns,
  canManage,
  allowDelete = true,
  canDelete = false,
  addLabel = "Add item",
}: {
  type: string;
  title: string;
  description?: string;
  items: MasterItem[];
  idKey?: "id" | "code";
  fields: MasterField[];
  columns?: { key: string; label: string; render?: (item: MasterItem) => React.ReactNode }[];
  canManage: boolean;
  allowDelete?: boolean;
  /** Holds the masters.delete permission (checked again by the server). */
  canDelete?: boolean;
  addLabel?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<MasterItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MasterItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});

  function openCreate() {
    const initial: Record<string, string> = {};
    for (const field of fields) initial[field.key] = field.type === "number" ? "0" : "";
    setForm(initial);
    setEditing(null);
    setOpen(true);
  }

  function openEdit(item: MasterItem) {
    const initial: Record<string, string> = {};
    for (const field of fields) {
      const value = item[field.key];
      initial[field.key] = value === null || value === undefined ? "" : String(value);
    }
    setForm(initial);
    setEditing(item);
    setOpen(true);
  }

  async function save() {
    setSaving(true);
    const payload: Record<string, unknown> = { isActive: editing ? editing.isActive : true };
    for (const field of fields) {
      const value = form[field.key];
      if (value === undefined) continue;
      payload[field.key] = field.type === "number" ? Number(value || 0) : value;
    }
    const url = `/api/masters/${type}`;
    const res = await fetch(url, {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify(editing ? { ...payload, [idKey]: editing[idKey], id: editing.id } : payload),
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not save the item", {
        description: data?.fieldErrors ? Object.values(data.fieldErrors).join(", ") : undefined,
      });
      return;
    }
    toast.success(editing ? "Item updated" : "Item added");
    setOpen(false);
    router.refresh();
  }

  async function toggle(item: MasterItem) {
    const res = await fetch(`/api/masters/${type}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify({ id: item[idKey], name: item.name, isActive: !item.isActive, ...extraFields(item) }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const data = await res?.json().catch(() => ({}));
      toast.error(data?.error ?? "Could not update the item");
      return;
    }
    toast.success(item.isActive ? "Item deactivated" : "Item activated");
    router.refresh();
  }

  function extraFields(item: MasterItem): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const field of fields) {
      if (field.key === "name") continue;
      const value = item[field.key];
      out[field.key] = field.type === "number" ? Number(value ?? 0) : value ?? "";
    }
    return out;
  }

  return (
    <Card>
      <CardHeader
        title={title}
        description={description}
        action={
          canManage ? (
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" /> {addLabel}
            </Button>
          ) : null
        }
      />
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="table-head">
            <tr>
              <th className="px-4 py-2.5">Name</th>
              {(columns ?? []).map((c) => (
                <th key={c.key} className="px-4 py-2.5">{c.label}</th>
              ))}
              <th className="px-4 py-2.5">Status</th>
              {canManage ? <th className="px-4 py-2.5 text-right">Actions</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">No records yet.</td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={String(item[idKey])} className="hover:bg-slate-50/70">
                  <td className="table-cell font-medium text-slate-800">{item.name}</td>
                  {(columns ?? []).map((c) => (
                    <td key={c.key} className="table-cell">
                      {c.render ? c.render(item) : String(item[c.key] ?? "—")}
                    </td>
                  ))}
                  <td className="table-cell">
                    <Badge tone={item.isActive ? "green" : "slate"}>{item.isActive ? "Active" : "Inactive"}</Badge>
                  </td>
                  {canManage ? (
                    <td className="table-cell">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => toggle(item)}>
                          {item.isActive ? "Deactivate" : "Activate"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openEdit(item)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {allowDelete && canDelete ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={Number(item.employees ?? 0) > 0}
                            title={
                              Number(item.employees ?? 0) > 0
                                ? `Used by ${item.employees} employee(s) — deactivate instead`
                                : "Delete"
                            }
                            onClick={() => setDeleteTarget(item)}
                          >
                            <Trash2
                              className={`h-3.5 w-3.5 ${
                                Number(item.employees ?? 0) > 0 ? "text-slate-300" : "text-red-600"
                              }`}
                            />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={editing ? `Edit ${title.toLowerCase()}` : addLabel}>
          <div className="space-y-4">
            {fields.map((field) => (
              <Field key={field.key} label={field.label} required={field.required} hint={field.hint}>
                {field.type === "select" ? (
                  <Select value={form[field.key] ?? ""} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}>
                    <option value="">Select</option>
                    {(field.options ?? []).map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    type={field.type === "number" ? "number" : "text"}
                    value={form[field.key] ?? ""}
                    onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}
                  />
                )}
              </Field>
            ))}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={save} loading={saving}>{editing ? "Save changes" : "Add"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        recordType={title.replace(/s$/, "")}
        recordName={String(deleteTarget?.name ?? "")}
        recordId={String(deleteTarget?.[idKey] ?? "")}
        endpoint={`/api/masters/${type}?id=${encodeURIComponent(String(deleteTarget?.[idKey] ?? ""))}`}
        consequences={["Items used by employees or registrations cannot be deleted; deactivate them instead."]}
        onDeleted={() => {
          setDeleteTarget(null);
          router.refresh();
        }}
      />
    </Card>
  );
}
