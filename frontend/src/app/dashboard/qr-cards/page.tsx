import type { DbTypes as Prisma } from "@bsc/backend/database/types";
import { redactRows, sectionAccess } from "@bsc/backend/lib/sections";
import { redirect } from "next/navigation";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { prisma } from "@bsc/backend/lib/db";
import { employeeWhereFor, locationWhereFor, narrow } from "@bsc/backend/lib/scope";
import { QrCardsGrid } from "@/components/employees/qr-cards-grid";

export const dynamic = "force-dynamic";

export default async function QrCardsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("qr.view");
  const access = sectionAccess(user);
  if (!access.view.has("qr")) redirect("/dashboard?denied=1");
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const q = get("q");
  const locationId = get("locationId");
  const page = Math.max(1, Number(get("page") || 1));
  const pageSize = 12;

  const where: Prisma.EmployeeWhereInput = { ...employeeWhereFor(user) };
  if (locationId) where.locationId = Number(locationId);
  narrow(where, employeeWhereFor(user));
  if (q) {
    where.OR = [{ employeeCode: { contains: q } }, { fullName: { contains: q } }];
  }

  const [rows, total, locations] = await Promise.all([
    prisma.employee.findMany({
      where,
      orderBy: { employeeCode: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        photoPath: true,
        statusCode: true,
        department: { select: { name: true } },
        designation: { select: { name: true } },
        location: { select: { name: true } },
        qrTokens: { where: { isActive: true }, select: { id: true } },
      },
    }),
    prisma.employee.count({ where }),
    prisma.location.findMany({
      where: locationWhereFor(user),
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  return (
    <div>
      <div className="mb-5">
        <h1 className="page-title">Employee QR Cards</h1>
        <p className="page-subtitle">
          Every approved employee has a unique, revocable QR identity card. Download, print or regenerate cards here.
        </p>
      </div>
      <QrCardsGrid
        rows={redactRows(rows, access).map((r) => ({ ...r, hasQr: r.qrTokens.length > 0 }))}
        canManage={can(user, "qr.manage")}
        canExport={can(user, "exports.view")}
        filters={{ q, locationId }}
        total={total}
        page={page}
        pageSize={pageSize}
        locations={locations}
      />
    </div>
  );
}
