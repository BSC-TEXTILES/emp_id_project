import { employeeWhereFor } from "../../lib/scope";
import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { handler, json, requireApiUser } from "../../lib/http";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("documents.view");
  const days = Number(req.nextUrl.searchParams.get("days") ?? 30);
  const now = new Date();
  const threshold = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

  const docs = await prisma.employeeDocument.findMany({
    where: {
      isCurrent: true,
      employee: employeeWhereFor(user),
      expiresAt: { lte: threshold },
    },
    include: {
      employee: { select: { id: true, employeeCode: true, fullName: true } },
      category: true,
    },
    orderBy: { expiresAt: "asc" },
  });

  return json(docs);
});
