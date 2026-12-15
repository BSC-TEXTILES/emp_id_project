import Link from "next/link";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { employeeWhereFor } from "@bsc/backend/lib/scope";
import { UsersManager } from "@/components/users/users-manager";
import type { ModuleAccessRow } from "@/types/db-rows";

export const dynamic = "force-dynamic";

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { edit } = await searchParams;
  const user = await requirePageUser("users.manage");

  const [users, roles, teams, locations, departments, employees] = await Promise.all([
    db.user.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        status: true,
        lastLoginAt: true,
        role: { select: { id: true, code: true, name: true } },
        location: { select: { id: true, name: true } },
        team: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        reportingManager: { select: { id: true, name: true } },
        employee: { select: { id: true, employeeCode: true, fullName: true } },
        _count: { select: { moduleAccess: true } },
      },
    }),
    db.role.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true, moduleAccess: { select: { grant: true } } } }),
    db.team.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, moduleAccess: { select: { grant: true } } } }),
    db.location.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.employee.findMany({
      where: { deletedAt: null, ...employeeWhereFor(user) },
      orderBy: { fullName: "asc" },
      select: { id: true, employeeCode: true, fullName: true },
    }),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">User Management</h1>
          <p className="page-subtitle">Create accounts, assign roles and teams, and set exactly which modules each person can use.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {can(user, "roles.manage") ? (
            <Link href="/dashboard/roles" className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50">
              Roles &amp; Permissions
            </Link>
          ) : null}
          {can(user, "teams.view") ? (
            <Link href="/dashboard/teams" className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50">
              Teams
            </Link>
          ) : null}
          <Link href="/dashboard/access" className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50">
            Access Overview
          </Link>
        </div>
      </div>

      <UsersManager
        users={users.map(({ _count, ...u }) => ({ ...u, lastLoginAt: u.lastLoginAt?.toISOString() ?? null, overrideCount: _count.moduleAccess }))}
        roles={roles.map(({ moduleAccess, ...r }) => ({ ...r, grants: moduleAccess.map((m: ModuleAccessRow) => m.grant) }))}
        teams={teams.map(({ moduleAccess, ...t }) => ({ ...t, grants: moduleAccess.map((m: ModuleAccessRow) => m.grant) }))}
        locations={locations}
        departments={departments}
        employees={employees}
        actor={{ id: user.id, roleCode: user.roleCode, grants: user.grants }}
        initialEditId={typeof edit === "string" ? Number(edit) : undefined}
      />
    </div>
  );
}
