"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Eye, KeyRound, Pencil, Plus, RotateCcw, Save, Search, ShieldCheck, UserCheck, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PermissionMatrix } from "@/components/access/permission-matrix";
import { ManageAccessModal } from "@/components/access/manage-access-modal";
import { ALL_GRANTS, type Grant } from "@bsc/backend/lib/modules";
import { formatDateTime } from "@bsc/backend/lib/format";

export type UserRow = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  lastLoginAt: string | null;
  role: { id: number; code: string; name: string };
  location: { id: number; name: string } | null;
  team: { id: number; name: string } | null;
  department: { id: number; name: string } | null;
  reportingManager: { id: number; name: string } | null;
  employee?: { id: number; employeeCode: string; fullName: string } | null;
  overrideCount: number;
};

type Option = { id: number; name: string };
type EmployeeOption = { id: number; employeeCode: string; fullName: string };
type RoleOption = Option & { code: string; grants: Grant[] };
type TeamOption = Option & { grants: Grant[] };

const EMPTY_FORM = {
  name: "",
  email: "",
  phone: "",
  password: "",
  roleId: "",
  locationId: "",
  status: "ACTIVE",
  teamId: "",
  departmentId: "",
  reportingManagerId: "",
  employeeId: "",
};

const HEADERS = { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" };

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: HEADERS, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => null);
  const data = await res?.json().catch(() => ({}));
  return { ok: !!res?.ok, data: data ?? {} };
}

function errorText(data: { error?: string; fieldErrors?: Record<string, string> }, fallback: string) {
  return { title: data.error ?? fallback, description: data.fieldErrors ? Object.values(data.fieldErrors).join(", ") : undefined };
}

