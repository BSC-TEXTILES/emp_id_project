import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { MonthlyImport } from "@/components/loan-management/monthly-import";

export const dynamic = "force-dynamic";

export default async function MonthlyImportPage() {
  const user = await requirePageUser();
  if (!can(user, "loan_recovery.view")) redirect("/dashboard?denied=1");
  return <MonthlyImport canImport={can(user, "loan_recovery.import")} canReverse={can(user, "loan_recovery.reverse")} />;
}
