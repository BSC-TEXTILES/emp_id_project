import { Suspense } from "react";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { ATT_PERM } from "@bsc/backend/lib/attendance/constants";
import { PageHeader } from "@/components/ui/page-header";
import { AttendanceDashboard } from "@/components/attendance/attendance-dashboard";

export const dynamic = "force-dynamic";

export default async function AttendancePage() {
  await requirePageUser(ATT_PERM.view);
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Employee Scan & Attendance"
        title="Attendance & Live Status"
        subtitle="Daily employee counts, store-wise working status, scan verification, alerts and reports. Updates automatically."
      />
      <Suspense>
        <AttendanceDashboard />
      </Suspense>
    </div>
  );
}
