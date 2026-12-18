import { Suspense } from "react";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { redirect } from "next/navigation";
import { EmployeeLoanStatementsClient } from "@/components/loans/employee-loan-statements-client";

export const dynamic = "force-dynamic";

export default async function EmployeeLoanStatementsPage() {
  const user = await requirePageUser();
  if (!can(user, "loans.view") && !can(user, "employee.self_service")) {
    redirect("/dashboard?denied=1");
  }

  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500">Loading Employee Loan Statements...</div>}>
      <EmployeeLoanStatementsClient canViewRegister={can(user, "loans.export")} />
    </Suspense>
  );
}