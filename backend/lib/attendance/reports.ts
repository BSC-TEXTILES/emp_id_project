/**
 * Attendance reports in Excel (with embedded photographs) and PDF.
 */
import type { SessionUser } from "../auth";
import { HttpError } from "../http";
import { getSettings } from "../settings";
import { formatDisplayDate, formatDisplayDateTime, timeIst } from "../date";
import { createWorkbook, loadEmployeePhotos, type SheetColumn } from "../exports/xlsx";
import { createTablePdf, type PdfColumn } from "../exports/pdf";
import { compareEmployeeCodeAsc } from "../sort";
import { query } from "../../database/connection";
import {
  INACTIVE_STATUS_CODES,
  REPORT_LABEL,
  SCAN_RESULT_LABEL,
  WORKING_STATUS_SHORT,
  type AttendanceReportType,
  type ScanResult,
  type WorkingStatus,
} from "./constants";
import { employeeScopeSql, iso, num, type DateRange } from "./common";
import { scanRows, statusHistory, summary, trackingAll } from "./queries";

const LIMIT = 5000;

type Col = { key: string; header: string; width: number };
type Row = Record<string, string | number | null>;

const time = (v: string | null | undefined) => (v ? timeIst(new Date(v)) : "");
const dateTime = (v: string | null | undefined) => (v ? formatDisplayDateTime(v) : "");
const duration = (inAt: string | null, outAt: string | null) => {
  if (!inAt || !outAt) return "";
  const m = Math.round((new Date(outAt).getTime() - new Date(inAt).getTime()) / 60_000);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

async function dailyRows(user: SessionUser, range: DateRange, locationId: number | null, employeeId: number | null) {
  const scope = employeeScopeSql(user, "e");
  const rows = await query<Record<string, unknown>[]>(
    `SELECT a.employeeId, DATE_FORMAT(a.attendanceDate, '%Y-%m-%d') AS d, a.status, a.checkInAt, a.checkOutAt, a.closedBy, a.remarks,
            e.employeeCode, e.fullName, des.name AS designation, dep.name AS department, sec.name AS section,
            loc.code AS storeCode, aloc.code AS assignedStore
       FROM attendance_records a
       JOIN employees e ON e.id = a.employeeId
       LEFT JOIN designations des ON des.id = e.designationId
       LEFT JOIN departments dep ON dep.id = e.departmentId
       LEFT JOIN employee_sections sec ON sec.id = e.sectionId
       LEFT JOIN locations loc ON loc.id = a.locationId
       LEFT JOIN locations aloc ON aloc.id = e.locationId
      WHERE a.attendanceDate BETWEEN ? AND ? AND ${scope.sql}${locationId ? " AND a.locationId = ?" : ""}${employeeId ? " AND a.employeeId = ?" : ""}
      ORDER BY a.attendanceDate DESC, loc.code, e.fullName LIMIT ?`,
    [range.from, range.to, ...scope.params, ...(locationId ? [locationId] : []), ...(employeeId ? [employeeId] : []), LIMIT],
  );
  return rows.map((r) => {
    const inAt = iso(r.checkInAt);
    const outAt = iso(r.checkOutAt);
    return {
      employeeId: num(r.employeeId),
      date: formatDisplayDate(r.d as string),
      code: r.employeeCode as string,
      name: r.fullName as string,
      designation: (r.designation as string) ?? "",
      department: (r.department as string) ?? "",
      section: (r.section as string) ?? "",
      store: (r.storeCode as string) ?? "",
      checkIn: time(inAt),
      checkOut: time(outAt),
      hours: duration(inAt, outAt),
      status: r.status === "CHECKED_IN" ? "Checked in" : r.closedBy === "ADMIN" ? "Checked out (by admin)" : r.closedBy === "STATUS_CHANGE" ? "Closed (status change)" : "Checked out",
      remarks: (r.remarks as string) ?? "",
    };
  });
}

export async function buildReport(
  user: SessionUser,
  type: AttendanceReportType,
  range: DateRange,
  opts: { locationId: number | null; employeeId: number | null },
): Promise<{ title: string; columns: Col[]; rows: Row[]; employeeIds: (number | null)[]; withPhotos: boolean }> {
  const title = REPORT_LABEL[type];
  switch (type) {
    case "daily": {
      const rows = await dailyRows(user, range, opts.locationId, opts.employeeId);
      return {
        title,
        withPhotos: true,
        columns: [
          { key: "photo", header: "Photo", width: 12 },
          { key: "date", header: "Date", width: 12 },
          { key: "code", header: "Employee ID", width: 13 },
          { key: "name", header: "Employee Name", width: 24 },
          { key: "designation", header: "Designation", width: 18 },
          { key: "department", header: "Department", width: 16 },
          { key: "section", header: "Section", width: 14 },
          { key: "store", header: "Store", width: 8 },
          { key: "checkIn", header: "Check-in", width: 10 },
          { key: "checkOut", header: "Check-out", width: 10 },
          { key: "hours", header: "Hours", width: 9 },
          { key: "status", header: "Status", width: 18 },
          { key: "remarks", header: "Remarks", width: 22 },
        ],
        rows: rows.map(({ employeeId: _e, ...r }) => ({ photo: "", ...r })),
        employeeIds: rows.map((r) => r.employeeId),
      };
    }
    case "employee": {
      const scans = await scanRows(user, { from: range.from, to: range.to, employeeId: opts.employeeId, locationId: opts.locationId, group: "all", q: null }, LIMIT, 0);
      scans.sort((a, b) => compareEmployeeCodeAsc(a.employeeCode, b.employeeCode) || (a.scannedAt ?? "").localeCompare(b.scannedAt ?? ""));
      return {
        title: opts.employeeId && scans[0] ? `${title} — ${scans[0].employeeName} (${scans[0].employeeCode})` : title,
        withPhotos: false,
        columns: [
          { key: "code", header: "Employee ID", width: 13 },
          { key: "name", header: "Employee Name", width: 24 },
          { key: "scannedAt", header: "Scan Date & Time", width: 20 },
          { key: "action", header: "Action", width: 11 },
          { key: "result", header: "Verification Result", width: 22 },
          { key: "store", header: "Scanned At", width: 10 },
          { key: "assigned", header: "Assigned Store", width: 10 },
          { key: "method", header: "Method", width: 9 },
          { key: "by", header: "Scanned By", width: 18 },
          { key: "device", header: "Device / Browser", width: 22 },
          { key: "gps", header: "Device GPS (not proof of store)", width: 26 },
        ],
        rows: scans.map((s) => ({
          code: s.employeeCode ?? "",
          name: s.employeeName ?? "Unknown",
          scannedAt: dateTime(s.scannedAt),
          action: s.action === "NONE" ? "—" : s.action === "CHECK_IN" ? "Check-in" : "Check-out",
          result: SCAN_RESULT_LABEL[s.result as ScanResult] ?? s.result,
          store: s.scanStoreCode ?? "",
          assigned: s.assignedStoreCode ?? "",
          method: s.method,
          by: s.scannedBy ?? "",
          device: s.device ?? "",
          gps: s.gps ? `${s.gps.latitude.toFixed(5)}, ${s.gps.longitude.toFixed(5)}${s.gps.accuracyM != null ? ` (±${s.gps.accuracyM} m)` : ""}` : "",
        })),
        employeeIds: scans.map(() => null),
      };
    }
    case "store": {
      const data = await summary(user, range, opts.locationId);
      const rows: Row[] = data.stores.map((s) => ({
        store: `${s.code} – ${s.name}${s.isActive ? "" : " (disabled)"}`,
        registered: s.counts.totalRegistered,
        active: s.counts.active,
        checkedIn: s.counts.checkedIn,
        totalCheckIns: s.counts.totalCheckIns,
        checkedOut: s.counts.checkedOut,
        working: s.counts.currentlyWorking,
        notCheckedIn: s.counts.notCheckedIn,
        onLeave: s.counts.onLeave,
        inactive: s.counts.inactive,
        disabled: s.counts.disabled,
        invalid: s.counts.invalidScans,
      }));
      const t = data.totals;
      rows.push({ store: "ALL STORES", registered: t.totalRegistered, active: t.active, checkedIn: t.checkedIn, totalCheckIns: t.totalCheckIns, checkedOut: t.checkedOut, working: t.currentlyWorking, notCheckedIn: t.notCheckedIn, onLeave: t.onLeave, inactive: t.inactive, disabled: t.disabled, invalid: t.invalidScans });
      return {
        title,
        withPhotos: false,
        columns: [
          { key: "store", header: "Store", width: 24 },
          { key: "registered", header: "Registered", width: 11 },
          { key: "active", header: "Active", width: 9 },
          { key: "checkedIn", header: "Employees Checked In", width: 14 },
          { key: "totalCheckIns", header: "Check-ins (days)", width: 12 },
          { key: "checkedOut", header: "Checked Out", width: 11 },
          { key: "working", header: "Working Now", width: 11 },
          { key: "notCheckedIn", header: "Not Checked In", width: 12 },
          { key: "onLeave", header: "On Leave", width: 9 },
          { key: "inactive", header: "Inactive", width: 9 },
          { key: "disabled", header: "Disabled / Transferred", width: 14 },
          { key: "invalid", header: "Refused Scans", width: 11 },
        ],
        rows,
        employeeIds: rows.map(() => null),
      };
    }
    case "working":
    case "inactive": {
      const list = await trackingAll(user, { q: null, locationId: opts.locationId, workingStatus: null, statusCode: null });
      const blocked = new Set<string>([...INACTIVE_STATUS_CODES, "DISABLED", "TRANSFERRED"]);
      const picked = type === "inactive" ? list.filter((r) => blocked.has(r.statusCode)) : list;
      let lastChange = new Map<number, { at: string | null; reason: string | null; by: string | null }>();
      if (type === "inactive" && picked.length) {
        const hist = await statusHistory(user, { employeeId: null, from: null, to: null, locationId: opts.locationId }, LIMIT);
        for (const h of hist) if (!lastChange.has(h.employeeId)) lastChange.set(h.employeeId, { at: h.createdAt, reason: h.reason, by: h.changedBy });
      } else lastChange = new Map();
      const columns: Col[] = [
        { key: "photo", header: "Photo", width: 12 },
        { key: "code", header: "Employee ID", width: 13 },
        { key: "name", header: "Employee Name", width: 24 },
        { key: "designation", header: "Designation", width: 18 },
        { key: "department", header: "Department", width: 16 },
        { key: "section", header: "Section", width: 14 },
        { key: "store", header: "Store", width: 8 },
        { key: "status", header: type === "working" ? "Working Status" : "Employment Status", width: 16 },
      ];
      if (type === "working") columns.push({ key: "checkIn", header: "Today Check-in", width: 12 }, { key: "checkOut", header: "Today Check-out", width: 12 }, { key: "lastScan", header: "Last Scan", width: 20 });
      else columns.push({ key: "changedAt", header: "Status Changed", width: 20 }, { key: "changedBy", header: "Changed By", width: 18 }, { key: "reason", header: "Reason", width: 26 }, { key: "lastAttendance", header: "Last Attendance", width: 14 });
      const rows = picked.map((r) => {
        const base: Row = {
          photo: "",
          code: r.employeeCode,
          name: r.fullName,
          designation: r.designation ?? "",
          department: r.department ?? "",
          section: r.section ?? "",
          store: r.storeCode ?? "Unassigned",
          status: type === "working" ? WORKING_STATUS_SHORT[r.workingStatus as WorkingStatus] : r.statusName ?? r.statusCode,
        };
        if (type === "working") Object.assign(base, { checkIn: time(r.today?.checkInAt), checkOut: time(r.today?.checkOutAt), lastScan: dateTime(r.lastScan?.scannedAt) });
        else {
          const c = lastChange.get(r.id);
          Object.assign(base, { changedAt: dateTime(c?.at), changedBy: c?.by ?? "", reason: c?.reason ?? "", lastAttendance: r.lastAttendance ? formatDisplayDate(r.lastAttendance.date) : "" });
        }
        return base;
      });
      return { title, withPhotos: true, columns, rows, employeeIds: picked.map((r) => r.id) };
    }
    case "invalid": {
      const scans = await scanRows(user, { from: range.from, to: range.to, employeeId: opts.employeeId, locationId: opts.locationId, group: "rejected", q: null }, LIMIT, 0);
      return {
        title,
        withPhotos: false,
        columns: [
          { key: "scannedAt", header: "Date & Time", width: 20 },
          { key: "store", header: "Scanned At", width: 10 },
          { key: "result", header: "Result", width: 22 },
          { key: "code", header: "Employee ID", width: 13 },
          { key: "name", header: "Employee Name", width: 22 },
          { key: "status", header: "Employee Status", width: 13 },
          { key: "assigned", header: "Assigned Store", width: 10 },
          { key: "message", header: "Details", width: 40 },
          { key: "by", header: "Scanned By", width: 18 },
          { key: "device", header: "Device / Browser", width: 22 },
        ],
        rows: scans.map((s) => ({
          scannedAt: dateTime(s.scannedAt),
          store: s.scanStoreCode ?? "",
          result: SCAN_RESULT_LABEL[s.result as ScanResult] ?? s.result,
          code: s.employeeCode ?? "",
          name: s.employeeName ?? "Unknown / invalid QR",
          status: s.employeeStatusCode ?? "",
          assigned: s.assignedStoreCode ?? "",
          message: s.message ?? "",
          by: s.scannedBy ?? "",
          device: s.device ?? "",
        })),
        employeeIds: scans.map(() => null),
      };
    }
    case "status": {
      const hist = await statusHistory(user, { employeeId: opts.employeeId, from: range.from, to: range.to, locationId: opts.locationId }, LIMIT);
      return {
        title,
        withPhotos: false,
        columns: [
          { key: "at", header: "Date & Time", width: 20 },
          { key: "code", header: "Employee ID", width: 13 },
          { key: "name", header: "Employee Name", width: 24 },
          { key: "change", header: "Change", width: 12 },
          { key: "from", header: "From", width: 18 },
          { key: "to", header: "To", width: 18 },
          { key: "reason", header: "Reason", width: 30 },
          { key: "by", header: "Changed By", width: 18 },
        ],
        rows: hist.map((h) => ({
          at: dateTime(h.createdAt),
          code: h.employeeCode,
          name: h.employeeName,
          change: h.source === "TRANSFER" ? "Store transfer" : "Status",
          from: h.source === "TRANSFER" ? h.fromStore ?? "—" : h.fromStatus ?? "—",
          to: h.source === "TRANSFER" ? h.toStore ?? "—" : h.toStatus ?? "—",
          reason: h.reason ?? "",
          by: h.changedBy ?? "",
        })),
        employeeIds: hist.map(() => null),
      };
    }
    default:
      throw new HttpError(422, "Unknown report");
  }
}

export async function exportReport(
  user: SessionUser,
  type: AttendanceReportType,
  range: DateRange,
  opts: { locationId: number | null; employeeId: number | null },
  format: "xlsx" | "pdf",
) {
  const report = await buildReport(user, type, range, opts);
  const app = await getSettings().catch(() => ({ companyName: "BSC Textiles" }) as { companyName: string });
  const company = app.companyName || "BSC Textiles";
  const store = opts.locationId ? (await query<{ code: string }[]>("SELECT code FROM locations WHERE id = ?", [opts.locationId]))[0]?.code : null;
  const period = type === "working" || type === "inactive" ? `As of ${formatDisplayDateTime(new Date())}` : `${formatDisplayDate(range.from)} to ${formatDisplayDate(range.to)}`;
  const subtitle = `${period} · ${store ? `Store ${store}` : "All permitted stores"} · ${report.rows.length} row(s)`;
  const base = `Attendance-${type}-${range.to}${store ? `-${store}` : ""}`;

  const ids = report.employeeIds.filter((id): id is number => id != null);
  const photosById = report.withPhotos && ids.length ? await loadEmployeePhotos(ids) : new Map<number, Uint8Array>();

  if (format === "xlsx") {
    const columns: SheetColumn[] = report.columns.map((c) => ({ key: c.key, header: c.header, width: c.width }));
    const photoData = new Map<number, Uint8Array>();
    report.employeeIds.forEach((id, i) => {
      const p = id != null ? photosById.get(id) : undefined;
      if (p) photoData.set(i + 1, p);
    });
    const buffer = await createWorkbook(
      [{ name: report.title.slice(0, 31), columns, rows: report.rows, photoColumnKey: report.withPhotos ? "photo" : undefined, photoData: report.withPhotos ? photoData : undefined, freezeCols: report.withPhotos ? 3 : 2 }],
      { title: `${report.title} — ${subtitle}`, company },
    );
    return { body: new Uint8Array(buffer), fileName: `${base}.xlsx`, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", count: report.rows.length };
  }

  const columns: PdfColumn[] = report.columns.map((c) => ({ header: c.header, width: c.key === "photo" ? 40 : c.width * 6 }));
  const rows = report.rows.map((r) => report.columns.map((c) => (c.key === "photo" ? "" : r[c.key] === null || r[c.key] === undefined || r[c.key] === "" ? "—" : String(r[c.key]))));
  const bytes = await createTablePdf({
    title: report.title,
    subtitle,
    company,
    columns,
    rows,
    landscape: true,
    photos: report.withPhotos ? report.employeeIds.map((id) => (id != null ? photosById.get(id) ?? null : null)) : undefined,
  });
  return { body: bytes, fileName: `${base}.pdf`, contentType: "application/pdf", count: report.rows.length };
}
