import { handler, json, requireApiUser } from "../../lib/http";
import { can } from "../../lib/auth";
import { query } from "../../database/connection";
import { loadLunchSettings } from "../../lib/lunch/common";
import { LUNCH_PERM } from "../../lib/lunch/constants";

/** Filter options, the caller's lunch permissions and the module settings the forms need. */
export const GET = handler(async () => {
  const user = await requireApiUser(LUNCH_PERM.view);
  const [locations, departments, years, settings] = await Promise.all([
    query<{ id: number; code: string; name: string }[]>(
      user.scopeLocationIds.length ? "SELECT id, code, name FROM locations WHERE id IN (?) ORDER BY name" : "SELECT id, code, name FROM locations WHERE isActive = 1 ORDER BY name",
      user.scopeLocationIds.length ? [user.scopeLocationIds] : [],
    ),
    query<{ id: number; name: string }[]>("SELECT id, name FROM departments WHERE isActive = 1 ORDER BY name").catch(() =>
      query<{ id: number; name: string }[]>("SELECT id, name FROM departments ORDER BY name"),
    ),
    query<{ y: number }[]>("SELECT DISTINCT periodYear AS y FROM lunch_records WHERE deletedAt IS NULL ORDER BY y DESC"),
    loadLunchSettings(),
  ]);
  return json({
    locations,
    departments,
    years: years.map((r) => Number(r.y)),
    settings,
    permissions: Object.fromEntries(Object.entries(LUNCH_PERM).map(([k, v]) => [k, can(user, v)])),
  });
});
