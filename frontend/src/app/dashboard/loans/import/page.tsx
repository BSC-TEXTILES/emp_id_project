import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { LoanImportCentre } from "@/components/loans/loan-import-centre";

export const dynamic = "force-dynamic";

export default async function LoanImportPage() {
  const user = await requirePageUser("loans.repay");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard/loans" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-brand-700">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Loans
          </Link>
          <h1 className="page-title mt-1">Loan Excel Import &amp; Export Centre</h1>
          <p className="page-subtitle">Bulk Excel upload, monthly EMI register parsing, validation preview, and import history.</p>
        </div>
      </div>

      <LoanImportCentre permissions={user.permissions} />
    </div>
  );
}
