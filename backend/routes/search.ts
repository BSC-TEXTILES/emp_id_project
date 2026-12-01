import { NextRequest } from "next/server";
import type { DbTypes } from "../database/types";
import { db } from "../lib/db";
import { can } from "../lib/auth";
import { handler, json, requireApiUser } from "../lib/http";
import { employeeWhereFor, narrow } from "../lib/scope";
import { sectionAccess, employeeSearchOr } from "../lib/sections";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const p = req.nextUrl.searchParams;
  const q = (p.get("q") ?? "").trim();

  if (!can(user, "employees.view")) {
    return json({ employees: [] });
  }

  const access = sectionAccess(user);
  const where: DbTypes.EmployeeWhereInput = { ...employeeWhereFor(user) };

  const locationId = p.get("locationId");
  const departmentId = p.get("departmentId");
  const sectionId = p.get("sectionId");
  const teamId = p.get("teamId");
  const statusCode = p.get("statusCode");

  if (locationId && Number.isInteger(Number(locationId))) where.locationId = Number(locationId);
  if (departmentId && Number.isInteger(Number(departmentId))) where.departmentId = Number(departmentId);
  if (sectionId && Number.isInteger(Number(sectionId))) where.sectionId = Number(sectionId);
  if (teamId && Number.isInteger(Number(teamId))) where.user = { teamId: Number(teamId) };
  if (statusCode) where.statusCode = statusCode;
  narrow(where, employeeWhereFor(user));

  if (q) {
    where.OR = [
      ...employeeSearchOr(q, access),
      { department: { name: { contains: q } } },
      { section: { name: { contains: q } } },
      { designation: { name: { contains: q } } },
      { location: { name: { contains: q } } },
      { user: { team: { name: { contains: q } } } },
    ];
  } else if (!locationId && !departmentId && !sectionId && !teamId && !statusCode) {
    return json({ employees: [] });
  }

  const rows = await db.employee.findMany({
    where,
    orderBy: { fullName: "asc" },
    take: 8,
    select: {
      id: true,
      employeeCode: true,
      fullName: true,
      statusCode: true,
      department: { select: { name: true } },
      section: { select: { name: true } },
      designation: { select: { name: true } },
      location: { select: { name: true, code: true } },
      user: { select: { team: { select: { name: true } } } },
    },
  });

  return json({
    employees: rows.map((r) => ({
      id: r.id,
      employeeCode: r.employeeCode,
      fullName: r.fullName,
      statusCode: r.statusCode,
      designation: r.designation?.name ?? null,
      department: r.department?.name ?? null,
      team: r.user?.team?.name ?? null,
      section: r.section?.name ?? null,
      location: r.location?.name ?? null,
      locationCode: r.location?.code ?? null,
      photoUrl: `/api/employees/${r.id}/photo`,
    })),
  });
});
