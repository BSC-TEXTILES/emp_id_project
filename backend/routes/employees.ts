import { NextRequest } from "next/server";
import { allowedFilters, employeeSearchOr, redactRows, sectionAccess } from "../lib/sections";
import type { DbTypes } from "../database/types";
import { db } from "../lib/db";
import { handler, json, requireApiUser } from "../lib/http";
import { employeeWhereFor, locationWhereFor, narrow } from "../lib/scope";
import { calculateWorkExperience } from "../lib/work-experience";
import { sortByNaturalAsc } from "../lib/sort";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("employees.view");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const locationId = p.get("locationId");
  const statusCode = p.get("statusCode");
  const from = p.get("from");
  const to = p.get("to");
  const page = Math.max(1, Number(p.get("page") ?? 1));
  const pageSize = Math.min(1000, Math.max(10, Number(p.get("pageSize") ?? 25)));

  const access = sectionAccess(user);
  const filters = allowedFilters(access);
  const where: DbTypes.EmployeeWhereInput = { ...employeeWhereFor(user) };
  if (departmentId && filters.organisation) {
    where.departmentId = departmentId === "none" ? null : Number(departmentId);
  }
  if (locationId && filters.organisation) {
    where.locationId = Number(locationId);
    narrow(where, employeeWhereFor(user));
  }
  if (statusCode) where.statusCode = statusCode;
  if ((from || to) && filters.employment) {
    where.joiningDate = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
  }
  if (q) where.OR = employeeSearchOr(q, access);

  const [allMatching, total] = await Promise.all([
    db.employee.findMany({
      where,
      orderBy: { employeeCode: "asc" },
      select: { id: true, employeeCode: true },
    }),
    db.employee.count({ where }),
  ]);

  const sortedIds = sortByNaturalAsc(allMatching, (r) => r.employeeCode)
    .slice((page - 1) * pageSize, page * pageSize)
    .map((r) => r.id);

  const pageRows = sortedIds.length
    ? await db.employee.findMany({
        where: { ...where, id: { in: sortedIds } },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          guardianRelation: true,
          fatherName: true,
          mobile: true,
          photoPath: true,
          joiningDate: true,
          dateOfBirth: true,
          statusCode: true,
          department: { select: { name: true } },
          section: { select: { name: true } },
          designation: { select: { name: true } },
          location: { select: { name: true } },
        },
      })
    : [];
  const rows = sortByNaturalAsc(pageRows, (r) => r.employeeCode);

  // Add work experience to each employee
  const rowsWithExperience = redactRows(rows, access).map((employee) => ({
    ...employee,
    workExperience: calculateWorkExperience(employee.joiningDate),
  }));

  return json({ rows: rowsWithExperience, total, page, pageSize });
});
