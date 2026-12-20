import { notFound } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { ATT_PERM } from "@bsc/backend/lib/attendance/constants";
import { EmployeeAttendanceDetail } from "@/components/attendance/employee-detail";

export const dynamic = "force-dynamic";

export default async function EmployeeAttendancePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser(ATT_PERM.view);
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <EmployeeAttendanceDetail employeeId={id} canEdit={can(user, ATT_PERM.status)} canExport={can(user, ATT_PERM.export)} />;
}
