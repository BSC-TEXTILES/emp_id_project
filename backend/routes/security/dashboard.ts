import { can } from "../../lib/auth";
import { ATT_PERM, QR_MODULES, type QrModule } from "../../lib/attendance/constants";
import { intParam, locationParam, parseRange } from "../../lib/attendance/common";
import { securityDashboard } from "../../lib/security/queries";
import { HttpError, handler, noStore, requireApiUser } from "../../lib/http";

export const GET = handler(async (req) => {
  const user = await requireApiUser();
  if (!can(user, "security.view") && !can(user, ATT_PERM.view)) {
    throw new HttpError(403, "You do not have permission to view the Security Guard Dashboard");
  }
  const sp = req.nextUrl.searchParams;
  const range = parseRange(sp);
  const scanTypeRaw = (sp.get("scanType") ?? "ALL").toUpperCase();
  const verRaw = (sp.get("verificationStatus") ?? "ALL").toUpperCase();
  const modRaw = (sp.get("module") ?? "ALL").toUpperCase();
  if (!["ALL", "ENTRY", "EXIT", "VERIFY"].includes(scanTypeRaw)) throw new HttpError(422, "Invalid scan type");
  if (!["ALL", "SUCCESS", "FAILED"].includes(verRaw)) throw new HttpError(422, "Invalid verification status");
  if (modRaw !== "ALL" && !(QR_MODULES as readonly string[]).includes(modRaw)) throw new HttpError(422, "Invalid module filter");

  const data = await securityDashboard(user, range, {
    locationId: locationParam(sp, user),
    guardId: intParam(sp, "guardId"),
    q: sp.get("q")?.trim().slice(0, 100) || null,
    module: modRaw as QrModule | "ALL",
    scanType: scanTypeRaw as "ALL" | "ENTRY" | "EXIT" | "VERIFY",
    verificationStatus: verRaw as "ALL" | "SUCCESS" | "FAILED",
  });
  return noStore(data);
});
