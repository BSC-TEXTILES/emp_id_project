import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { can } from "../../lib/auth";
import { ledgerEvent, parseFilters } from "../../lib/lunch/common";
import { LUNCH_PERM, REPORT_TYPES, type ReportType } from "../../lib/lunch/constants";
import { exportReport, groupedReport } from "../../lib/lunch/reports";
import { listRecords } from "../../lib/lunch/records";
import { fileResponse, pageParams } from "./_shared";

export const GET = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.view);
  const sp = req.nextUrl.searchParams;
  const type = sp.get("type") ?? "monthly";
  if (!(REPORT_TYPES as readonly string[]).includes(type)) throw new HttpError(422, "Unknown report type");
  const filters = parseFilters(sp, user);
  const format = sp.get("format");
  if (format) {
    if (format !== "xlsx" && format !== "pdf") throw new HttpError(422, "Unknown export format");
    if (!can(user, LUNCH_PERM.export)) throw new HttpError(403, "You do not have permission to export lunch amount reports");
    const file = await exportReport(user, type as ReportType, filters, format, { sort: sp.get("sort"), dir: sp.get("dir") });
    await ledgerEvent("LUNCH_REPORT_EXPORTED", `Lunch amount ${type} report exported as ${format.toUpperCase()} (${file.count} rows)`, "lunch_report", type, LUNCH_PERM.export);
    return fileResponse(file.body, file.fileName, file.contentType);
  }
  if (type === "complete") {
    return json({ type, ...(await listRecords(user, filters, { ...pageParams(req, 50, 200), sort: sp.get("sort"), dir: sp.get("dir") })) });
  }
  return json({ type, ...(await groupedReport(user, type as Exclude<ReportType, "complete">, filters)) });
});
