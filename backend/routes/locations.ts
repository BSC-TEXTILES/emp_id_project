import { NextRequest } from "next/server";
import { db } from "../lib/db";
import { handler, json, requireApiUser } from "../lib/http";
import { locationWhereFor } from "../lib/scope";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const activeOnly = req.nextUrl.searchParams.get("active") === "true";

  const locations = await db.location.findMany({
    where: {
      ...locationWhereFor(user),
      ...(activeOnly ? { isActive: true } : {}),
    },
    orderBy: { name: "asc" },
    select: { id: true, code: true, name: true, nameKn: true, isActive: true },
  });

  return json({ locations });
});
