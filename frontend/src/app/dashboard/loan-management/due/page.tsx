import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { DuePayments } from "@/components/loan-management/due-payments";

export const dynamic = "force-dynamic";

export default async function DuePaymentsPage() {
  const user = await requirePageUser();
  if (!can(user, "loan_recovery.view")) redirect("/dashboard?denied=1");
  return (
    <DuePayments
      title="Due Payments"
      subtitle="EMIs due today, this month and in the coming days, plus partly paid and fully recovered installments"
      buckets={["DUE_TODAY", "UPCOMING", "DUE_THIS_MONTH", "PARTIAL", "FULLY_RECOVERED", "COMPLETED"]}
      initial="DUE_THIS_MONTH"
    />
  );
}
