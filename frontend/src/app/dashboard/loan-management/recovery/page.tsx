import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { RecoveryRegister } from "@/components/loan-management/recovery-register";

export const dynamic = "force-dynamic";

export default async function LoanRecoveryPage() {
  const user = await requirePageUser();
  if (!can(user, "loan_recovery.view")) redirect("/dashboard?denied=1");
  return <RecoveryRegister canImport={can(user, "loan_recovery.import")} />;
}
