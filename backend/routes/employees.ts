import { NextRequest } from "next/server";
import { allowedFilters, redactRows, sectionAccess } from "../lib/sections";
import { findExactEmployees } from "../lib/exact-search";
import type { DbTypes } from "../database/types";
import { db } from "../lib/db";
import { handler, json, requireApiUser } from "../lib/http";
import { employeeWhereFor, narrow } from "../lib/scope";
import { calculateWorkExperience } from "../lib/work-experience";
import { sortByNaturalAsc } from "../lib/sort";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("employees.view");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const sectionId = p.get("sectionId");
  const designationId = p.get("designationId");
  const locationId = p.get("locationId");
  const teamId = p.get("teamId");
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
  if (sectionId && filters.organisation) {
    where.sectionId = Number(sectionId);
  }
  if (designationId && filters.employment) {
    where.designationId = Number(designationId);
  }
  if (locationId && filters.organisation) {
    where.locationId = Number(locationId);
    narrow(where, employeeWhereFor(user));
  }
  if (teamId) where.user = { teamId: Number(teamId) };
  if (statusCode) where.statusCode = statusCode;
  if ((from || to) && filters.employment) {
    where.joiningDate = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
  }

  let searchMeta: { matchedBy: string; ambiguous: boolean; message: string | null } = {
    matchedBy: "NONE",
    ambiguous: false,
    message: null,
  };
  if (q) {
    const exact = await findExactEmployees(user, q, {
      departmentId: departmentId && departmentId !== "none" ? Number(departmentId) : null,
      sectionId: sectionId ? Number(sectionId) : null,
      designationId: designationId ? Number(designationId) : null,
      locationId: locationId ? Number(locationId) : null,
      teamId: teamId ? Number(teamId) : null,
      statusCode: statusCode || null,
      from: from || null,
      to: to || null,
    });
    searchMeta = { matchedBy: exact.matchedBy, ambiguous: exact.ambiguous, message: exact.message };
    const matchedIds = exact.employees.map((e) => e.id);
    if (matchedIds.length === 0) {
      return json({ rows: [], total: 0, page, pageSize, searchMeta });
    }
    where.id = { in: matchedIds };
  }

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

  const rowsWithExperience = redactRows(rows, access).map((employee) => ({
    ...employee,
    workExperience: calculateWorkExperience(employee.joiningDate),
  }));

  return json({ rows: rowsWithExperience, total, page, pageSize, searchMeta });
});
