import { notFound, redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { EmployeeLoanProfile } from "@/components/loan-management/employee-loan-profile";

export const dynamic = "force-dynamic";

export default async function EmployeeLoanProfilePage({ params }: { params: Promise<{ employeeId: string }> }) {
  const user = await requirePageUser();
  if (!can(user, "loan_recovery.view")) redirect("/dashboard?denied=1");
  const { employeeId } = await params;
  const id = Number(employeeId);
  if (!Number.isInteger(id) || id <= 0) notFound();
  return <EmployeeLoanProfile employeeId={id} canRecord={can(user, "loan_recovery.record")} canReverse={can(user, "loan_recovery.reverse")} />;
}
