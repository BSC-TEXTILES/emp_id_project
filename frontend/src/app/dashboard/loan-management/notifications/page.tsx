import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LoanNotifications } from "@/components/loan-management/loan-notifications";

export const dynamic = "force-dynamic";

export default async function LoanNotificationsPage() {
  const user = await requirePageUser();
  if (!can(user, "loan_notifications.view")) redirect("/dashboard?denied=1");
  return <LoanNotifications />;
}
