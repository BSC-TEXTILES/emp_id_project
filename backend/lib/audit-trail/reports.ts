import { createCsv, csvResponse } from "../exports/csv";
import { createTablePdf } from "../exports/pdf";
import { createWorkbook, xlsxResponse } from "../exports/xlsx";
import { getSettings } from "../settings";
import { describeEventType, formatIst, LOCATION_STATUS_LABELS, type LocationCaptureStatus } from "./catalog";
import { parseMaybeJson } from "./hash";
import { canSeeSensitive, fetchEventsForReport, maskIp, type AuditFilters, type AuditViewer } from "./queries";

/** Reports A–J from the specification, each a fixed filter over the ledger. */
export const AUDIT_REPORTS = {
  "registration-history": { code: "A", title: "Employee Registration History", filters: { categories: ["REGISTRATION"] } },
  "hr-approval-history": { code: "B", title: "HR Approval History", filters: { categories: ["HR_VERIFICATION"] } },
  "management-approval-history": { code: "C", title: "Management Approval History", filters: { categories: ["MANAGEMENT_APPROVAL"] } },
  "id-card-history": { code: "D", title: "ID Card Generation History", filters: { categories: ["ID_CARD"] } },
  "employee-activity": { code: "E", title: "Employee Activity History", filters: { subjectOnly: true } },
  "user-activity": { code: "F", title: "User Activity History", filters: {} },
  "import-history": { code: "G", title: "Excel Import History", filters: { categories: ["IMPORT"] } },
  "export-history": { code: "H", title: "Excel Export History", filters: { categories: ["EXPORT"] } },
  "location-audit": { code: "I", title: "Location Audit History", filters: { locationOnly: true } },
  "lifecycle": {
    code: "J",
    title: "Complete Employee Lifecycle Report",
    filters: { categories: ["REGISTRATION", "HR_VERIFICATION", "MANAGEMENT_APPROVAL", "ID_CARD", "EMPLOYEE"], subjectOnly: true },
  },
} as const satisfies Record<string, { code: string; title: string; filters: Partial<AuditFilters> }>;
export type AuditReportKey = keyof typeof AUDIT_REPORTS;

export function isAuditReport(value: string): value is AuditReportKey {
  return Object.prototype.hasOwnProperty.call(AUDIT_REPORTS, value);
}

const COLUMNS = [
  { header: "Employee ID", key: "employeeCode", width: 70 },
  { header: "Employee Name", key: "employeeName", width: 95 },
  { header: "Location", key: "location", width: 45 },
  { header: "Activity", key: "activity", width: 110 },
  { header: "Performed By", key: "actorName", width: 80 },
  { header: "User Role", key: "actorRole", width: 65 },
  { header: "Date (IST)", key: "date", width: 55 },
  { header: "Exact Timestamp (IST)", key: "timestamp", width: 105 },
  { header: "IP Address", key: "ip", width: 65 },
  { header: "Location Capture", key: "locationCapture", width: 95 },
  { header: "Previous Data", key: "previousData", width: 120 },
  { header: "Updated Data", key: "updatedData", width: 120 },
  { header: "Remarks", key: "remarks", width: 140 },
  { header: "Status", key: "status", width: 45 },
  { header: "Transaction ID", key: "transactionId", width: 105 },
] as const;

const json = (v: unknown) => {
  const parsed = parseMaybeJson(v);
  if (parsed == null) return "";
  return typeof parsed === "string" ? parsed : JSON.stringify(parsed);
};

export async function buildAuditReportRows(viewer: AuditViewer, report: AuditReportKey, filters: AuditFilters) {
  const def = AUDIT_REPORTS[report];
  const rows = await fetchEventsForReport(viewer, { ...filters, ...def.filters });
  const sensitive = canSeeSensitive(viewer);
  const data = rows.map((r) => {
    const status = (r.captureStatus ?? r.locationCaptureStatus) as LocationCaptureStatus;
    const coords =
      sensitive && r.latitude != null && r.longitude != null
        ? ` (${Number(r.latitude).toFixed(5)}, ${Number(r.longitude).toFixed(5)}${r.accuracyMeters != null ? ` ±${Math.round(Number(r.accuracyMeters))} m` : ""})`
        : "";
    const ts = formatIst(r.occurredAt, true);
    return {
      employeeCode: r.employeeCode ?? "",
      employeeName: r.employeeName ?? "",
      location: r.locationCode ?? "",
      activity: `${describeEventType(r.eventType).label} [${r.eventType}]`,
      actorName: r.actorName ?? "System / public",
      actorRole: r.actorRole ?? "",
      date: ts.slice(0, 10),
      timestamp: ts,
      ip: (sensitive ? r.ip : maskIp(r.ip)) ?? "",
      locationCapture: `${LOCATION_STATUS_LABELS[status] ?? status}${coords}`,
      previousData: json(r.previousData),
      updatedData: json(r.updatedData),
      remarks: [r.description, r.remarks].filter(Boolean).join(" | "),
      status: r.result,
      transactionId: r.transactionId,
    };
  });
  return { def, data };
}

/** WinAnsi-only text for the standard PDF fonts. */
const pdfSafe = (s: string) =>
  s
    .replace(/[→⇒]/g, "->")
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/±/g, "+/-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export async function renderAuditReport(
  def: { code: string; title: string },
  data: Record<string, string>[],
  format: "xlsx" | "csv" | "pdf",
  subtitle: string,
): Promise<Response> {
  const stamp = new Date().toISOString().slice(0, 10);
  const base = `BSC_Audit_${def.code}_${def.title.replace(/[^A-Za-z0-9]+/g, "_")}_${stamp}`;
  if (format === "csv") {
    return csvResponse(
      createCsv(
        COLUMNS.map((c) => c.header),
        data.map((row) => COLUMNS.map((c) => row[c.key])),
      ),
      `${base}.csv`,
    );
  }
  const settings = await getSettings();
  if (format === "xlsx") {
    const buffer = await createWorkbook(
      [
        {
          name: def.title.slice(0, 31),
          columns: COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.round(c.width / 5), numFmt: "@" })),
          rows: data,
          freezeCols: 2,
        },
      ],
      { title: `${def.title} — ${subtitle}`, company: settings.companyName },
    );
    return xlsxResponse(buffer, `${base}.xlsx`);
  }
  const pdf = await createTablePdf({
    title: pdfSafe(`${def.code}. ${def.title}`),
    subtitle: pdfSafe(subtitle),
    company: pdfSafe(settings.companyName),
    companyAddress: settings.companyAddress ? pdfSafe(settings.companyAddress) : undefined,
    columns: COLUMNS.map((c) => ({ header: c.header, width: c.width })),
    rows: data.map((row) => COLUMNS.map((c) => pdfSafe(row[c.key] ?? ""))),
    landscape: true,
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${base}.pdf"`,
      "Content-Length": String(pdf.length),
      "Cache-Control": "no-store",
    },
  });
}
