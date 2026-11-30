import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { redirect } from "next/navigation";
import { LoanManager } from "@/components/loans/loan-manager";
export const dynamic = "force-dynamic";
export default async function LoansPage() {
 const user = await requirePageUser();
 if (!can(user,"loans.view") && !can(user,"employee.self_service")) redirect('/dashboard?denied=1');
 return <LoanManager permissions={user.permissions} />;
}
