import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { ATT_PERM } from "@bsc/backend/lib/attendance/constants";
import { landingPathFor } from "@bsc/backend/lib/landing";
import { QrScanner } from "@/components/scan/qr-scanner";
import { ScanStation } from "@/components/attendance/scan-station";

export const dynamic = "force-dynamic";

export default async function ScanPage() {
  const user = await requirePageUser();
  const hasFullScanner = can(user, ATT_PERM.scan) || can(user, "security.scan");
  if (!hasFullScanner && !can(user, "scan.use")) {
    redirect(`${landingPathFor(user)}?denied=1`);
  }
  return (
    <div>
      <div className="mb-5">
        <h1 className="page-title">QR Code Scanner</h1>
        <p className="page-subtitle">
          Scan an employee identity card QR code to open their digital ID card, check live employment status, and record entry or exit.
        </p>
      </div>
      {hasFullScanner ? <ScanStation /> : <QrScanner />}
    </div>
  );
}
