import { requirePageUser } from "@bsc/backend/lib/auth";
import { listRoles } from "@bsc/backend/routes/roles";
import { RolesManager } from "@/components/access/roles-manager";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  const user = await requirePageUser("roles.manage");
  const roles = await listRoles();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Roles &amp; Permissions</h1>
        <p className="page-subtitle">
          Roles are templates: they give users their default access. Teams and individual settings can add to it or restrict it.
        </p>
      </div>
      <RolesManager
        roles={roles.map((r) => ({ id: r.id, code: r.code, name: r.name, description: r.description, isSystem: r.isSystem, grants: r.grants, users: r.users }))}
        actor={{ roleId: user.roleId, roleCode: user.roleCode, grants: user.grants }}
      />
    </div>
  );
}
