"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Lock, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PermissionMatrix } from "./permission-matrix";
import { ALL_GRANTS, type Grant } from "@bsc/backend/lib/modules";
import { cn } from "@/lib/utils";

type Role = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  grants: Grant[];
  users: { id: number; name: string; email: string; status: string }[];
};

const HEADERS = { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" };

export function RolesManager({ roles, actor }: { roles: Role[]; actor: { roleId: number; roleCode: string; grants: Grant[] } }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(roles[0]?.id ?? 0);
  const selected = roles.find((r) => r.id === selectedId) ?? roles[0];
  const [draft, setDraft] = useState<{ id: number; name: string; description: string; grants: Grant[] } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ name: "", description: "", copyFromId: "" });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const isSuper = actor.roleCode === "SUPER_ADMIN";
  const locked = useMemo(() => (isSuper ? new Set<Grant>() : new Set(ALL_GRANTS.filter((g) => !actor.grants.includes(g)))), [isSuper, actor.grants]);

  if (!selected) return null;
  const current = draft && draft.id === selected.id ? draft : { id: selected.id, name: selected.name, description: selected.description ?? "", grants: selected.grants };
  const dirty = !!draft && draft.id === selected.id;
  const readOnly = selected.code === "SUPER_ADMIN" || (selected.id === actor.roleId && !isSuper);

  async function request(url: string, method: string, body?: unknown) {
    setSaving(true);
    const res = await fetch(url, { method, headers: HEADERS, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res?.ok) {
      toast.error(data?.error ?? "Request failed", { description: data?.fieldErrors ? Object.values(data.fieldErrors).join(", ") : undefined });
      return null;
    }
    return data;
  }

  async function saveRole() {
    const ok = await request(`/api/roles/${selected.id}`, "PATCH", { name: current.name, description: current.description, grants: current.grants });
    if (!ok) return;
    toast.success("Role saved. Every user with this role gets the change on their next action.");
    setDraft(null);
    router.refresh();
  }

  async function createRole() {
    const data = await request("/api/roles", "POST", {
      name: createForm.name,
      description: createForm.description || null,
      copyFromId: createForm.copyFromId ? Number(createForm.copyFromId) : undefined,
    });
    if (!data) return;
    toast.success("Role created");
    setCreateOpen(false);
    setSelectedId(data.id);
    setDraft(null);
    router.refresh();
  }

  async function deleteRole() {
    const ok = await request(`/api/roles/${selected.id}`, "DELETE");
    if (!ok) return;
    toast.success("Role deleted");
    setDeleteOpen(false);
    setSelectedId(roles.find((r) => r.id !== selected.id)?.id ?? 0);
    router.refresh();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      <Card className="h-fit">
        <CardHeader
          title="Roles"
          action={
            <Button
              size="sm"
              onClick={() => {
                setCreateForm({ name: "", description: "", copyFromId: "" });
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> New role
            </Button>
          }
        />
        <ul className="divide-y divide-slate-100">
          {roles.map((role) => (
            <li key={role.id}>
              <button
                type="button"
                onClick={() => setSelectedId(role.id)}
                className={cn("flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm hover:bg-slate-50", role.id === selected.id && "bg-brand-50")}
              >
                <span>
                  <span className="font-medium text-slate-800">{role.name}</span>
                  <span className="block text-xs text-slate-500">
                    {role.code === "SUPER_ADMIN" ? "All permissions" : `${role.grants.length} permissions`} · {role.users.length} users
                  </span>
                </span>
                {role.isSystem ? <Badge tone="slate">Built-in</Badge> : <Badge tone="blue">Custom</Badge>}
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader
            title={selected.name}
            description={selected.code === "SUPER_ADMIN" ? "System-wide authority. Always has every permission and cannot be edited." : "Role permissions are the default access for every user with this role."}
            action={
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setCreateForm({ name: `${selected.name} (copy)`, description: selected.description ?? "", copyFromId: String(selected.id) });
                    setCreateOpen(true);
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Duplicate
                </Button>
                {!selected.isSystem ? (
                  <Button size="sm" variant="outline" onClick={() => setDeleteOpen(true)} disabled={selected.users.length > 0} title={selected.users.length ? "Move this role's users to another role first" : "Delete role"}>
                    <Trash2 className="h-3.5 w-3.5 text-red-600" /> Delete
                  </Button>
                ) : null}
              </div>
            }
          />
          <CardBody className="space-y-4">
            {readOnly ? (
              <p className="flex items-center gap-2 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-600">
                <Lock className="h-4 w-4" />
                {selected.code === "SUPER_ADMIN" ? "The Super Admin role cannot be changed." : "You cannot change the permissions of your own role."}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Role name" required>
                  <Input value={current.name} onChange={(e) => setDraft({ ...current, name: e.target.value })} />
                </Field>
                <Field label="Description">
                  <Input value={current.description} onChange={(e) => setDraft({ ...current, description: e.target.value })} />
                </Field>
              </div>
            )}
            <PermissionMatrix
              value={selected.code === "SUPER_ADMIN" ? ALL_GRANTS : current.grants}
              onChange={(grants) => setDraft({ ...current, grants })}
              readOnly={readOnly}
              locked={locked}
            />
            {!readOnly ? (
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setDraft(null)} disabled={!dirty}>
                  Discard changes
                </Button>
                <Button onClick={() => void saveRole()} loading={saving} disabled={!dirty}>
                  <Save className="h-4 w-4" /> Save role
                </Button>
              </div>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={`Users with this role (${selected.users.length})`} />
          {selected.users.length ? (
            <ul className="divide-y divide-slate-100">
              {selected.users.map((u) => (
                <li key={u.id} className="flex items-center justify-between px-5 py-2.5 text-sm">
                  <Link href={`/dashboard/users/${u.id}`} className="font-medium text-slate-800 hover:text-brand-700 hover:underline">
                    {u.name} <span className="font-normal text-slate-500">· {u.email}</span>
                  </Link>
                  <Badge tone={u.status === "ACTIVE" ? "green" : "slate"}>{u.status}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <CardBody>
              <p className="text-sm text-slate-500">No users have this role.</p>
            </CardBody>
          )}
        </Card>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent title="New role" description="Start empty or copy the permissions of an existing role.">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void createRole();
            }}
          >
            <Field label="Role name" required>
              <Input value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} />
            </Field>
            <Field label="Description">
              <Input value={createForm.description} onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })} />
            </Field>
            <Field label="Copy permissions from">
              <Select value={createForm.copyFromId} onChange={(e) => setCreateForm({ ...createForm, copyFromId: e.target.value })}>
                <option value="">Start with no permissions</option>
                {roles
                  .filter((r) => isSuper || r.code !== "SUPER_ADMIN")
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saving}>
                Create role
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete the ${selected.name} role?`}
        description="This cannot be undone."
        confirmLabel="Delete role"
        onConfirm={deleteRole}
        loading={saving}
      />
    </div>
  );
}
