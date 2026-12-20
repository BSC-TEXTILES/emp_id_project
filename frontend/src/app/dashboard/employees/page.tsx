import type { DbTypes } from "@bsc/backend/database/types";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { redactRows, sectionAccess, allowedFilters } from "@bsc/backend/lib/sections";
import { findExactEmployees } from "@bsc/backend/lib/exact-search";
import { employeeWhereFor, locationWhereFor, narrow } from "@bsc/backend/lib/scope";
import { sortByNaturalAsc } from "@bsc/backend/lib/sort";
import { EmployeeDirectory } from "@/components/employees/employee-directory";

export const dynamic = "force-dynamic";

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("employees.view");
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const q = get("q");
  const departmentId = get("departmentId");
  const sectionId = get("sectionId");
  const designationId = get("designationId");
  const employmentTypeId = get("employmentTypeId");
  const locationId = get("locationId");
  const teamId = get("teamId");
  const statusCode = get("statusCode");
  const from = get("from");
  const to = get("to");
  const page = Math.max(1, Number(get("page") || 1));
  const rawPageSize = Number(get("pageSize") || 25);
  const pageSize = Math.min(1000, Math.max(10, Math.floor(Number.isFinite(rawPageSize) ? rawPageSize : 25)));

  const access = sectionAccess(user);
  const filters = allowedFilters(access);
  const where: DbTypes.EmployeeWhereInput = { ...employeeWhereFor(user) };
  if (filters.organisation) {
    if (departmentId) where.departmentId = Number(departmentId);
    if (sectionId) where.sectionId = Number(sectionId);
    if (locationId) where.locationId = Number(locationId);
  }
  if (filters.employment) {
    if (designationId) where.designationId = Number(designationId);
    if (employmentTypeId) where.employmentTypeId = Number(employmentTypeId);
  }
  narrow(where, employeeWhereFor(user));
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
  let emptyExactSearch = false;
  if (q) {
    const exact = await findExactEmployees(user, q, {
      departmentId: departmentId ? Number(departmentId) : null,
      sectionId: sectionId ? Number(sectionId) : null,
      locationId: locationId ? Number(locationId) : null,
      designationId: designationId ? Number(designationId) : null,
      employmentTypeId: employmentTypeId ? Number(employmentTypeId) : null,
      teamId: teamId ? Number(teamId) : null,
      statusCode: statusCode || null,
      from: from || null,
      to: to || null,
    });
    searchMeta = { matchedBy: exact.matchedBy, ambiguous: exact.ambiguous, message: exact.message };
    const matchedIds = exact.employees.map((e) => e.id);
    if (matchedIds.length === 0) emptyExactSearch = true;
    where.id = { in: matchedIds };
  }

  const [allMatching, total, departmentsRaw, sectionsRaw, designationsRaw, locationsRaw, teamsRaw, statuses] = await Promise.all([
    emptyExactSearch
      ? Promise.resolve([])
      : db.employee.findMany({
          where,
          orderBy: { employeeCode: "asc" },
          select: { id: true, employeeCode: true },
        }),
    emptyExactSearch ? Promise.resolve(0) : db.employee.count({ where }),
    db.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.employeeSection.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, departmentId: true } }),
    db.designation.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.location.findMany({
      where: locationWhereFor(user),
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.team.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.employeeStatus.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);

  const pageIds = sortByNaturalAsc(allMatching, (r) => r.employeeCode)
    .slice((page - 1) * pageSize, page * pageSize)
    .map((r) => r.id);

  const pageRows = pageIds.length
    ? await db.employee.findMany({
        where: { ...where, id: { in: pageIds } },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          guardianRelation: true,
          fatherName: true,
          mobile: true,
          photoPath: true,
          joiningDate: true,
          statusCode: true,
          department: { select: { name: true } },
          section: { select: { name: true } },
          designation: { select: { name: true } },
          location: { select: { name: true } },
        },
      })
    : [];
  const rows = sortByNaturalAsc(pageRows, (r) => r.employeeCode);
  const departments = sortByNaturalAsc(departmentsRaw, (d) => d.name);
  const sections = sortByNaturalAsc(sectionsRaw, (s) => s.name);
  const designations = sortByNaturalAsc(designationsRaw, (d) => d.name);
  const locations = sortByNaturalAsc(locationsRaw, (l) => l.name);
  const teams = sortByNaturalAsc(teamsRaw, (t) => t.name);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Employee Directory</h1>
          <p className="page-subtitle">Search, filter and open every employee record and document repository.</p>
        </div>
      </div>

      <EmployeeDirectory
        rows={redactRows(rows, access).map((r) => ({ ...r, joiningDate: r.joiningDate ? r.joiningDate.toISOString() : null }))}
        departments={departments}
        sections={sections}
        designations={designations}
        locations={locations}
        teams={teams}
        statuses={statuses}
        filters={{ q, departmentId, sectionId, designationId, employmentTypeId, locationId, teamId, statusCode, from, to, pageSize: get("pageSize") }}
        searchMeta={searchMeta}
        total={total}
        page={page}
        pageSize={pageSize}
        permissions={{
          edit: can(user, "employees.edit"),
          status: can(user, "employees.status"),
          qr: can(user, "qr.view"),
          export: can(user, "exports.view"),
          delete: can(user, "employees.delete"),
        }}
      />
    </div>
  );
}
