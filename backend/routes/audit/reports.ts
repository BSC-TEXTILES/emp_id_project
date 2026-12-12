import { NextRequest } from "next/server";
import { handler, requireApiUser, HttpError } from "../../lib/http";
import { noteAudit } from "../../lib/audit-trail/context";
import { formatIst } from "../../lib/audit-trail/catalog";
import { parseFilters } from "../../lib/audit-trail/queries";
import { AUDIT_REPORTS, buildAuditReportRows, isAuditReport, renderAuditReport } from "../../lib/audit-trail/reports";
import { filtersFromQuery, trackDownload } from "../../lib/audit-trail/tracker";

/**
 * GET /api/audit/reports?report=<key>&format=xlsx|csv|pdf&<filters>
 * Reports A–J. Each generation, delivery or failure is itself recorded in the
 * export history (trackDownload), with the filters and record count.
 */
async function reportImpl(req: NextRequest): Promise<Response> {
  const user = await requireApiUser("audit_trail.export");
  const sp = req.nextUrl.searchParams;
  const report = sp.get("report") ?? "";
  if (!isAuditReport(report)) throw new HttpError(422, "Unknown audit report");
  const format = (sp.get("format") ?? "xlsx") as "xlsx" | "csv" | "pdf";
  if (!["xlsx", "csv", "pdf"].includes(format)) throw new HttpError(422, "Unsupported format");

  const { def, data } = await buildAuditReportRows(user, report, parseFilters(sp));
  if (format === "pdf" && data.length > 5000) {
    throw new HttpError(422, `This report has ${data.length} rows; PDF is limited to 5,000. Narrow the date range or use Excel.`);
  }
  noteAudit({ recordCount: data.length });
  const from = sp.get("from");
  const to = sp.get("to");
  const subtitle = `${data.length} record(s) · ${from || to ? `${from ?? "start"} to ${to ?? "today"}` : "all dates"} · generated ${formatIst(new Date())} by ${user.name}`;
  return renderAuditReport(def, data, format, subtitle);
}

export const GET = handler(
  trackDownload(reportImpl, (req) => {
    const sp = req.nextUrl.searchParams;
    const report = sp.get("report") ?? "";
    return {
      kind: "EXPORT",
      reportName: `audit:${isAuditReport(report) ? `${AUDIT_REPORTS[report].code}-${report}` : report}`,
      format: sp.get("format") ?? "xlsx",
      filters: filtersFromQuery(req, ["report", "format"]),
      permission: "audit_trail.export",
    };
  }),
);
