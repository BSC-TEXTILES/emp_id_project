import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { ATT_PERM } from "@bsc/backend/lib/attendance/constants";
import { landingPathFor } from "@bsc/backend/lib/landing";
import { PageHeader } from "@/components/ui/page-header";
import { ScanStation } from "@/components/attendance/scan-station";

export const dynamic = "force-dynamic";

export default async function EmployeeScanPage() {
  const user = await requirePageUser();
  if (!can(user, ATT_PERM.scan) && !can(user, "security.scan")) {
    redirect(`${landingPathFor(user)}?denied=1`);
  }
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Security & Attendance"
        title="QR Code Scanner & Check-In"
        subtitle="Scan an employee ID card QR code to open their digital ID card, verify employment status, and record entry or exit."
      />
      <ScanStation />
    </div>
  );
}
