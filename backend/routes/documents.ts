import { NextRequest } from "next/server";
import { requireSection } from "../lib/section-guard";
import type { DbTypes as Prisma } from "../database/types";
import { prisma } from "../lib/db";
import { handler, json, requireApiUser } from "../lib/http";
import { employeeWhereFor } from "../lib/scope";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("documents.view");
  requireSection(user, "documents");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const status = p.get("status");
  const categoryId = p.get("categoryId");
  const employeeId = p.get("employeeId");
  const page = Math.max(1, Number(p.get("page") ?? 1));
  const pageSize = Math.min(100, Math.max(10, Number(p.get("pageSize") ?? 25)));

  const employeeScope = employeeWhereFor(user);
  const where: Prisma.EmployeeDocumentWhereInput = {
    isCurrent: true,
    employee: { is: employeeScope },
  };
  if (status) where.verificationStatus = status as "PENDING" | "VERIFIED" | "REJECTED";
  if (categoryId) where.categoryId = Number(categoryId);
  if (employeeId) where.employeeId = Number(employeeId);
  if (q) {
    where.OR = [
      { title: { contains: q } },
      { employee: { is: { OR: [{ fullName: { contains: q } }, { employeeCode: { contains: q } }] } } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.employeeDocument.findMany({
      where,
      orderBy: { uploadedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true } },
        category: { select: { name: true } },
        uploadedBy: { select: { name: true } },
      },
    }),
    prisma.employeeDocument.count({ where }),
  ]);

  return json({ rows, total, page, pageSize });
});
