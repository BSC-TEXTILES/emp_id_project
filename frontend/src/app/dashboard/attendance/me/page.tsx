import { requirePageUser } from "@bsc/backend/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { MyAttendance } from "@/components/attendance/my-attendance";

export const dynamic = "force-dynamic";

export default async function MyAttendancePage() {
  await requirePageUser("employee.self_service");
  return (
    <div className="space-y-5">
      <PageHeader title="My Attendance" subtitle="Your working status and check-in / check-out history." />
      <MyAttendance />
    </div>
  );
}
