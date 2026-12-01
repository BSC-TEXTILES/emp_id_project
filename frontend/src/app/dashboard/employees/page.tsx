import type { DbTypes as Prisma } from "@bsc/backend/database/types";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { prisma } from "@bsc/backend/lib/db";
import { redactRows, sectionAccess, allowedFilters, employeeSearchOr } from "@bsc/backend/lib/sections";
import { employeeWhereFor, locationWhereFor, narrow } from "@bsc/backend/lib/scope";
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
  const statusCode = get("statusCode");
  const from = get("from");
  const to = get("to");
  const page = Math.max(1, Number(get("page") || 1));
  const pageSize = 25;

  const access = sectionAccess(user);
  const filters = allowedFilters(access);
  const where: Prisma.EmployeeWhereInput = { ...employeeWhereFor(user) };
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
  if (statusCode) where.statusCode = statusCode;
  if ((from || to) && filters.employment) {
    where.joiningDate = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
  }
  if (q) where.OR = employeeSearchOr(q, access);

  const [rows, total, departments, sections, designations, locations, statuses] = await Promise.all([
    prisma.employee.findMany({
      where,
      orderBy: { employeeCode: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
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
    }),
    prisma.employee.count({ where }),
    prisma.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.employeeSection.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, departmentId: true } }),
    prisma.designation.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.location.findMany({
      where: locationWhereFor(user),
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.employeeStatus.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);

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
        statuses={statuses}
        filters={{ q, departmentId, sectionId, designationId, employmentTypeId, locationId, statusCode, from, to }}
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
