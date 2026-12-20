import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { landingPathFor } from "@bsc/backend/lib/landing";
import { EmployeeVerificationView } from "@/components/security/employee-verification-view";

export const dynamic = "force-dynamic";

export default async function EmployeeVerificationPage() {
  const user = await requirePageUser();
  if (!can(user, "security.view") && !can(user, "security.scan") && !can(user, "attendance.scan") && !can(user, "scan.use")) {
    redirect(`${landingPathFor(user)}?denied=1`);
  }
  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Employee Verification</h1>
        <p className="page-subtitle">
          Scan an employee ID card QR code or verify by exact Employee ID, registered mobile number, or full name.
        </p>
      </div>
      <EmployeeVerificationView />
    </div>
  );
}
