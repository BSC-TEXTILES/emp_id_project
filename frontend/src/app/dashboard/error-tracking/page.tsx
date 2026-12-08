import { redirect } from "next/navigation";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { ErrorTrackingClient } from "@/components/error-tracking/error-tracking-client";

export const dynamic = "force-dynamic";

export default async function ErrorTrackingPage() {
  const user = await requirePageUser();
  const allowed =
    user.roleCode === "SUPER_ADMIN" ||
    user.roleCode === "HR_ADMIN" ||
    user.permissions.includes("error_tracking.view") ||
    user.permissions.includes("audit.view");
  if (!allowed) redirect("/dashboard");

  const canManage =
    user.roleCode === "SUPER_ADMIN" ||
    user.roleCode === "HR_ADMIN" ||
    user.permissions.includes("error_tracking.manage");

  return (
    <div className="space-y-4">
      <div>
        <h1 className="page-title">Error Tracking &amp; System Monitoring</h1>
        <p className="page-subtitle">
          Real-time error detection, automatic deduplication, performance monitoring, and resolution workflow.
        </p>
      </div>
      <ErrorTrackingClient canManage={canManage} />
    </div>
  );
}
