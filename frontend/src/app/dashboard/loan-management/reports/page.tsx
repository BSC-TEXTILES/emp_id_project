import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LoanReports } from "@/components/loan-management/loan-reports";

export const dynamic = "force-dynamic";

export default async function LoanReportsPage() {
  const user = await requirePageUser();
  if (!can(user, "loan_recovery.view")) redirect("/dashboard?denied=1");
  return <LoanReports canExport={can(user, "loan_recovery.export")} />;
}
