/**
 * Attendance alerts for HR, Admin and store managers. Stored in the existing
 * in-app `notifications` table (bell, notification page and read/unread state
 * all keep working), once per recipient thanks to (userId, dedupeKey), and
 * only for recipients whose data scope covers the employee or the store.
 */
import { execute, query } from "../../database/connection";
import { employeeInScope, type ScopeHolder } from "../data-scope";
import { loadRecipients } from "../loans/recovery/notifications";
import { broadcast } from "../realtime";
import { formatDisplayDateTime } from "../date";
import { ATT_PERM, NOTIFICATION_TYPE_LABEL } from "./constants";
import type { Executor } from "./common";

export type AlertEmployee = {
  id: number;
  employeeCode: string;
  fullName: string;
  locationId: number | null;
  departmentId: number | null;
  storeLabel: string | null;
};

export type AttendanceAlert = {
  type: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  /** What happened, without the employee/store/time (added here). */
  description: string;
  employee?: AlertEmployee | null;
  /** Store the event concerns (scan location or the employee's store). */
  locationId?: number | null;
  locationLabel?: string | null;
  dedupeKey: string;
  link?: string | null;
  at?: Date;
};

function locationVisible(scope: ScopeHolder, locationId: number | null | undefined): boolean {
  if (scope.dataScope !== "ALL") return false;
  if (!scope.scopeLocationIds.length) return true;
  return locationId != null && scope.scopeLocationIds.includes(locationId);
}

export function composeAlert(a: AttendanceAlert): { title: string; message: string } {
  const when = formatDisplayDateTime(a.at ?? new Date());
  const parts: string[] = [];
  if (a.employee) parts.push(`${a.employee.fullName} (${a.employee.employeeCode})`);
  const store = a.locationLabel ?? a.employee?.storeLabel;
  if (store) parts.push(`Store: ${store}`);
  parts.push(a.description);
  parts.push(when);
  const label = NOTIFICATION_TYPE_LABEL[a.type] ?? "Attendance alert";
  return { title: (a.employee ? `${label}: ${a.employee.fullName}` : label).slice(0, 160), message: parts.join(" · ") };
}

/** Creates the alerts for every recipient allowed to see them. Never throws. */
export async function publishAttendanceAlerts(alerts: AttendanceAlert[], conn?: Executor): Promise<number> {
  if (!alerts.length) return 0;
  try {
    const recipients = await loadRecipients(conn, ATT_PERM.view);
    const values: unknown[][] = [];
    for (const a of alerts) {
      const { title, message } = composeAlert(a);
      for (const r of recipients) {
        const visible =
          (a.employee && employeeInScope(r.scope, a.employee)) || locationVisible(r.scope, a.locationId ?? a.employee?.locationId ?? null);
        if (!visible) continue;
        values.push([
          r.id,
          a.type,
          title,
          message,
          a.link ?? (a.employee ? `/dashboard/attendance/employees/${a.employee.id}` : "/dashboard/attendance?tab=alerts"),
          a.employee?.id ?? null,
          a.locationId ?? a.employee?.locationId ?? null,
          a.severity,
          a.dedupeKey.slice(0, 160),
        ]);
      }
    }
    let inserted = 0;
    for (let i = 0; i < values.length; i += 500) {
      const res = await execute(
        "INSERT IGNORE INTO notifications (userId, type, title, message, link, employeeId, locationId, severity, dedupeKey) VALUES ?",
        [values.slice(i, i + 500)],
        conn,
      );
      inserted += res.affectedRows;
    }
    if (inserted > 0) {
      const locs = [...new Set(alerts.map((a) => a.locationId ?? a.employee?.locationId ?? null))];
      broadcast(
        "ATTENDANCE_ALERT",
        { count: inserted, type: alerts[0].type, title: composeAlert(alerts[0]).title, locationId: locs.length === 1 ? locs[0] : null },
        null,
        { permission: [ATT_PERM.view] },
      );
    }
    return inserted;
  } catch (error) {
    console.error("[attendance] could not publish alerts", error);
    return 0;
  }
}

/** Store label used in alert text, e.g. "BEL – Belagavi". */
export async function storeLabel(locationId: number | null, conn?: Executor): Promise<string | null> {
  if (!locationId) return null;
  const rows = await query<{ code: string; name: string }[]>("SELECT code, name FROM locations WHERE id = ?", [locationId], conn);
  return rows[0] ? `${rows[0].code} – ${rows[0].name}` : null;
}
