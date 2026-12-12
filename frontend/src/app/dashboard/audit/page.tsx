import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { AuditDashboard } from "@/components/audit/audit-dashboard";

export const dynamic = "force-dynamic";

export default async function AuditTrailPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePageUser("audit_trail.view");
  const sp = await searchParams;
  const view = typeof sp.view === "string" ? sp.view : "activity";
  return <AuditDashboard initialView={view} canExport={can(user, "audit_trail.export")} canManage={can(user, "audit_trail.manage")} />;
}
