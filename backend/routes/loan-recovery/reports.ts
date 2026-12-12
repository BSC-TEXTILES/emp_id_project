import type { NextRequest } from "next/server";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { can } from "../../lib/auth";
import { xlsxResponse } from "../../lib/exports/xlsx";
import { buildReport, REPORT_TYPES, reportRowsForScreen, reportToPdf, reportToXlsx, type ReportType } from "../../lib/loans/recovery/reports";
import { writeLoanAudit } from "../../lib/loans/recovery/common";
import { PERM, intParam, ip, portfolioFilters } from "./_shared";
import { filtersFromQuery, trackDownload } from "../../lib/audit-trail/tracker";

const STATUSES = ["ACTIVE", "CLOSED", "OVERDUE", "PARTIAL", "DUE_TODAY", "DUE_SOON", "UPCOMING", "NOT_STARTED"];

async function loanReportImpl(req: NextRequest): Promise<Response> {
  const user = await requireApiUser(PERM.view);
  await ensureDbSynced().catch(() => undefined);
  const sp = req.nextUrl.searchParams;
  const type = (sp.get("type") ?? "EMPLOYEE") as ReportType;
  if (!(type in REPORT_TYPES)) throw new HttpError(422, "Unknown report type");
  const status = sp.get("status");
  const filters = {
    ...portfolioFilters(req, user),
    year: intParam(req, "year", { min: 2000, max: 2100 }),
    month: intParam(req, "month", { min: 1, max: 12 }),
    status: status && STATUSES.includes(status) ? status : null,
  };
  const report = await buildReport(user, type, filters);
  const format = sp.get("format") ?? "json";
  if (format === "json") return json(reportRowsForScreen(report));
  if (!can(user, PERM.export)) throw new HttpError(403, "You do not have permission to export loan reports");
  await writeLoanAudit({ actor: user, action: "REPORT_EXPORTED", entityType: "loan_report", ip: ip(req), details: { type, format, filters } });
  const name = `${report.title.replace(/[^A-Za-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 10)}`;
  if (format === "xlsx") return xlsxResponse(await reportToXlsx(report), `${name}.xlsx`);
  if (format === "pdf") {
    const pdf = await reportToPdf(report);
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}.pdf"`, "Cache-Control": "no-store" },
    });
  }
  throw new HttpError(422, "Unknown format");
}

export const GET = handler(
  trackDownload(loanReportImpl, (req) => {
    const p = req.nextUrl.searchParams;
    const format = p.get("format") ?? "json";
    return {
      kind: "EXPORT",
      skip: format === "json",
      reportName: `loan-report:${p.get("type") ?? "summary"}`,
      format,
      filters: filtersFromQuery(req, ["format"]),
    };
  }),
);
