import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LoanDashboard } from "@/components/loan-management/loan-dashboard";

export const dynamic = "force-dynamic";

export default async function LoanDashboardPage() {
  const user = await requirePageUser();
  if (!can(user, "loan_recovery.view")) redirect("/dashboard?denied=1");
  return <LoanDashboard canImport={can(user, "loan_recovery.import")} />;
}
