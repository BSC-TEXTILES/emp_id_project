import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LUNCH_PERM } from "@bsc/backend/lib/lunch/constants";
import { AddRecord } from "@/components/lunch/add-record";

export const dynamic = "force-dynamic";

export default async function AddLunchAmountPage() {
  const user = await requirePageUser();
  if (!can(user, LUNCH_PERM.create)) redirect("/dashboard?denied=1");
  return <AddRecord />;
}
