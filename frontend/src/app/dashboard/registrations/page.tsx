import type { DbTypes } from "@bsc/backend/database/types";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { narrow, registrationWhereFor } from "@bsc/backend/lib/scope";
import { RegistrationTable } from "@/components/registrations/registration-table";

export const dynamic = "force-dynamic";

export default async function RegistrationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("registrations.view");
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const q = get("q");
  const status = get("status");
  const locationId = get("locationId");
  const departmentId = get("departmentId");
  const from = get("from");
  const to = get("to");
  const page = Math.max(1, Number(get("page") || 1));
  const pageSize = 20;

  const where: DbTypes.EmployeeRegistrationWhereInput = {};
  if (status) where.statusCode = status;
  if (locationId) where.locationId = Number(locationId);
  narrow(where, registrationWhereFor(user));
  if (departmentId) where.departmentId = Number(departmentId);
  if (from || to) {
    where.createdAt = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
  }
  if (q) {
    where.OR = [
      { fullName: { contains: q } },
      { fatherName: { contains: q } },
      { mobile: { contains: q } },
      { referenceNo: { contains: q } },
    ];
  }

  const [rows, total, locations, departments] = await Promise.all([
    db.employeeRegistration.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        referenceNo: true,
        fullName: true,
        guardianRelation: true,
        fatherName: true,
        mobile: true,
        createdAt: true,
        statusCode: true,
        department: { select: { name: true } },
        location: { select: { name: true } },
        designation: { select: { name: true } },
      },
    }),
    db.employeeRegistration.count({ where }),
    db.location.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div>
      <div className="mb-5">
        <h1 className="page-title">Pending Registrations</h1>
        <p className="page-subtitle">
          Review employee self-registrations. Approval generates the employee ID and QR identity code; correction
          requests keep the registration open.
        </p>
      </div>

      <RegistrationTable
        rows={rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))}
        canReview={can(user, "registrations.review")}
        canDelete={can(user, "registrations.delete")}
        locations={locations}
        departments={departments}
        filters={{ q, status, locationId, departmentId, from, to }}
        total={total}
        page={page}
        pageSize={pageSize}
      />
    </div>
  );
}
