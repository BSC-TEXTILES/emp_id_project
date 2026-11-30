import { requirePageUser } from "@bsc/backend/lib/auth";
import { Metadata } from "next";
import { BankDetailsManager } from "@/components/bank/bank-details-manager";

export const metadata: Metadata = {
  title: "Bank Passbook & Details | BSC HRMS",
  description: "Secure employee bank passbook and account verification management",
};

export const dynamic = "force-dynamic";

export default async function BankDetailsPage() {
  await requirePageUser("bank.view");
  return (
    <div className="space-y-6">
      <BankDetailsManager />
    </div>
  );
}
