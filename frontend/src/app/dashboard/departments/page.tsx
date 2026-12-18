import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { locationWhereFor } from "@bsc/backend/lib/scope";
import { getOrgHierarchy } from "@bsc/backend/lib/org";
import { getI18n } from "@bsc/backend/lib/i18n/server";
import { OrgManager } from "@/components/masters/org-manager";
import { DynamicMastersManager } from "@/components/masters/dynamic-masters-manager";

export const dynamic = "force-dynamic";

export default async function DepartmentsPage() {
  const user = await requirePageUser("masters.manage");
  const [hierarchy, locations, { t }] = await Promise.all([
    getOrgHierarchy({ includeInactive: true }),
    db.location.findMany({ where: locationWhereFor(user), orderBy: { name: "asc" }, select: { id: true, code: true, name: true } }),
    getI18n(),
  ]);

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

      <DynamicMastersManager locations={locations} canManage={can(user, "masters.manage")} />
    </div>
  );
}
