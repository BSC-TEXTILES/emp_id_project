import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { landingPathFor } from "@bsc/backend/lib/landing";
import { AttendanceDashboard } from "@/components/attendance/attendance-dashboard";

export const dynamic = "force-dynamic";

export default async function EmployeeStatusManagementPage() {
  const user = await requirePageUser();
  if (!can(user, "attendance.status") && !can(user, "employees.status") && !can(user, "attendance.view")) {
    redirect(`${landingPathFor(user)}?denied=1`);
  }
  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Employee Status Management</h1>
        <p className="page-subtitle">
          Manage active, on leave, suspended, terminated, resigned, inactive, transferred, and disabled employment statuses in real time.
        </p>
      </div>
      <AttendanceDashboard defaultTab="employees" />
    </div>
  );
}
