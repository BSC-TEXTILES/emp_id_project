"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { KeyRound, Pencil, Plus, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@bsc/backend/lib/format";

type UserRow = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  lastLoginAt: string | null;
  role: { id: number; code: string; name: string };
  location: { id: number; name: string } | null;
};

export function UsersManager({
  users,
  roles,
  locations,
}: {
  users: UserRow[];
  roles: { id: number; code: string; name: string; description: string | null }[];
  locations: { id: number; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<UserRow | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<UserRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", roleId: "", locationId: "", status: "ACTIVE" });
  const [password, setPassword] = useState("");

  function openCreate() {
    setEditing(null);
    setForm({ name: "", email: "", phone: "", password: "", roleId: "", locationId: "", status: "ACTIVE" });
    setOpen(true);
  }

  function openEdit(user: UserRow) {
    setEditing(user);
    setForm({
      name: user.name,
      email: user.email,
      phone: user.phone ?? "",
      password: "",
      roleId: String(user.role.id),
      locationId: user.location ? String(user.location.id) : "",
      status: user.status,
    });
    setOpen(true);
  }

  async function save() {
    setSaving(true);
    const payload: Record<string, unknown> = {
      name: form.name,
      email: form.email,
      phone: form.phone || undefined,
      roleId: Number(form.roleId),
      locationId: form.locationId ? Number(form.locationId) : undefined,
      status: form.status,
    };
    if (!editing) payload.password = form.password;
    const res = await fetch(editing ? `/api/users/${editing.id}` : "/api/users", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not save the user", {
        description: data?.fieldErrors ? Object.values(data.fieldErrors).join(", ") : undefined,
      });
      return;
    }
    toast.success(editing ? "User updated" : "User created");
    setOpen(false);
    router.refresh();
  }

  async function resetPassword() {
    if (!passwordTarget) return;
    setSaving(true);
    const res = await fetch(`/api/users/${passwordTarget.id}/password`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify({ password }),
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not reset the password", {
        description: data?.fieldErrors ? Object.values(data.fieldErrors).join(", ") : undefined,
      });
      return;
    }
    toast.success("Password reset. The user's other sessions were signed out.");
    setPasswordTarget(null);
    setPassword("");
  }

  async function deactivate() {
    if (!deactivateTarget) return;
    setSaving(true);
    const res = await fetch(`/api/users/${deactivateTarget.id}`, {
      method: "DELETE",
      headers: { "x-requested-with": "bsc-hrms" },
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not deactivate the user");
      return;
    }
    toast.success("User deactivated");
    setDeactivateTarget(null);
    router.refresh();
  }

  return (
    <Card>
      <CardHeader
        title="System users"
        description="HR staff and administrators. Roles decide which modules and actions are available."
        action={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Add user
          </Button>
        }
      />
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="table-head">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Location</th>
              <th className="px-4 py-3">Last login</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((user) => (
              <tr key={user.id} className="hover:bg-slate-50/70">
                <td className="table-cell">
                  <p className="font-medium text-slate-900">{user.name}</p>
                  <p className="text-xs text-slate-500">{user.email}</p>
                </td>
                <td className="table-cell">{user.role.name}</td>
                <td className="table-cell">{user.location?.name ?? "All locations"}</td>
                <td className="table-cell">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"}</td>
                <td className="table-cell">
                  <Badge tone={user.status === "ACTIVE" ? "green" : user.status === "SUSPENDED" ? "red" : "slate"}>{user.status}</Badge>
                </td>
                <td className="table-cell">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEdit(user)} title="Edit user">
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setPasswordTarget(user);
                        setPassword("");
                      }}
                      title="Reset password"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeactivateTarget(user)} title="Deactivate user">
                      <UserX className="h-3.5 w-3.5 text-red-600" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={editing ? "Edit user" : "Add user"} description="Passwords must be at least 10 characters with upper, lower case and a number.">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Field label="Full name" required>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Email address" required>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Phone">
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Role" required>
              <Select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
                <option value="">Select role</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>{role.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Location" hint="Required for Location Managers; leave blank for all locations.">
              <Select value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })}>
                <option value="">All locations</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
                <option value="SUSPENDED">Suspended</option>
              </Select>
            </Field>
            {!editing ? (
              <Field label="Initial password" required>
                <Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </Field>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" loading={saving}>{editing ? "Save changes" : "Create user"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!passwordTarget} onOpenChange={(open) => !open && setPasswordTarget(null)}>
        <DialogContent title="Reset password" description={passwordTarget?.email}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void resetPassword();
            }}
          >
            <Field label="New password" required hint="Minimum 10 characters with upper, lower case and a number.">
              <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPasswordTarget(null)}>Cancel</Button>
              <Button type="submit" loading={saving}>Reset password</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deactivateTarget}
        onOpenChange={(open) => !open && setDeactivateTarget(null)}
        title="Deactivate this user?"
        description={`${deactivateTarget?.name ?? ""} will be signed out immediately and will not be able to log in.`}
        confirmLabel="Deactivate"
        onConfirm={deactivate}
        loading={saving}
      />
    </Card>
  );
}
