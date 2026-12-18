import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { LUNCH_PERM } from "@bsc/backend/lib/lunch/constants";
import { notFound } from "next/navigation";
import { ImportHistoryDetail } from "@/components/lunch/import-history";

export const dynamic = "force-dynamic";

export default async function LunchImportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!can(user, LUNCH_PERM.view)) redirect("/dashboard?denied=1");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  return <ImportHistoryDetail id={id} />;
}
