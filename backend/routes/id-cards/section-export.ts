import type { NextRequest } from "next/server";
import { clientIp, handler, HttpError, requireApiUser } from "../../lib/http";
import { noteAudit } from "../../lib/audit-trail/context";
import { filtersFromQuery, trackDownload } from "../../lib/audit-trail/tracker";
import { buildSectionIdCardExport } from "../../lib/id-card/section-export";

/**
 * GET /api/id-cards/section-export?sectionId=123&format=xlsx|csv
 * Exports ONLY employees in the selected section, with all ID card fields,
 * single permanent QR code (embedded PNG in Excel / payload URL in CSV) and photos.
 */
async function exportSectionImpl(req: NextRequest): Promise<Response> {
  const user = await requireApiUser();
  const sp = req.nextUrl.searchParams;
  const rawSectionId = sp.get("sectionId");
  const sectionId = Number(rawSectionId);
  if (!rawSectionId || !Number.isInteger(sectionId) || sectionId <= 0) {
    throw new HttpError(422, "Select a valid section before downloading.");
  }
  const rawFormat = sp.get("format");
  if (rawFormat !== "xlsx" && rawFormat !== "csv") {
    throw new HttpError(422, "Format must be xlsx or csv.");
  }

  const { response, sectionName, recordCount } = await buildSectionIdCardExport(user, {
    sectionId,
    format: rawFormat,
    ip: clientIp(req),
  });
  noteAudit({ recordCount, description: `Section-wise ID Card Details (${sectionName})` });
  return response;
}

export const GET = handler(
  trackDownload(exportSectionImpl, (req) => ({
    kind: "EXPORT",
    reportName: "section-id-card-details",
    format: req.nextUrl.searchParams.get("format") === "csv" ? "csv" : "xlsx",
    filters: filtersFromQuery(req, ["sectionId", "format"]),
    permission: "qr.view",
  })),
);
