import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { prisma } from "@bsc/backend/lib/db";
import { listTeams } from "@bsc/backend/routes/teams";
import { TeamsManager } from "@/components/access/teams-manager";

export const dynamic = "force-dynamic";

export default async function TeamsPage() {
  const user = await requirePageUser("teams.view");
  const [teams, users] = await Promise.all([
    listTeams(),
    prisma.user.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, teamId: true } }),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Team Management</h1>
        <p className="page-subtitle">Group users into teams and give the whole team access to modules. Individual changes are made on each user.</p>
      </div>
      <TeamsManager
        teams={teams.map((t) => ({ id: t.id, name: t.name, description: t.description, isActive: t.isActive, manager: t.manager, grants: t.grants, members: t.members }))}
        users={users}
        canManage={can(user, "teams.manage")}
        actor={{ roleCode: user.roleCode, grants: user.grants }}
      />
    </div>
  );
}
