import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LUNCH_PERM } from "@bsc/backend/lib/lunch/constants";
import { SettingsView } from "@/components/lunch/settings-view";

export const dynamic = "force-dynamic";

export default async function LunchAuditPage() {
  const user = await requirePageUser();
  if (!can(user, LUNCH_PERM.settings)) redirect("/dashboard?denied=1");
  return <SettingsView initialTab="audit" />;
}
