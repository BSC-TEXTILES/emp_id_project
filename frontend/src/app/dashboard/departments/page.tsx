import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { getOrgHierarchy } from "@bsc/backend/lib/org";
import { getI18n } from "@bsc/backend/lib/i18n/server";
import { OrgManager } from "@/components/masters/org-manager";

export const dynamic = "force-dynamic";

export default async function DepartmentsPage() {
  const user = await requirePageUser("masters.manage");
  const [hierarchy, { t }] = await Promise.all([getOrgHierarchy({ includeInactive: true }), getI18n()]);

  return (
    <div>
      <div className="mb-5">
        <h1 className="page-title">{t("org.title")}</h1>
        <p className="page-subtitle">{t("org.subtitle")}</p>
      </div>

      <OrgManager
        initialHierarchy={hierarchy}
        canManage={can(user, "masters.manage")}
        canDelete={can(user, "masters.delete")}
        canTransfer={can(user, "employees.edit")}
      />
    </div>
  );
}
