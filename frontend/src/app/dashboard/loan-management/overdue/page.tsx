import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { DuePayments } from "@/components/loan-management/due-payments";

export const dynamic = "force-dynamic";

export default async function OverduePaymentsPage() {
  const user = await requirePageUser();
  if (!can(user, "loan_recovery.view")) redirect("/dashboard?denied=1");
  return (
    <DuePayments
      title="Overdue Payments"
      subtitle="Installments past their due date with the number of overdue days and the pending amount"
      buckets={["OVERDUE", "PARTIAL"]}
      initial="OVERDUE"
    />
  );
}