export function UsersManager({
  users,
  roles,
  teams,
  locations,
  departments,
  employees = [],
  actor,
  initialEditId,
}: {
  users: UserRow[];
  roles: RoleOption[];
  teams: TeamOption[];
  locations: Option[];
  departments: Option[];
  employees?: EmployeeOption[];
  actor: { id: number; roleCode: string; grants: Grant[] };
  /** Opens this user's edit window with Module Access expanded (from "Configure access"). */
  initialEditId?: number;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<UserRow | null>(null);
  const [statusTarget, setStatusTarget] = useState<UserRow | null>(null);
  const [accessTarget, setAccessTarget] = useState<UserRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [password, setPassword] = useState("");

  // Module access panel state
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessLoading, setAccessLoading] = useState(false);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [accessTouched, setAccessTouched] = useState(false);
  /** Server baseline (role + team) for the saved user, used until role/team change in the form. */
  const [savedBaseline, setSavedBaseline] = useState<Grant[] | null>(null);

  const isSuper = actor.roleCode === "SUPER_ADMIN";
  const locked = useMemo(() => (isSuper ? new Set<Grant>() : new Set(ALL_GRANTS.filter((g) => !actor.grants.includes(g)))), [isSuper, actor.grants]);

  const selectedRole = roles.find((r) => String(r.id) === form.roleId);
  const selectedTeam = teams.find((t) => String(t.id) === form.teamId);
  const targetIsSuper = selectedRole?.code === "SUPER_ADMIN";

  // Role + team access for the values currently chosen in the form.
  const formBaseline = useMemo(() => {
    if (targetIsSuper) return [...ALL_GRANTS];
    return [...new Set([...(selectedRole?.grants ?? []), ...(selectedTeam?.grants ?? [])])];
  }, [selectedRole, selectedTeam, targetIsSuper]);

  const baselineUnchanged = editing && String(editing.role.id) === form.roleId && String(editing.team?.id ?? "") === form.teamId;
  const baseline = baselineUnchanged && savedBaseline ? savedBaseline : formBaseline;

  const filtered = users.filter((u) => {
    const q = query.trim().toLowerCase();
    return !q || [u.name, u.email, u.role.name, u.team?.name, u.location?.name].some((v) => v?.toLowerCase().includes(q));
  });

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setGrants([]);
    setSavedBaseline(null);
    setAccessTouched(false);
    setAccessOpen(false);
    setOpen(true);
  }

  async function openEdit(user: UserRow) {
    setEditing(user);
    setForm({
      name: user.name,
      email: user.email,
      phone: user.phone ?? "",
      password: "",
      roleId: String(user.role.id),
      locationId: user.location ? String(user.location.id) : "",
      status: user.status,
      teamId: user.team ? String(user.team.id) : "",
      departmentId: user.department ? String(user.department.id) : "",
      reportingManagerId: user.reportingManager ? String(user.reportingManager.id) : "",
      employeeId: user.employee ? String(user.employee.id) : "",
    });
    setAccessTouched(false);
    setAccessOpen(false);
    setSavedBaseline(null);
    setOpen(true);
    setAccessLoading(true);
    const { ok, data } = await send(`/api/users/${user.id}/access`, "GET");
    setAccessLoading(false);
    if (ok) {
      setGrants(data.effective);
      setSavedBaseline(data.baseline);
    } else {
      toast.error(data.error ?? "Could not load this user's permissions");
    }
  }

  function changeGrants(next: Grant[]) {
    setGrants(next);
    setAccessTouched(true);
  }

  function changeRoleOrTeam(key: "roleId" | "teamId", value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    // Until the administrator customises access, keep it in step with the role + team.
    if (!accessTouched) {
      const role = roles.find((r) => String(r.id) === (key === "roleId" ? value : form.roleId));
      const team = teams.find((t) => String(t.id) === (key === "teamId" ? value : form.teamId));
      setGrants(role?.code === "SUPER_ADMIN" ? [...ALL_GRANTS] : [...new Set([...(role?.grants ?? []), ...(team?.grants ?? [])])]);
    }
  }

  function resetToDefaults() {
    setGrants(baseline);
    setAccessTouched(true);
  }

  async function saveAccess(userId: number) {
    if (targetIsSuper) return true;
    const { ok, data } = await send(`/api/users/${userId}/access`, "PUT", { grants });
    if (!ok) {
      const e = errorText(data, "Could not save permissions");
      toast.error(e.title, { description: e.description });
      return false;
    }
    setSavedBaseline(data.baseline);
    setGrants(data.effective);
    setAccessTouched(false);
    return true;
  }

  async function savePermissionsOnly() {
    if (!editing) return;
    if (!baselineUnchanged) {
      toast.error("Save the role or team change first", { description: "Use “Save changes” to save the role, team and permissions together." });
      return;
    }
    setSaving(true);
    const ok = await saveAccess(editing.id);
    setSaving(false);
    if (ok) {
      toast.success("Permissions saved. They apply on the user's next action.");
      router.refresh();
    }
  }

  async function save() {
    setSaving(true);
    const payload: Record<string, unknown> = {
      name: form.name,
      email: form.email,
      phone: form.phone || undefined,
      roleId: Number(form.roleId),
      locationId: form.locationId || null,
      status: form.status,
      teamId: form.teamId || null,
      departmentId: form.departmentId || null,
      reportingManagerId: form.reportingManagerId || null,
      employeeId: form.employeeId ? Number(form.employeeId) : null,
    };
    if (!editing) {
      payload.password = form.password;
      if (accessTouched && !targetIsSuper) {
        payload.grants = grants.filter((g) => !formBaseline.includes(g));
        payload.denies = formBaseline.filter((g) => !grants.includes(g));
      }
    }
    const { ok, data } = await send(editing ? `/api/users/${editing.id}` : "/api/users", editing ? "PATCH" : "POST", payload);
    if (!ok) {
      setSaving(false);
      const e = errorText(data, "Could not save the user");
      toast.error(e.title, { description: e.description });
      return;
    }
    if (editing && accessTouched) {
      const saved = await saveAccess(editing.id);
      if (!saved) {
        setSaving(false);
        router.refresh();
        return;
      }
    }
    setSaving(false);
    toast.success(editing ? "User updated" : "User created");
    setOpen(false);
    router.refresh();
  }

  async function resetPassword() {
    if (!passwordTarget) return;
    setSaving(true);
    const { ok, data } = await send(`/api/users/${passwordTarget.id}/password`, "PATCH", { password });
    setSaving(false);
    if (!ok) {
      const e = errorText(data, "Could not reset the password");
      toast.error(e.title, { description: e.description });
      return;
    }
    toast.success("Password reset. The user's other sessions were signed out.");
    setPasswordTarget(null);
    setPassword("");
  }

  async function toggleStatus() {
    if (!statusTarget) return;
    setSaving(true);
    const activating = statusTarget.status !== "ACTIVE";
    const { ok, data } = await send(`/api/users/${statusTarget.id}`, activating ? "POST" : "DELETE");
    setSaving(false);
    if (!ok) {
      toast.error(data.error ?? "Could not change the account status");
      return;
    }
    toast.success(activating ? "User activated" : "User deactivated and signed out");
    setStatusTarget(null);
    router.refresh();
  }

  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !initialEditId) return;
    const target = users.find((u) => u.id === initialEditId);
    if (!target) return;
    autoOpened.current = true;
    void openEdit(target).then(() => setAccessOpen(true));
  }, [initialEditId, users]);

  const overrides = {
    added: grants.filter((g) => !baseline.includes(g)).length,
    removed: baseline.filter((g) => !grants.includes(g)).length,
  };

  return (
    <Card>
      <CardHeader
        title="System users"
        description="Each user's access comes from their role, their team and any individual changes."
        action={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Add user
          </Button>
        }
      />
      <div className="border-b border-slate-100 px-5 py-3">
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="pl-8" placeholder="Search by name, email, role, team or location" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="table-head">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Team</th>
              <th className="px-4 py-3">Location</th>
              <th className="px-4 py-3">Last login</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((user) => (
              <tr key={user.id} className="hover:bg-slate-50/70">
                <td className="table-cell">
                  <Link href={`/dashboard/users/${user.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                    {user.name}
                  </Link>
                  <p className="text-xs text-slate-500">{user.email}</p>
                </td>
                <td className="table-cell">
                  {user.role.name}
                  {user.overrideCount ? (
                    <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700" title="This user has individual permission changes">
                      custom
                    </span>
                  ) : null}
                </td>
                <td className="table-cell">{user.team?.name ?? <span className="text-slate-400">—</span>}</td>
                <td className="table-cell">{user.location?.name ?? "All locations"}</td>
                <td className="table-cell">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"}</td>
                <td className="table-cell">
                  <Badge tone={user.status === "ACTIVE" ? "green" : user.status === "SUSPENDED" ? "red" : "slate"}>{user.status}</Badge>
                </td>
                <td className="table-cell">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAccessTarget(user)}
                      title="Manage module permissions and store/floor access"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> Manage Access
                    </Button>
                    <Link href={`/dashboard/users/${user.id}`} title="View access details" className="inline-flex h-8 items-center rounded-md px-2 text-slate-600 hover:bg-slate-100">
                      <Eye className="h-3.5 w-3.5" />
                    </Link>
                    <Button size="sm" variant="ghost" onClick={() => void openEdit(user)} title="Edit user and permissions">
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
                    {user.id !== actor.id ? (
                      <Button size="sm" variant="ghost" onClick={() => setStatusTarget(user)} title={user.status === "ACTIVE" ? "Deactivate user" : "Activate user"}>
                        {user.status === "ACTIVE" ? <UserX className="h-3.5 w-3.5 text-red-600" /> : <UserCheck className="h-3.5 w-3.5 text-emerald-600" />}
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                  No users match your search.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className={accessOpen ? "max-w-5xl" : "max-w-lg"}
          title={editing ? "Edit user" : "Add user"}
          description="Passwords must be at least 10 characters with upper, lower case and a number."
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className={accessOpen ? "grid gap-4 md:grid-cols-2" : "space-y-4"}>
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
                <Select value={form.roleId} onChange={(e) => changeRoleOrTeam("roleId", e.target.value)} disabled={editing?.id === actor.id}>
                  <option value="">Select role</option>
                  {roles
                    .filter((role) => isSuper || role.code !== "SUPER_ADMIN")
                    .map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="Team" hint="Team members receive the team's permissions in addition to the role.">
                <Select value={form.teamId} onChange={(e) => changeRoleOrTeam("teamId", e.target.value)}>
                  <option value="">No team</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Department">
                <Select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
                  <option value="">Not assigned</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reporting manager">
                <Select value={form.reportingManagerId} onChange={(e) => setForm({ ...form, reportingManagerId: e.target.value })}>
                  <option value="">None</option>
                  {users
                    .filter((u) => u.id !== editing?.id && u.status === "ACTIVE")
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="Linked employee" hint="Optional: links this login to an employee record (needed for Own records only).">
                <Select value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>
                  <option value="">Not linked</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employeeCode} — {emp.fullName}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Location" hint="A user with one location only sees that location's employees, reports and documents.">
                <Select value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })}>
                  <option value="">All locations</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} only
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Status">
                <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} disabled={editing?.id === actor.id}>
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
            </div>

            {/* Module Access & Permissions */}
            <div className="rounded-lg border border-brand-100">
              <button
                type="button"
                onClick={() => setAccessOpen((v) => !v)}
                aria-expanded={accessOpen}
                className="flex w-full items-center gap-2 rounded-lg bg-brand-50/60 px-3 py-2.5 text-left text-sm font-semibold text-brand-800 hover:bg-brand-50"
              >
                {accessOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                <ShieldCheck className="h-4 w-4" />
                Module Access &amp; Permissions
                <span className="ml-auto text-xs font-normal text-brand-700">
                  {targetIsSuper
                    ? "Full access"
                    : `${grants.length} permissions${overrides.added || overrides.removed ? ` · +${overrides.added} / −${overrides.removed} individual` : ""}`}
                </span>
              </button>
              {accessOpen ? (
                <div className="space-y-3 p-3">
                  {!form.roleId ? (
                    <p className="text-sm text-slate-500">Select a role first. Its permissions are the starting point.</p>
                  ) : targetIsSuper ? (
                    <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-600">Super Admin always has access to every module. Individual permissions do not apply.</p>
                  ) : editing?.id === actor.id && !isSuper ? (
                    <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">You cannot change your own permissions. Ask another administrator.</p>
                  ) : accessLoading ? (
                    <p className="text-sm text-slate-500">Loading permissions…</p>
                  ) : (
                    <PermissionMatrix
                      value={grants}
                      onChange={changeGrants}
                      baseline={baseline}
                      locked={locked}
                      toolbarExtra={
                        <button
                          type="button"
                          onClick={resetToDefaults}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Reset to role defaults
                        </button>
                      }
                    />
                  )}
                  {editing && !targetIsSuper && !accessLoading && !(editing.id === actor.id && !isSuper) ? (
                    <div className="flex justify-end">
                      <Button type="button" size="sm" variant="outline" onClick={() => void savePermissionsOnly()} loading={saving} disabled={!accessTouched}>
                        <Save className="h-3.5 w-3.5" /> Save permissions
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saving}>
                {editing ? "Save changes" : "Create user"}
              </Button>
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
              <Button type="button" variant="outline" onClick={() => setPasswordTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={saving}>
                Reset password
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!statusTarget}
        onOpenChange={(open) => !open && setStatusTarget(null)}
        title={statusTarget?.status === "ACTIVE" ? "Deactivate this user?" : "Activate this user?"}
        description={
          statusTarget?.status === "ACTIVE"
            ? `${statusTarget?.name ?? ""} will be signed out immediately and will not be able to log in.`
            : `${statusTarget?.name ?? ""} will be able to log in again with their existing password.`
        }
        confirmLabel={statusTarget?.status === "ACTIVE" ? "Deactivate" : "Activate"}
        onConfirm={toggleStatus}
        loading={saving}
      />

      <ManageAccessModal
        user={accessTarget}
        actor={actor}
        open={!!accessTarget}
        onOpenChange={(open) => !open && setAccessTarget(null)}
      />
    </Card>
  );
}
