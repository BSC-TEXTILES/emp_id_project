import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LoanSettings } from "@/components/loan-management/loan-settings";

export const dynamic = "force-dynamic";

export default async function LoanSettingsPage() {
  const user = await requirePageUser();
  if (!can(user, "loan_recovery.view")) redirect("/dashboard?denied=1");
  return <LoanSettings />;
}
