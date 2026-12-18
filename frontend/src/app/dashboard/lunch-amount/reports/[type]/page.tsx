import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LUNCH_PERM } from "@bsc/backend/lib/lunch/constants";
import { notFound } from "next/navigation";
import { REPORT_TYPES, type ReportType } from "@bsc/backend/lib/lunch/constants";
import { ReportsView } from "@/components/lunch/reports-view";
import { filtersFromSearchParams } from "@/components/lunch/filters";

export const dynamic = "force-dynamic";

export default async function LunchReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser();
  if (!can(user, LUNCH_PERM.view)) redirect("/dashboard?denied=1");
  const { type } = await params;
  if (!(REPORT_TYPES as readonly string[]).includes(type)) notFound();
  return <ReportsView key={type} type={type as ReportType} initialFilters={filtersFromSearchParams(await searchParams)} />;
}
