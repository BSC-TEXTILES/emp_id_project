import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { landingPathFor } from "@bsc/backend/lib/landing";
import { ScanHistoryView } from "@/components/security/scan-history-view";

export const dynamic = "force-dynamic";

export default async function ScanHistoryPage() {
  const user = await requirePageUser();
  if (!can(user, "security.view") && !can(user, "attendance.view")) {
    redirect(`${landingPathFor(user)}?denied=1`);
  }
  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Scan History &amp; Audit Tracking</h1>
        <p className="page-subtitle">
          Immutable log of every QR scan and verification attempt with transaction ID, employee status at scan time, guard session, GPS, and IP.
        </p>
      </div>
      <ScanHistoryView />
    </div>
  );
}
