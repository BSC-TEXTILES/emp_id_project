import Link from "next/link";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { resolveGrants, MODULES, grantKey, ACTION_LABELS, type ModuleAction, type Grant } from "@bsc/backend/lib/modules";
import { formatDateTime } from "@bsc/backend/lib/format";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { ModuleAccessRow } from "@/types/db-rows";

export const dynamic = "force-dynamic";

const PERMISSION_ACTIONS = [
  "PERMISSIONS_CHANGED",
  "PERMISSIONS_RESET",
  "USER_ACCESS_CHANGED",
  "ROLE_PERMISSIONS_CHANGED",
  "ROLE_CREATED",
  "ROLE_DELETED",
  "TEAM_PERMISSIONS_CHANGED",
  "TEAM_CREATED",
  "TEAM_DELETED",
];

function short(label: string) {
  return label.replace("Employee ", "").replace(" & ", "/").replace("Management", "Mgmt");
}

export default async function AccessOverviewPage() {
  await requirePageUser("users.manage");

  const [users, teams, recent] = await Promise.all([
    db.user.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        status: true,
        role: { select: { code: true, name: true, moduleAccess: { select: { grant: true } } } },
        team: { select: { name: true, isActive: true, moduleAccess: { select: { grant: true } } } },
        location: { select: { name: true } },
        moduleAccess: { select: { grant: true, effect: true } },
      },
    }),
    db.team.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, isActive: true, manager: { select: { name: true } }, moduleAccess: { select: { grant: true } }, _count: { select: { members: true } } },
    }),
    db.auditLog.findMany({
      where: { action: { in: PERMISSION_ACTIONS } },
      orderBy: { createdAt: "desc" },
      take: 15,
      select: { id: true, action: true, entity: true, entityId: true, actorName: true, details: true, createdAt: true },
    }),
  ]);

  const rows = users.map((u) => {
    const denies = u.moduleAccess.filter((m: ModuleAccessRow) => m.effect === "DENY").map((m: ModuleAccessRow) => m.grant);
    const grants = new Set<Grant>(
      resolveGrants({
        isSuperAdmin: u.role.code === "SUPER_ADMIN",
        role: u.role.moduleAccess.map((m: ModuleAccessRow) => m.grant),
        teams: u.team?.isActive ? u.team.moduleAccess.map((m: ModuleAccessRow) => m.grant) : [],
        userGrants: u.moduleAccess.filter((m: ModuleAccessRow) => m.effect === "GRANT").map((m: ModuleAccessRow) => m.grant),
        userDenies: denies,
      }),
    );
    return { user: u, grants, denies, extras: u.moduleAccess.filter((m: ModuleAccessRow) => m.effect === "GRANT").map((m: ModuleAccessRow) => m.grant) };
  });

  const moduleActions = (key: string) => {
    const m = MODULES.find((x) => x.key === key)!;
    return (Object.keys(m.actions) as ModuleAction[]).map((a) => grantKey(m.key, a));
  };
  const active = rows.filter((r) => r.user.status === "ACTIVE");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Access Overview</h1>
        <p className="page-subtitle">Who can use which module, and where that access comes from. Effective access already includes role, team and individual settings.</p>
      </div>

      <Card>
        <CardHeader title="Permission matrix" description="Number of allowed actions per module. Hover a cell for details. Click a user to see or change their access." />
        <div className="overflow-x-auto">
          <table className="text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-600">
                <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2 text-left font-semibold">User</th>
                {MODULES.map((m) => (
                  <th key={m.key} className="h-28 w-9 px-1 align-bottom font-medium">
                    <span className="inline-block origin-bottom-left translate-x-3 -rotate-45 whitespace-nowrap">{short(m.label)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ user, grants, denies }) => (
                <tr key={user.id} className={user.status !== "ACTIVE" ? "bg-slate-50" : undefined}>
                  <td className={`sticky left-0 z-10 whitespace-nowrap px-3 py-1.5 ${user.status !== "ACTIVE" ? "bg-slate-50" : "bg-white"}`}>
                    <Link href={`/dashboard/users/${user.id}`} className="font-medium text-slate-800 hover:text-brand-700 hover:underline">
                      {user.name}
                    </Link>
                    {user.status !== "ACTIVE" ? (
                      <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-px text-[10px] font-semibold uppercase text-slate-700">Inactive</span>
                    ) : null}
                    <span className="block text-[11px] text-slate-500">
                      {user.role.name}
                      {user.team ? ` · ${user.team.name}` : ""}
                      {user.location ? ` · ${user.location.name}` : ""}
                    </span>
                  </td>
                  {MODULES.map((m) => {
                    const all = moduleActions(m.key);
                    const on = all.filter((g) => grants.has(g));
                    const restricted = all.some((g) => denies.includes(g));
                    const title = `${m.label}: ${on.length ? on.map((g) => ACTION_LABELS[g.split(":")[1] as ModuleAction]).join(", ") : "No access"}${restricted ? " (some actions individually restricted)" : ""}`;
                    return (
                      <td key={m.key} className="px-1 py-1.5 text-center" title={title}>
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded ${
                            on.length === 0 ? "text-slate-400" : on.length === all.length ? "bg-emerald-100 font-semibold text-emerald-800" : "bg-amber-50 text-amber-800"
                          } ${restricted ? "ring-1 ring-red-300" : ""}`}
                        >
                          {on.length || "–"}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-4 border-t border-slate-100 px-5 py-2.5 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-emerald-100" /> Full module access</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-amber-50 ring-1 ring-amber-200" /> Some actions</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded ring-1 ring-red-300" /> Individually restricted</span>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Module-wise access" description="Active users who can open each module" />
          <ul className="divide-y divide-slate-100">
            {MODULES.map((m) => {
              const who = active.filter((r) => moduleActions(m.key).some((g) => r.grants.has(g)));
              return (
                <li key={m.key} className="flex items-start justify-between gap-3 px-5 py-2 text-sm">
                  <span className="font-medium text-slate-800">{m.label}</span>
                  <span className="text-right text-xs text-slate-500" title={who.map((r) => r.user.name).join(", ")}>
                    {who.length} {who.length === 1 ? "user" : "users"}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Team-wise access" />
            <ul className="divide-y divide-slate-100">
              {teams.map((t) => (
                <li key={t.id} className="px-5 py-2.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <Link href="/dashboard/teams" className="font-medium text-slate-800 hover:underline">
                      {t.name}
                    </Link>
                    <span className="text-xs text-slate-500">
                      {t._count.members} members · {t.moduleAccess.length} permissions {!t.isActive ? "· inactive" : ""}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {t.moduleAccess.length
                      ? [...new Set(t.moduleAccess.map((g: ModuleAccessRow) => MODULES.find((m) => m.key === g.grant.split(":")[0])?.label))].join(", ")
                      : "No team-level permissions"}
                  </p>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Individual exceptions" description="Users with access added or restricted outside their role and team" />
            <CardBody className="space-y-2">
              {rows.filter((r) => r.denies.length || r.extras.length).length ? (
                rows
                  .filter((r) => r.denies.length || r.extras.length)
                  .map((r) => (
                    <div key={r.user.id} className="flex flex-wrap items-center gap-1.5 text-sm">
                      <Link href={`/dashboard/users/${r.user.id}`} className="font-medium text-slate-800 hover:underline">
                        {r.user.name}
                      </Link>
                      {r.extras.length ? <Badge tone="green">+{r.extras.length} granted</Badge> : null}
                      {r.denies.length ? <Badge tone="red">−{r.denies.length} restricted</Badge> : null}
                    </div>
                  ))
              ) : (
                <p className="text-sm text-slate-500">Everyone follows their role and team exactly.</p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader
          title="Recently changed permissions"
          action={
            <Link href="/dashboard/audit-logs" className="text-xs font-medium text-brand-700 hover:underline">
              All audit logs
            </Link>
          }
        />
        {recent.length ? (
          <ul className="divide-y divide-slate-100">
            {recent.map((r) => (
              <li key={r.id} className="px-5 py-2.5 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium text-slate-800">
                    {r.action.replaceAll("_", " ").toLowerCase()} · {r.entity} #{r.entityId}
                  </span>
                  <span className="text-xs text-slate-500">
                    {formatDateTime(r.createdAt)} · {r.actorName ?? "System"}
                  </span>
                </div>
                {r.details ? <p className="mt-0.5 break-words text-xs text-slate-600">{r.details}</p> : null}
              </li>
            ))}
          </ul>
        ) : (
          <CardBody>
            <p className="text-sm text-slate-500">No permission changes recorded yet.</p>
          </CardBody>
        )}
      </Card>
    </div>
  );
}
