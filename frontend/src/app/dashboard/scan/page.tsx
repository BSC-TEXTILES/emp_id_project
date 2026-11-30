import { requirePageUser } from "@bsc/backend/lib/auth";
import { QrScanner } from "@/components/scan/qr-scanner";

export const dynamic = "force-dynamic";

export default async function ScanPage() {
  await requirePageUser("scan.use");
  return (
    <div>
      <div className="mb-5">
        <h1 className="page-title">Scan Employee QR</h1>
        <p className="page-subtitle">
          Scan an employee identity card to open their profile and documents, or search manually by employee ID.
        </p>
      </div>
      <QrScanner />
    </div>
  );
}
