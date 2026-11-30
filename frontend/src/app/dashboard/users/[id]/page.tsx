import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { HttpError } from "@bsc/backend/lib/http";
import { loadUserAccess } from "@bsc/backend/routes/users/id/access";
import { ACTION_LABELS, MODULES, grantKey, type ModuleAction } from "@bsc/backend/lib/modules";
import { formatDateTime } from "@bsc/backend/lib/format";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DataScopeEditor } from "@/components/users/data-scope-editor";

export const dynamic = "force-dynamic";

const SOURCE_LABEL = { super: "Super Admin", role: "Role", team: "Team", user: "Individual" } as const;
const SOURCE_TONE = { super: "blue", role: "slate", team: "amber", user: "green" } as const;

export default async function UserAccessPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requirePageUser("users.manage");
  const { id } = await params;
  if (!Number.isInteger(Number(id))) notFound();
  let data: Awaited<ReturnType<typeof loadUserAccess>>;
  try {
    data = await loadUserAccess(Number(id));
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  }
  const { user, effective, sources, overrides, history, lastActivity } = data;
  const effectiveSet = new Set(effective);

  const rows = MODULES.map((m) => {
    const actions = (Object.keys(m.actions) as ModuleAction[]).map((a) => {
      const g = grantKey(m.key, a);
      return { action: a, on: effectiveSet.has(g), sources: sources[g] ?? [], denied: overrides.denies.includes(g) };
    });
    return { module: m, actions, anyOn: actions.some((a) => a.on) };
  });
  const accessible = rows.filter((r) => r.anyOn);
  const restricted = rows.filter((r) => !r.anyOn);

  const details: [string, React.ReactNode][] = [
    ["Email", user.email],
    ["Mobile", user.phone ?? "—"],
    ["Role", user.role.name],
    ["Team", user.team ? `${user.team.name}${user.team.isActive ? "" : " (inactive)"}` : "—"],
    ["Department", user.department?.name ?? "—"],
    ["Location", user.location ? `${user.location.name} only` : "All locations"],
    ["Reporting manager", user.reportingManager?.name ?? "—"],
    ["Account status", <Badge key="s" tone={user.status === "ACTIVE" ? "green" : "red"}>{user.status}</Badge>],
    ["Last login", user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"],
    ["Last activity", lastActivity ? `${formatDateTime(lastActivity.createdAt)} · ${lastActivity.action}` : user.lastSeenAt ? formatDateTime(user.lastSeenAt) : "—"],
  ];

  return (
    <div className="space-y-5">
      <div>
        <Link href="/dashboard/users" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" /> User Management
        </Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="page-title">{user.name}</h1>
            <p className="page-subtitle">Access details and permission history</p>
          </div>
          <Link href={`/dashboard/users?edit=${user.id}`} className="rounded-lg bg-brand-700 px-3 py-2 text-sm font-medium text-white hover:bg-brand-800">
            Configure access
          </Link>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Personal details" />
          <CardBody>
            <dl className="space-y-2.5 text-sm">
              {details.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="text-right font-medium text-slate-800">{value}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title="Effective permissions"
            description={`${effective.length} permissions across ${accessible.length} modules. Source shows where each permission comes from.`}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Module</th>
                  <th className="px-4 py-2.5">Allowed actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accessible.map((r) => (
                  <tr key={r.module.key}>
                    <td className="px-4 py-2.5 align-top">
                      <p className="font-medium text-slate-800">{r.module.label}</p>
                      <p className="text-xs text-slate-500">{r.module.group}</p>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {r.actions
                          .filter((a) => a.on)
                          .map((a) => (
                            <span key={a.action} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-1.5 py-0.5 text-xs">
                              {ACTION_LABELS[a.action]}
                              {a.sources.map((s) => (
                                <Badge key={s} tone={SOURCE_TONE[s]}>
                                  {SOURCE_LABEL[s]}
                                </Badge>
                              ))}
                            </span>
                          ))}
                        {r.actions
                          .filter((a) => a.denied)
                          .map((a) => (
                            <span key={a.action} className="rounded-md bg-red-50 px-1.5 py-0.5 text-xs text-red-700 line-through" title="Individually restricted">
                              {ACTION_LABELS[a.action]}
                            </span>
                          ))}
                      </div>
                    </td>
                  </tr>
                ))}
                {accessible.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="px-4 py-6 text-center text-slate-500">
                      This user cannot open any module.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="No access" description="Modules this user cannot open" />
          <CardBody className="flex flex-wrap gap-1.5">
            {restricted.length ? (
              restricted.map((r) => (
                <span key={r.module.key} className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">
                  {r.module.label}
                </span>
              ))
            ) : (
              <p className="text-sm text-slate-500">None. This user can open every module.</p>
            )}
          </CardBody>
        </Card>

        <DataScopeEditor userId={user.id} editable={viewer.id !== user.id} />

        <Card className="lg:col-span-2">
          <CardHeader title="Permission modification history" description="Changes to this account, its role, team and permissions" />
          {history.length ? (
            <ul className="divide-y divide-slate-100">
              {history.map((h) => (
                <li key={h.id} className="px-5 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">{h.action.replaceAll("_", " ").toLowerCase()}</span>
                    <span className="text-xs text-slate-500">
                      {formatDateTime(h.createdAt)} · {h.actorName ?? "System"}
                    </span>
                  </div>
                  {h.details ? <p className="mt-0.5 break-words text-xs text-slate-600">{h.details}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <CardBody>
              <p className="text-sm text-slate-500">No changes recorded yet.</p>
            </CardBody>
          )}
        </Card>
      </div>
    </div>
  );
}
