import { NextRequest } from "next/server";
import { QR_MODULES, type QrModule } from "../../lib/attendance/constants";
import { requestIp } from "../../lib/attendance/common";
import { executeQrScan } from "../../lib/qr-engine";
import { requireApiUser, handler, HttpError, noStore } from "../../lib/http";

/**
 * Authenticated QR / exact identifier resolution across modules (Directory, ID Card,
 * Security Guard, Audit History). Delegates directly to the centralized QR engine
 * so every scan uses the same QR identity and creates an immutable audit record.
 */
export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("scan.use");
  const sp = req.nextUrl.searchParams;
  const rawToken = sp.get("token")?.trim();
  const code = sp.get("code")?.trim();
  const rawModule = (sp.get("module") ?? "DIRECTORY").toUpperCase();
  const mod: QrModule = (QR_MODULES as readonly string[]).includes(rawModule) ? (rawModule as QrModule) : "DIRECTORY";

  if (!rawToken && !code) throw new HttpError(422, "Provide a QR token or Employee ID");

  const res = await executeQrScan(
    user,
    {
      module: mod,
      token: rawToken,
      code,
    },
    { ip: requestIp(req), userAgent: req.headers.get("user-agent") },
  );

  return noStore({
    transactionUid: res.transactionUid,
    scanId: res.scanId,
    module: res.module,
    purpose: res.purpose,
    employee: res.employee,
    workingStatus: res.workingStatus,
    redirectTo: res.redirectTo,
  });
});
