import { query } from "../../database/connection";
import { can } from "../../lib/auth";
import { HttpError, handler, noStore, requireApiUser } from "../../lib/http";
import { ATT_PERM } from "../../lib/attendance/constants";
import { loadAttendanceSettings, loadDuplicateScanInterval } from "../../lib/attendance/common";
import { visibleStores } from "../../lib/attendance/queries";

/** Stores, statuses, settings and the caller's permissions for the attendance & security screens. */
export const GET = handler(async () => {
  const user = await requireApiUser();
  if (
    !can(user, ATT_PERM.view) &&
    !can(user, ATT_PERM.scan) &&
    !can(user, "security.view") &&
    !can(user, "security.scan")
  ) {
    throw new HttpError(403, "You do not have permission to perform this action");
  }
  const [stores, statuses, settings, duplicateScanIntervalSeconds] = await Promise.all([
    visibleStores(user),
    query<{ code: string; name: string }[]>("SELECT code, name FROM employee_statuses WHERE isActive = 1 ORDER BY sortOrder"),
    loadAttendanceSettings(),
    loadDuplicateScanInterval(),
  ]);
  return noStore({
    stores,
    statuses,
    settings,
    duplicateScanIntervalSeconds,
    defaultStoreId: user.scopeLocationIds.length === 1 ? user.scopeLocationIds[0] : null,
    allStores: user.scopeLocationIds.length === 0,
    permissions: {
      view: can(user, ATT_PERM.view) || can(user, "security.view"),
      scan: can(user, ATT_PERM.scan) || can(user, "security.scan"),
      status: can(user, ATT_PERM.status),
      export: can(user, ATT_PERM.export) || can(user, "security.export"),
      settings: can(user, ATT_PERM.settings) || can(user, "security.manage"),
      manualEntry: can(user, ATT_PERM.status),
      verifyLookup: can(user, ATT_PERM.status) || can(user, "security.scan") || can(user, "security.view"),
    },
  });
});
