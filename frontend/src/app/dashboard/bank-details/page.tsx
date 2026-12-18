import { redirect } from "next/navigation";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { landingPathFor } from "@bsc/backend/lib/landing";
import { canSection } from "@bsc/backend/lib/section-guard";
import { Metadata } from "next";
import { BankDetailsManager } from "@/components/bank/bank-details-manager";

export const metadata: Metadata = {
  title: "Bank Passbook & Details | BSC HRMS",
  description: "Secure employee bank passbook and account verification management",
};

export const dynamic = "force-dynamic";

export default async function BankDetailsPage() {
  const user = await requirePageUser("bank.view");
  // Bank fields belong to the salary profile section; the APIs enforce it too.
  if (!canSection(user, "salary", "view")) redirect(`${landingPathFor(user)}?denied=1`);
  return (
    <div className="space-y-6">
      <BankDetailsManager />
    </div>
  );
}
