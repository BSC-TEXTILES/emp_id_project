import { redirect } from "next/navigation";
import { sectionAccess } from "@bsc/backend/lib/sections";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { employeeWhereFor, locationWhereFor } from "@bsc/backend/lib/scope";
import { idCardFilterWhere } from "@bsc/backend/lib/id-card/filters";
import { findExactEmployees } from "@bsc/backend/lib/exact-search";
import { getIdCardMigrationStatus } from "@bsc/backend/lib/id-card/migration";
import { sortByNaturalAsc } from "@bsc/backend/lib/sort";
import { IdCardManager, type IdCardRow } from "@/components/id-card/id-card-manager";
import { IdCardMigrationPanel } from "@/components/id-card/id-card-migration-panel";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 24;

type DbRow = {
  id: number;
  employeeCode: string;
  fullName: string;
  photoPath: string | null;
  statusCode: string;
  updatedAt: Date;
  designation: { name: string } | null;
  department: { name: string } | null;
  location: { name: string; code: string } | null;
  qrTokens: Array<{ id: number; isActive: boolean; lastScannedAt: Date | null; scanCount: number }>;
};

export default async function IdCardManagementPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePageUser("qr.view");
  if (!sectionAccess(user).view.has("qr")) redirect("/dashboard?denied=1");
  const raw = await searchParams;
  const params: Record<string, string> = {};
  for (const key of ["q", "locationId", "sectionId", "statusCode", "qr", "page"]) {
    const v = raw[key];
    if (typeof v === "string" && v) params[key] = v.slice(0, 80);
  }
  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  // Scope first, filters second: a filter can never widen what the user may see.
  const paramsWithoutQ = { ...params, q: undefined };
  const baseWhere = { AND: [employeeWhereFor(user), idCardFilterWhere(paramsWithoutQ)] };
  let where: Record<string, unknown> = baseWhere;
  let emptyExact = false;
  if (params.q) {
    const exact = await findExactEmployees(user, params.q, {
      locationId: params.locationId ? Number(params.locationId) : null,
      statusCode: params.statusCode || null,
    });
    const ids = exact.employees.map((e) => e.id);
    if (ids.length === 0) emptyExact = true;
    else where = { AND: [baseWhere, { id: { in: ids } }] };
  }

  const [allMatching, total, locationsRaw, sectionsRaw, statuses, migrationStatus] = await Promise.all([
    emptyExact
      ? Promise.resolve([])
      : (db.employee.findMany({
          where,
          orderBy: { employeeCode: "asc" },
          select: { id: true, employeeCode: true },
        }) as Promise<Array<{ id: number; employeeCode: string }>>),
    emptyExact ? Promise.resolve(0) : db.employee.count({ where }),
    db.location.findMany({ where: locationWhereFor(user), orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }) as Promise<Array<{ id: number; name: string; code: string }>>,
    db.employeeSection.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }).catch(() => []) as Promise<Array<{ id: number; name: string }>>,
    db.employeeStatus.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { code: true, name: true } }).catch(() => []) as Promise<Array<{ code: string; name: string }>>,
    getIdCardMigrationStatus(user),
  ]);

  const pageIds = sortByNaturalAsc(allMatching, (r) => r.employeeCode)
    .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    .map((r) => r.id);

  const pageRows = pageIds.length
    ? ((await db.employee.findMany({
        where: { AND: [where, { id: { in: pageIds } }] },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          photoPath: true,
          statusCode: true,
          updatedAt: true,
          designation: { select: { name: true } },
          department: { select: { name: true } },
          location: { select: { name: true, code: true } },
          qrTokens: { orderBy: [{ isActive: "desc" }, { createdAt: "desc" }], take: 1, select: { id: true, isActive: true, lastScannedAt: true, scanCount: true } },
        },
      })) as DbRow[])
    : [];
  const rows = sortByNaturalAsc(pageRows, (r) => r.employeeCode);
  const locations = sortByNaturalAsc(locationsRaw, (l) => l.name);
  const sections = sortByNaturalAsc(sectionsRaw, (s) => s.name);

  const items: IdCardRow[] = rows.map((r) => {
    const t = r.qrTokens[0];
    return {
      id: r.id,
      employeeCode: r.employeeCode,
      fullName: r.fullName,
      hasPhoto: Boolean(r.photoPath),
      statusCode: r.statusCode,
      designation: r.designation?.name ?? null,
      department: r.department?.name ?? null,
      location: r.location ? `${r.location.name}` : null,
      locationCode: r.location?.code ?? null,
      qrStatus: !t ? "NONE" : t.isActive ? "ACTIVE" : "REVOKED",
      lastScannedAt: t?.lastScannedAt ? new Date(t.lastScannedAt).toISOString() : null,
      scanCount: t?.scanCount ?? 0,
      version: `${new Date(r.updatedAt).getTime()}-${t?.id ?? 0}-${t?.isActive ? 1 : 0}`,
    };
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">ID Card Management</h1>
        <p className="page-subtitle">
          Preview, generate and print the official BSC ID card for every employee, and manage the QR code that opens each employee&apos;s digital profile.
        </p>
      </div>
      <IdCardMigrationPanel initialStatus={migrationStatus} canManageQr={can(user, "qr.manage")} />
      <IdCardManager
        rows={items}
        total={total}
        page={page}
        pageSize={PAGE_SIZE}
        filters={params}
        locations={locations}
        sections={sections}
        statuses={statuses}
        canPrint={can(user, "qr.print")}
        canManageQr={can(user, "qr.manage")}
        canExport={can(user, "exports.view") || can(user, "qr.print")}
      />
    </div>
  );
}
