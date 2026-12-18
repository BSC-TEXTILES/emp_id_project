import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LUNCH_PERM } from "@bsc/backend/lib/lunch/constants";
import { ImportHistory } from "@/components/lunch/import-history";

export const dynamic = "force-dynamic";

export default async function LunchImportHistoryPage() {
  const user = await requirePageUser();
  if (!can(user, LUNCH_PERM.view)) redirect("/dashboard?denied=1");
  return <ImportHistory />;
}
