"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Save, Trash2, UserMinus, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, EmptyState } from "@/components/ui/card";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PermissionMatrix, Switch } from "./permission-matrix";
import { ALL_GRANTS, type Grant } from "@bsc/backend/lib/modules";
import { cn } from "@/lib/utils";

type Team = {
  id: number;
  name: string;
  description: string | null;
  isActive: boolean;
  manager: { id: number; name: string } | null;
  grants: Grant[];
  members: { id: number; name: string; email: string; status: string; role: { name: string }; _count: { moduleAccess: number } }[];
};
type UserOption = { id: number; name: string; email: string; teamId: number | null };

const HEADERS = { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" };

export function TeamsManager({
  teams,
  users,
  canManage,
  actor,
}: {
  teams: Team[];
  users: UserOption[];
  canManage: boolean;
  actor: { roleCode: string; grants: Grant[] };
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(teams[0]?.id ?? 0);
  const selected = teams.find((t) => t.id === selectedId) ?? teams[0];
  const [draft, setDraft] = useState<{ id: number; name: string; description: string; managerId: string; isActive: boolean; grants: Grant[] } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ name: "", description: "", managerId: "" });
  const [addMemberId, setAddMemberId] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const isSuper = actor.roleCode === "SUPER_ADMIN";
  const locked = useMemo(() => (isSuper ? new Set<Grant>() : new Set(ALL_GRANTS.filter((g) => !actor.grants.includes(g)))), [isSuper, actor.grants]);
  const teamName = (id: number | null) => teams.find((t) => t.id === id)?.name;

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

  async function createTeam() {
    const data = await request("/api/teams", "POST", { name: createForm.name, description: createForm.description || null, managerId: createForm.managerId || null });
    if (!data) return;
    toast.success("Team created");
    setCreateOpen(false);
    setSelectedId(data.id);
    router.refresh();
  }

  if (!selected) {
    return (
      <Card>
        <EmptyState title="No teams yet" description="Create a team to give a group of users shared access." />
        {canManage ? (
          <div className="flex justify-center pb-6">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Create team
            </Button>
          </div>
        ) : null}
        {renderCreateDialog()}
      </Card>
    );
  }

  const current =
    draft && draft.id === selected.id
      ? draft
      : { id: selected.id, name: selected.name, description: selected.description ?? "", managerId: selected.manager ? String(selected.manager.id) : "", isActive: selected.isActive, grants: selected.grants };
  const dirty = !!draft && draft.id === selected.id;

  async function saveTeam() {
    const ok = await request(`/api/teams/${selected.id}`, "PATCH", {
      name: current.name,
      description: current.description || null,
      managerId: current.managerId || null,
      isActive: current.isActive,
      grants: current.grants,
    });
    if (!ok) return;
    toast.success("Team saved. Members get the change on their next action.");
    setDraft(null);
    router.refresh();
  }

  async function setMembers(memberIds: number[], message: string) {
    const ok = await request(`/api/teams/${selected.id}`, "PATCH", { memberIds });
    if (!ok) return;
    toast.success(message);
    setAddMemberId("");
    router.refresh();
  }

  async function deleteTeam() {
    const ok = await request(`/api/teams/${selected.id}`, "DELETE");
    if (!ok) return;
    toast.success("Team deleted");
    setDeleteOpen(false);
    setSelectedId(teams.find((t) => t.id !== selected.id)?.id ?? 0);
    router.refresh();
  }

  const candidates = users.filter((u) => u.teamId !== selected.id);
  const candidate = candidates.find((u) => String(u.id) === addMemberId);

  function renderCreateDialog() {
    return (
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent title="Create team" description="You can add members and permissions after creating the team.">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void createTeam();
            }}
          >
            <Field label="Team name" required>
              <Input value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} placeholder="e.g. Accounts Team" />
            </Field>
            <Field label="Description">
              <Input value={createForm.description} onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })} />
            </Field>
            <Field label="Team manager">
              <Select value={createForm.managerId} onChange={(e) => setCreateForm({ ...createForm, managerId: e.target.value })}>
                <option value="">None</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saving}>
                Create team
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      <Card className="h-fit">
        <CardHeader
          title="Teams"
          action={
            canManage ? (
              <Button
                size="sm"
                onClick={() => {
                  setCreateForm({ name: "", description: "", managerId: "" });
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-4 w-4" /> New team
              </Button>
            ) : null
          }
        />
        <ul className="divide-y divide-slate-100">
          {teams.map((team) => (
            <li key={team.id}>
              <button
                type="button"
                onClick={() => setSelectedId(team.id)}
                className={cn("flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm hover:bg-slate-50", team.id === selected.id && "bg-brand-50")}
              >
                <span>
                  <span className="font-medium text-slate-800">{team.name}</span>
                  <span className="block text-xs text-slate-500">
                    {team.members.length} members · {team.grants.length} permissions
                  </span>
                </span>
                {!team.isActive ? <Badge tone="slate">Inactive</Badge> : null}
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader
            title={selected.name}
            description={`Manager: ${selected.manager?.name ?? "not set"}. Team permissions are added to each member's role permissions.`}
            action={
              canManage ? (
                <Button size="sm" variant="outline" onClick={() => setDeleteOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5 text-red-600" /> Delete team
                </Button>
              ) : null
            }
          />
          <CardBody className="space-y-4">
            {canManage ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Team name" required>
                  <Input value={current.name} onChange={(e) => setDraft({ ...current, name: e.target.value })} />
                </Field>
                <Field label="Description">
                  <Input value={current.description} onChange={(e) => setDraft({ ...current, description: e.target.value })} />
                </Field>
                <Field label="Team manager">
                  <Select value={current.managerId} onChange={(e) => setDraft({ ...current, managerId: e.target.value })}>
                    <option value="">None</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Team active" hint="Inactive teams give their members no extra access.">
                  <div className="flex h-10 items-center">
                    <Switch checked={current.isActive} onChange={() => setDraft({ ...current, isActive: !current.isActive })} label="Team active" />
                  </div>
                </Field>
              </div>
            ) : null}
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">Team permissions</p>
              <PermissionMatrix value={current.grants} onChange={(grants) => setDraft({ ...current, grants })} readOnly={!canManage} locked={locked} />
            </div>
            {canManage ? (
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setDraft(null)} disabled={!dirty}>
                  Discard changes
                </Button>
                <Button onClick={() => void saveTeam()} loading={saving} disabled={!dirty}>
                  <Save className="h-4 w-4" /> Save team
                </Button>
              </div>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={`Team members (${selected.members.length})`} description="A user belongs to one team. Adding someone from another team transfers them here." />
          {canManage ? (
            <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 px-5 py-3">
              <Field label="Add or transfer a user" className="min-w-[260px] flex-1">
                <Select value={addMemberId} onChange={(e) => setAddMemberId(e.target.value)}>
                  <option value="">Select user</option>
                  {candidates.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                      {u.teamId ? ` (currently in ${teamName(u.teamId) ?? "another team"})` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                disabled={!addMemberId}
                loading={saving}
                onClick={() =>
                  void setMembers(
                    [...selected.members.map((m) => m.id), Number(addMemberId)],
                    candidate?.teamId ? `${candidate.name} transferred to ${selected.name}` : `${candidate?.name ?? "User"} added to ${selected.name}`,
                  )
                }
              >
                <UserPlus className="h-4 w-4" /> {candidate?.teamId ? "Transfer to this team" : "Add to team"}
              </Button>
            </div>
          ) : null}
          {selected.members.length ? (
            <ul className="divide-y divide-slate-100">
              {selected.members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                  <div>
                    <Link href={`/dashboard/users/${m.id}`} className="font-medium text-slate-800 hover:text-brand-700 hover:underline">
                      {m.name}
                    </Link>
                    <span className="text-slate-500"> · {m.role.name}</span>
                    {m._count.moduleAccess ? (
                      <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">individual overrides</span>
                    ) : null}
                    {selected.manager?.id === m.id ? <Badge tone="blue">Manager</Badge> : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <Link href={`/dashboard/users?edit=${m.id}`} className="rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50">
                      Override permissions
                    </Link>
                    {canManage ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Remove from team"
                        onClick={() => void setMembers(selected.members.filter((x) => x.id !== m.id).map((x) => x.id), `${m.name} removed from ${selected.name}`)}
                      >
                        <UserMinus className="h-3.5 w-3.5 text-red-600" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <CardBody>
              <p className="text-sm text-slate-500">No members yet.</p>
            </CardBody>
          )}
        </Card>
      </div>

      {renderCreateDialog()}
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${selected.name}?`}
        description="Members stay in the system but lose this team's permissions straight away."
        confirmLabel="Delete team"
        onConfirm={deleteTeam}
        loading={saving}
      />
    </div>
  );
}
