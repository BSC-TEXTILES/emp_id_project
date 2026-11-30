import { NextRequest } from "next/server";
import { sectionAccess } from "../../lib/sections";
import { employeeWhereFor } from "../../lib/scope";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json } from "../../lib/http";
import { getBirthdayStats, getTodaysBirthdays, getUpcomingBirthdays } from "../../lib/birthday";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("dashboard.view");
  const url = req.nextUrl;
  const type = url.searchParams.get("type") ?? "stats";

  if (type === "stats") {
    const stats = await getBirthdayStats({
      id: user.id,
      locationScoped: user.locationScoped,
      locationId: user.locationId,
      roleCode: user.roleCode,
      scopeWhere: birthdayScope(user),
    });
    return json(stats);
  }

  if (type === "today") {
    const birthdays = await getTodaysBirthdays({
      id: user.id,
      locationScoped: user.locationScoped,
      locationId: user.locationId,
      roleCode: user.roleCode,
      scopeWhere: birthdayScope(user),
    });
    return json({ birthdays });
  }

  if (type === "upcoming") {
    const days = parseInt(url.searchParams.get("days") ?? "7", 10);
    const birthdays = await getUpcomingBirthdays(
      {
        id: user.id,
        locationScoped: user.locationScoped,
        locationId: user.locationId,
        roleCode: user.roleCode,
        scopeWhere: birthdayScope(user),
      },
      days
    );
    return json({ birthdays });
  }

  return json({ error: "Invalid type parameter" }, { status: 400 });
});
/** Record scope for birthday lists; nothing when the Personal Information section (date of birth) is hidden. */
function birthdayScope(user: Parameters<typeof employeeWhereFor>[0]) {
  return sectionAccess(user).view.has("personal") ? employeeWhereFor(user) : { id: -1 };
}
