import { NextRequest } from "next/server";
import { prisma } from "../lib/db";
import { handler, json, requireApiUser } from "../lib/http";
import { employeeWhereFor } from "../lib/scope";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("pf_esi.view");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const locationId = p.get("locationId");
  const status = p.get("status");
  const page = Math.max(1, Number(p.get("page") ?? 1));
  const pageSize = Math.min(100, Math.max(10, Number(p.get("pageSize") ?? 25)));

  const employeeScope = employeeWhereFor(user);
  const where: any = { ...employeeScope };

  if (departmentId) where.departmentId = Number(departmentId);
  if (locationId) where.locationId = Number(locationId);
  if (q) {
    where.OR = [
      { employeeCode: { contains: q } },
      { fullName: { contains: q } },
      { pfDetail: { uanNumber: { contains: q } } },
      { esiDetail: { esicNumber: { contains: q } } },
    ];
  }
  if (status) {
    where.OR = [
      { pfDetail: { verificationStatus: status } },
      { esiDetail: { verificationStatus: status } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.employee.findMany({
      where,
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        mobile: true,
        joiningDate: true,
        statusCode: true,
        department: { select: { id: true, name: true } },
        location: { select: { id: true, name: true } },
        pfDetail: true,
        esiDetail: true,
      },
      orderBy: { employeeCode: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.employee.count({ where }),
  ]);

  return json({ rows, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
});
