import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LUNCH_PERM } from "@bsc/backend/lib/lunch/constants";
import { ExportView } from "@/components/lunch/export-view";
import { filtersFromSearchParams } from "@/components/lunch/filters";

export const dynamic = "force-dynamic";

export default async function LunchExportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePageUser();
  if (!can(user, LUNCH_PERM.export)) redirect("/dashboard?denied=1");
  return <ExportView initialFilters={filtersFromSearchParams(await searchParams)} />;
}
