import { redirect } from "next/navigation";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { SalaryDocumentationClient } from "@/components/salary-docs/salary-documentation-client";

export const dynamic = "force-dynamic";

export default async function SalaryDocumentationPage() {
  const user = await requirePageUser();
  const allowed =
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.view") ||
    user.permissions.includes("employee.self_service") ||
    user.permissions.includes("employees.view");
  if (!allowed) redirect("/dashboard");

  return (
    <div className="space-y-4">
      <div>
        <h1 className="page-title">Salary Documentation &amp; Google Sheets Sync</h1>
        <p className="page-subtitle">
          Employee-wise salary structures, monthly salary records, supporting documents, and live Google Sheets synchronization.
        </p>
      </div>
      <SalaryDocumentationClient
        permissions={user.permissions}
        roleCode={user.roleCode}
        selfEmployeeId={user.employeeId ?? null}
      />
    </div>
  );
}
