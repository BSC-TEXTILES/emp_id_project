import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { redirect } from "next/navigation";
import { LoanDocuments } from "@/components/loans/loan-documents";
export const dynamic="force-dynamic";
export default async function LoanDocumentsPage(){const user=await requirePageUser();if(!can(user,'loan_documents.view')&&!can(user,'employee.self_service'))redirect('/dashboard?denied=1');return <LoanDocuments permissions={user.permissions}/>;}
