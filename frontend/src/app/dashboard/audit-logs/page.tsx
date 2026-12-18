import type { DbTypes } from "@bsc/backend/database/types";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { formatDateTime } from "@bsc/backend/lib/format";
import { Card, EmptyState } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";

export const dynamic = "force-dynamic";

export default async function AuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePageUser("audit.view");
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const q = get("q");
  const entity = get("entity");
  const action = get("action");
  const page = Math.max(1, Number(get("page") || 1));
  const pageSize = 30;

  const where: DbTypes.AuditLogWhereInput = {};
  if (entity) where.entity = entity;
  if (action) where.action = { contains: action };
  if (q) {
    where.OR = [
      { actorName: { contains: q } },
      { details: { contains: q } },
      { entityId: { contains: q } },
      { employeeCode: { contains: q } },
      { referenceId: { contains: q } },
    ];
  }

  const [rows, total, entities] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.auditLog.count({ where }),
    db.auditLog.findMany({ distinct: ["entity"], select: { entity: true }, orderBy: { entity: "asc" } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const buildHref = (next: Record<string, string>) => {
    const sp = new URLSearchParams();
    const merged = { q, entity, action, ...next };
    for (const [key, value] of Object.entries(merged)) if (value) sp.set(key, value);
    return `/dashboard/audit-logs?${sp.toString()}`;
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Audit Logs</h1>
        <p className="page-subtitle">Immutable record of logins, approvals, edits, document actions and QR changes.</p>
      </div>

      <form action="/dashboard/audit-logs" method="get" className="card flex flex-wrap gap-2 p-4">
        <Input name="q" defaultValue={q} placeholder="Actor, details or entity ID" className="min-w-[200px] flex-1" />
        <Input name="action" defaultValue={action} placeholder="Action contains (e.g. LOGIN)" className="w-56" />
        <Select name="entity" defaultValue={entity} className="w-48">
          <option value="">All entities</option>
          {[...new Set(entities.map((e) => e.entity))].map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </Select>
        <button type="submit" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">
          Filter
        </button>
        <span className="ml-auto self-center text-xs text-slate-500">{total} entries</span>
      </form>

      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No audit entries" description="System activity will be recorded here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-3">When</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Details</th>
                  <th className="px-4 py-3">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="table-cell text-xs">{formatDateTime(row.createdAt)}</td>
                    <td className="table-cell">
                      {row.actorName ?? "System"}
                      {row.actorRole ? <span className="block text-[11px] text-slate-400">{row.actorRole}</span> : null}
                    </td>
                    <td className="table-cell">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">{row.action}</span>
                    </td>
                    <td className="table-cell text-xs">
                      {row.entity}
                      {row.entityId ? <span className="text-slate-400"> #{row.entityId}</span> : null}
                      {row.employeeCode ? <span className="block font-mono text-[11px] text-slate-500">Emp {row.employeeCode}</span> : null}
                    </td>
                    <td className="table-cell max-w-[320px] text-xs">
                      {row.result ? (
                        <span className={`mr-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${row.result === "SUCCESS" ? "bg-emerald-50 text-emerald-700" : row.result === "PARTIAL" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>
                          {row.result}
                        </span>
                      ) : null}
                      <span className="line-clamp-2" title={row.details ?? undefined}>{row.details ?? "—"}</span>
                      {row.referenceId ? <span className="block font-mono text-[10px] text-slate-400">{row.referenceId}</span> : null}
                    </td>
                    <td className="table-cell text-xs">{row.ip ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 ? (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm">
            <span className="text-slate-500">Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <a
                href={buildHref({ page: String(page - 1) })}
                className={`rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium ${page <= 1 ? "pointer-events-none opacity-50" : "hover:bg-slate-50"}`}
              >
                Previous
              </a>
              <a
                href={buildHref({ page: String(page + 1) })}
                className={`rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium ${page >= totalPages ? "pointer-events-none opacity-50" : "hover:bg-slate-50"}`}
              >
                Next
              </a>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
