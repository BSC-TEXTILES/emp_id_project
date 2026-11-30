import { NextRequest } from "next/server";
import { handler, json, requireApiUser } from "../../lib/http";
import { getOrgHierarchy } from "../../lib/org";

export const GET = handler(async (req: NextRequest) => {
  await requireApiUser("masters.manage");
  const includeInactive = req.nextUrl.searchParams.get("includeInactive") === "1";
  const hierarchy = await getOrgHierarchy({ includeInactive });
  return json(hierarchy);
});
