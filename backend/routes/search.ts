import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { recordAuditEvent } from "../lib/audit-trail/ledger";
import type { DbTypes } from "../database/types";
import { db } from "../lib/db";
import { can } from "../lib/auth";
import { findExactEmployees } from "../lib/exact-search";
import { handler, json, requireApiUser } from "../lib/http";
import { employeeWhereFor, narrow } from "../lib/scope";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const p = req.nextUrl.searchParams;
  const q = (p.get("q") ?? "").trim();

  if (!can(user, "employees.view")) {
    return json({ employees: [], matchedBy: "NONE", ambiguous: false, message: null });
  }

  const locationId = p.get("locationId");
  const departmentId = p.get("departmentId");
  const sectionId = p.get("sectionId");
  const teamId = p.get("teamId");
  const statusCode = p.get("statusCode");

  const filterValues = Object.fromEntries(
    ["locationId", "departmentId", "sectionId", "teamId", "statusCode"].flatMap((k) => (p.get(k) ? [[k, p.get(k)]] : [])),
  );
  if (q.length >= 2 || Object.keys(filterValues).length) {
    const key = `${q.toLowerCase()}|${JSON.stringify(filterValues)}`;
    void recordAuditEvent({
      eventType: q ? "SEARCH_PERFORMED" : "FILTER_APPLIED",
      description: q ? `Exact employee search: "${q.slice(0, 80)}"` : "Employee filter applied",
      permission: "employees.view",
      entity: "search",
      metadata: { query: q.slice(0, 120), filters: filterValues },
      idempotencyKey: `search:${user.id}:${Math.floor(Date.now() / 60_000)}:${createHash("sha1").update(key).digest("hex")}`,
    }).catch(() => undefined);
  }

  // Exact backend search: never suggest partial/similar matches or mix records.
  if (q) {
    const exact = await findExactEmployees(user, q, {
      locationId: locationId && Number.isInteger(Number(locationId)) ? Number(locationId) : null,
      departmentId: departmentId && Number.isInteger(Number(departmentId)) ? Number(departmentId) : null,
      sectionId: sectionId && Number.isInteger(Number(sectionId)) ? Number(sectionId) : null,
      teamId: teamId && Number.isInteger(Number(teamId)) ? Number(teamId) : null,
      statusCode: statusCode || null,
    });
    return json({
      employees: exact.employees.map((e) => ({
        id: e.id,
        employeeCode: e.employeeCode,
        fullName: e.fullName,
        statusCode: e.statusCode,
        designation: e.designation,
        department: e.department,
        team: e.team,
        section: e.section,
        location: e.locationName,
        locationCode: e.locationCode,
        photoUrl: e.photoUrl,
      })),
      matchedBy: exact.matchedBy,
      ambiguous: exact.ambiguous,
      message: exact.message,
    });
  }

  if (!locationId && !departmentId && !sectionId && !teamId && !statusCode) {
    return json({ employees: [], matchedBy: "NONE", ambiguous: false, message: null });
  }

  const where: DbTypes.EmployeeWhereInput = { ...employeeWhereFor(user) };
  if (locationId && Number.isInteger(Number(locationId))) where.locationId = Number(locationId);
  if (departmentId && Number.isInteger(Number(departmentId))) where.departmentId = Number(departmentId);
  if (sectionId && Number.isInteger(Number(sectionId))) where.sectionId = Number(sectionId);
  if (teamId && Number.isInteger(Number(teamId))) where.user = { teamId: Number(teamId) };
  if (statusCode) where.statusCode = statusCode;
  narrow(where, employeeWhereFor(user));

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
    matchedBy: "FILTER",
    ambiguous: false,
    message: null,
  });
});
