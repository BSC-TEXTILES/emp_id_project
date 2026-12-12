import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, requireApiUser, HttpError } from "../../lib/http";
import { createWorkbook, xlsxResponse } from "../../lib/exports/xlsx";
import { createTablePdf } from "../../lib/exports/pdf";
import { getSettings } from "../../lib/settings";
import { filtersFromQuery, trackDownload } from "../../lib/audit-trail/tracker";

async function errorExportImpl(req: NextRequest): Promise<Response> {
  const user = await requireApiUser();
  if (
    user.roleCode !== "SUPER_ADMIN" &&
    user.roleCode !== "HR_ADMIN" &&
    !user.permissions.includes("error_tracking.view")
  ) {
    throw new HttpError(403, "Forbidden");
  }

  const format = (req.nextUrl.searchParams.get("format") ?? "xlsx").toLowerCase();
  const [errors, settings] = await Promise.all([
    db.systemError.findMany({ orderBy: { lastOccurrenceAt: "desc" }, take: 2000 }),
    getSettings(),
  ]);

  const rows = errors.map((e) => ({
    errorCode: e.errorCode,
    title: e.title,
    category: e.category,
    severity: e.severity,
    moduleName: e.moduleName,
    status: e.status,
    occurrences: e.occurrences,
    routeOrEndpoint: e.apiEndpoint || e.routePath || "—",
    assignedTo: e.assignedToName || "Unassigned",
    lastOccurrence: new Date(e.lastOccurrenceAt).toISOString().slice(0, 19).replace("T", " "),
  }));

  if (format === "pdf") {
    const pdf = await createTablePdf({
      title: "BSC Textiles — System Error Tracking Report",
      subtitle: `${rows.length} tracked issue(s)`,
      company: settings.companyName,
      companyAddress: settings.companyAddress,
      columns: [
        { header: "Error ID", width: 14 },
        { header: "Severity", width: 10 },
        { header: "Category", width: 12 },
        { header: "Module", width: 14 },
        { header: "Title", width: 28 },
        { header: "Status", width: 12 },
        { header: "Hits", width: 8 },
        { header: "Last Seen", width: 18 },
      ],
      rows: rows.map((r) => [
        r.errorCode,
        r.severity,
        r.category,
        r.moduleName,
        r.title.slice(0, 50),
        r.status,
        String(r.occurrences),
        r.lastOccurrence,
      ]),
    });
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="BSC_Error_Tracking_Report.pdf"',
        "Cache-Control": "no-store",
      },
    });
  }

  const buffer = await createWorkbook(
    [
      {
        name: "System Errors",
        columns: [
          { header: "Error ID", key: "errorCode", width: 18 },
          { header: "Title", key: "title", width: 34 },
          { header: "Category", key: "category", width: 14 },
          { header: "Severity", key: "severity", width: 12 },
          { header: "Module", key: "moduleName", width: 18 },
          { header: "Status", key: "status", width: 14 },
          { header: "Occurrences", key: "occurrences", width: 12 },
          { header: "Route / Endpoint", key: "routeOrEndpoint", width: 28 },
          { header: "Assigned Developer", key: "assignedTo", width: 20 },
          { header: "Last Occurrence", key: "lastOccurrence", width: 20 },
        ],
        rows,
        freezeCols: 2,
      },
    ],
    { title: "Error Tracking Report", company: settings.companyName },
  );

  return xlsxResponse(buffer, "BSC_Error_Tracking_Report.xlsx");
}

export const GET = handler(
  trackDownload(errorExportImpl, (req) => {
    const p = req.nextUrl.searchParams;
    return {
      kind: "EXPORT",
      reportName: "error-tracking",
      format: p.get("format") ?? "csv",
      filters: filtersFromQuery(req, ["format"]),
      permission: "error_tracking.view",
    };
  }),
);
