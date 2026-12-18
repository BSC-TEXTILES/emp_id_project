import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LUNCH_PERM } from "@bsc/backend/lib/lunch/constants";


export const dynamic = "force-dynamic";

export default async function LunchReportsPage() {
  const user = await requirePageUser();
  if (!can(user, LUNCH_PERM.view)) redirect("/dashboard?denied=1");
  redirect("/dashboard/lunch-amount/reports/monthly");
}
