import { redirect } from "next/navigation";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { locationScopeWhere } from "@bsc/backend/lib/data-scope";
import { LifecycleList } from "@/components/audit/lifecycle-list";

export const dynamic = "force-dynamic";

export default async function LifecycleTrackingPage() {
  const user = await requirePageUser();
  if (!can(user, "lifecycle.view") && !can(user, "audit_trail.view")) {
    // Employees see their own card status.
    if (can(user, "employee.self_service") && user.employeeId) redirect(`/dashboard/lifecycle/e-${user.employeeId}`);
    redirect("/dashboard?denied=1");
  }
  const locations = await db.location.findMany({ where: locationScopeWhere(user), select: { id: true, code: true, name: true }, orderBy: { name: "asc" } });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Employee Lifecycle Tracking</h1>
        <p className="page-subtitle">Every registration and employee with the latest recorded step of the ID card workflow. Open one for its live workflow diagram and timeline.</p>
      </div>
      <LifecycleList locations={locations} />
    </div>
  );
}
