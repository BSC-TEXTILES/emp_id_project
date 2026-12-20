import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { landingPathFor } from "@bsc/backend/lib/landing";
import { SecurityDashboardView } from "@/components/security/security-dashboard-view";

export const dynamic = "force-dynamic";

export default async function SecurityGuardDashboardPage() {
  const user = await requirePageUser();
  if (!can(user, "security.view") && !can(user, "attendance.view")) {
    redirect(`${landingPathFor(user)}?denied=1`);
  }
  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Security Guard Dashboard</h1>
        <p className="page-subtitle">
          Live employee entry/exit status, ID card verifications, suspended/terminated alerts, and scanning activity across locations.
        </p>
      </div>
      <SecurityDashboardView canScan={can(user, "security.scan") || can(user, "attendance.scan")} />
    </div>
  );
}
