import { requirePageUser } from "@bsc/backend/lib/auth";
import { prisma } from "@bsc/backend/lib/db";
import { UsersManager } from "@/components/users/users-manager";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  await requirePageUser("users.manage");

  const [users, roles, locations] = await Promise.all([
    prisma.user.findMany({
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
      },
    }),
    prisma.role.findMany({
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true, description: true },
    }),
    prisma.location.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">User Management</h1>
        <p className="page-subtitle">
          Create HR accounts and assign roles. Permissions are enforced on the server for every action.
        </p>
      </div>

      <UsersManager
        users={users.map((u) => ({ ...u, lastLoginAt: u.lastLoginAt?.toISOString() ?? null }))}
        roles={roles}
        locations={locations}
      />

      <Card>
        <CardHeader title="Role permissions" description="Summary of the access each role receives" />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          {roles.map((role) => (
            <div key={role.id} className="rounded-lg border border-slate-200 p-3">
              <p className="text-sm font-semibold text-slate-800">{role.name}</p>
              <p className="mt-0.5 text-xs text-slate-500">{role.description}</p>
            </div>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
