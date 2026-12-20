import { can } from "../../lib/auth";
import { ATT_PERM, QR_MODULES, type QrModule } from "../../lib/attendance/constants";
import { intParam, locationParam, parseRange } from "../../lib/attendance/common";
import { scanAuditHistory } from "../../lib/security/queries";
import { HttpError, handler, noStore, requireApiUser } from "../../lib/http";

export const GET = handler(async (req) => {
  const user = await requireApiUser();
  if (!can(user, "security.view") && !can(user, ATT_PERM.view)) {
    throw new HttpError(403, "You do not have permission to view Scan History");
  }
  const sp = req.nextUrl.searchParams;
  const range = parseRange(sp);
  const scanType = (sp.get("scanType") ?? "ALL").toUpperCase();
  const ver = (sp.get("verificationStatus") ?? "ALL").toUpperCase();
  const modRaw = (sp.get("module") ?? "ALL").toUpperCase();
  if (!["ALL", "ENTRY", "EXIT", "VERIFY"].includes(scanType)) throw new HttpError(422, "Invalid scan type");
  if (!["ALL", "SUCCESS", "FAILED"].includes(ver)) throw new HttpError(422, "Invalid verification result");
  if (modRaw !== "ALL" && !(QR_MODULES as readonly string[]).includes(modRaw)) throw new HttpError(422, "Invalid module filter");
  const page = Number(sp.get("page") ?? 1);
  const pageSize = Number(sp.get("pageSize") ?? 25);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 200) {
    throw new HttpError(422, "Invalid pagination");
  }

  const data = await scanAuditHistory(user, range, {
    locationId: locationParam(sp, user),
    guardId: intParam(sp, "guardId"),
    q: sp.get("q")?.trim().slice(0, 100) || null,
    module: modRaw as QrModule | "ALL",
    scanType: scanType as "ALL" | "ENTRY" | "EXIT" | "VERIFY",
    verificationStatus: ver as "ALL" | "SUCCESS" | "FAILED",
    page,
    pageSize,
  });
  return noStore(data);
});
