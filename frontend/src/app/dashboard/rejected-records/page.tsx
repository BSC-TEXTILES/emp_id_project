import type { DbTypes } from "@bsc/backend/database/types";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { narrow, registrationWhereFor } from "@bsc/backend/lib/scope";
import { RejectedRecordsView } from "@/components/rejected-records/rejected-records-view";

export const dynamic = "force-dynamic";

export default async function RejectedRecordsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("registrations.view");
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const q = get("q");
  const locationId = get("locationId");
  const departmentId = get("departmentId");
  const from = get("from");
  const to = get("to");
  const reason = get("reason");
  const page = Math.max(1, Number(get("page") || 1));
  const pageSize = 20;

  const where: DbTypes.EmployeeRegistrationWhereInput = {
    statusCode: "REJECTED",
  };

  if (locationId) where.locationId = Number(locationId);
  if (departmentId) where.departmentId = Number(departmentId);
  narrow(where, registrationWhereFor(user));

  if (from || to) {
    where.reviewedAt = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
  }

  if (reason) {
    where.hrRemarks = { contains: reason };
  }

  if (q) {
    where.OR = [
      { fullName: { contains: q } },
      { fatherName: { contains: q } },
      { mobile: { contains: q } },
      { referenceNo: { contains: q } },
      { hrRemarks: { contains: q } },
    ];
  }

  const [rows, total, locations, departments] = await Promise.all([
    db.employeeRegistration.findMany({
      where,
      orderBy: { reviewedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        department: { select: { id: true, name: true } },
        section: { select: { id: true, name: true } },
        location: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, name: true } },
        reviewedBy: { select: { id: true, name: true, email: true } },
        documents: { select: { id: true, title: true, fileName: true, mimeType: true, size: true } },
      },
    }),
    db.employeeRegistration.count({ where }),
    db.location.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    db.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div>
      <div className="mb-5">
        <h1 className="page-title">Rejected Records & Applications</h1>
        <p className="page-subtitle">
          Comprehensive repository of rejected employee registrations and applications. View detailed dossier, download
          official rejection records, export reports, and restore records for reconsideration when authorized.
        </p>
      </div>

      <RejectedRecordsView
        rows={rows.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
          reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
          dateOfBirth: r.dateOfBirth ? r.dateOfBirth.toISOString() : null,
          joiningDate: r.joiningDate ? r.joiningDate.toISOString() : null,
        }))}
        canReview={can(user, "registrations.review")}
        locations={locations}
        departments={departments}
        filters={{ q, locationId, departmentId, from, to, reason }}
        total={total}
        page={page}
        pageSize={pageSize}
      />
    </div>
  );
}
