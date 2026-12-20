import type { NextRequest } from "next/server";
import { withTransaction, execute } from "../../database/connection";
import { can } from "../../lib/auth";
import { HttpError, handler, json, parseJson, requireApiUser } from "../../lib/http";
import { recordAuditEvent } from "../../lib/audit-trail/ledger";
import { ATT_PERM } from "../../lib/attendance/constants";
import { loadAttendanceSettings, loadDuplicateScanInterval, requestIp, validateSettings } from "../../lib/attendance/common";

export const GET = handler(async () => {
  const user = await requireApiUser();
  if (!can(user, ATT_PERM.settings) && !can(user, "security.manage")) {
    throw new HttpError(403, "You do not have permission to view attendance/security settings");
  }
  const [settings, duplicateScanIntervalSeconds] = await Promise.all([
    loadAttendanceSettings(),
    loadDuplicateScanInterval(),
  ]);
  return json({ ...settings, duplicateScanIntervalSeconds });
});

export const PUT = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!can(user, ATT_PERM.settings) && !can(user, "security.manage")) {
    throw new HttpError(403, "You do not have permission to update attendance/security settings");
  }
  const updates = validateSettings(await parseJson(req));
  const before = { ...(await loadAttendanceSettings()), duplicateScanIntervalSeconds: await loadDuplicateScanInterval() };
  await withTransaction(async (conn) => {
    for (const [key, value] of Object.entries(updates)) {
      await execute(
        "INSERT INTO attendance_settings (`key`, `value`, updatedById) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updatedById = VALUES(updatedById)",
        [key, value, user.id],
        conn,
      );
    }
  });
  const after = { ...(await loadAttendanceSettings()), duplicateScanIntervalSeconds: await loadDuplicateScanInterval() };
  await recordAuditEvent({
    eventType: "ATTENDANCE_SETTINGS_UPDATED",
    description: `Attendance settings changed: ${Object.keys(updates).join(", ")}`,
    actor: user,
    permission: ATT_PERM.settings,
    entity: "attendance_settings",
    previousData: before,
    updatedData: after,
    ip: requestIp(req),
    userAgent: req.headers.get("user-agent"),
  });
  return json(after);
});
