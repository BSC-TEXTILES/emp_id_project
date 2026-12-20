import { HttpError, handler, requireApiUser } from "../../lib/http";
import { recordAuditEvent } from "../../lib/audit-trail/ledger";
import { ATT_PERM, REPORT_LABEL, REPORT_TYPES, type AttendanceReportType } from "../../lib/attendance/constants";
import { intParam, locationParam, parseRange, requestIp } from "../../lib/attendance/common";
import { exportReport } from "../../lib/attendance/reports";
import { assertEmployeeIdInScope } from "../../lib/scope";
import { fileResponse } from "./_shared";

/** Excel / PDF attendance reports. */
export const GET = handler(async (req) => {
  const user = await requireApiUser(ATT_PERM.export);
  const sp = req.nextUrl.searchParams;
  const type = sp.get("type") as AttendanceReportType;
  if (!(REPORT_TYPES as readonly string[]).includes(type)) throw new HttpError(422, "Choose a report");
  const format = sp.get("format") === "pdf" ? "pdf" : "xlsx";
  const range = parseRange(sp);
  const employeeId = intParam(sp, "employeeId");
  if (employeeId) await assertEmployeeIdInScope(user, employeeId);
  const locationId = locationParam(sp, user);
  const file = await exportReport(user, type, range, { locationId, employeeId }, format);
  await recordAuditEvent({
    eventType: "ATTENDANCE_REPORT_EXPORTED",
    description: `${REPORT_LABEL[type]} (${format.toUpperCase()}, ${file.count} rows)`,
    actor: user,
    permission: ATT_PERM.export,
    employeeId,
    locationId,
    entity: "attendance_report",
    entityId: type,
    metadata: { type, format, from: range.from, to: range.to, rows: file.count },
    ip: requestIp(req),
    userAgent: req.headers.get("user-agent"),
  });
  return fileResponse(file.body, file.fileName, file.contentType);
});
