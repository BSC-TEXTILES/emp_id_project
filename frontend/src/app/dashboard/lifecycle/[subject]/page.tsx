import { notFound, redirect } from "next/navigation";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { LifecycleDetail } from "@/components/audit/lifecycle-detail";

export const dynamic = "force-dynamic";

/** /dashboard/lifecycle/e-<employeeId> | r-<registrationId> | me */
export default async function LifecycleSubjectPage({ params }: { params: Promise<{ subject: string }> }) {
  const user = await requirePageUser();
  const { subject } = await params;
  if (subject === "me") {
    if (!user.employeeId) redirect("/dashboard/lifecycle");
    redirect(`/dashboard/lifecycle/e-${user.employeeId}`);
  }
  const m = subject.match(/^(e|r)-(\d+)$/);
  if (!m) notFound();
  const id = Number(m[2]);
  const staff = can(user, "lifecycle.view") || can(user, "audit_trail.view");
  const own = m[1] === "e" && user.employeeId === id && can(user, "employee.self_service");
  if (!staff && !own) redirect("/dashboard?denied=1");
  // Scope (location / records) is enforced again by the API the page calls.
  return (
    <LifecycleDetail
      subject={m[1] === "e" ? { employeeId: id } : { registrationId: id }}
      perms={{
        approve: can(user, "lifecycle.approve"),
        issue: can(user, "lifecycle.issue"),
        manage: can(user, "lifecycle.manage"),
        print: can(user, "qr.print"),
        viewAudit: can(user, "audit_trail.view"),
      }}
    />
  );
}
