import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LUNCH_PERM } from "@bsc/backend/lib/lunch/constants";
import { ImportWizard } from "@/components/lunch/import-wizard";

export const dynamic = "force-dynamic";

export default async function LunchImportPage() {
  const user = await requirePageUser();
  if (!can(user, LUNCH_PERM.import)) redirect("/dashboard?denied=1");
  return <ImportWizard />;
}
