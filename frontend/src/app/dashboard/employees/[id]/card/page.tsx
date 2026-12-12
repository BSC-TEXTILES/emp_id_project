import { employeeInScope } from "@bsc/backend/lib/data-scope";
import { sectionAccess } from "@bsc/backend/lib/sections";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { recordFromPage } from "@bsc/backend/lib/audit-trail/page";
import { IdCardStudio } from "@/components/id-card/id-card-studio";

export const dynamic = "force-dynamic";

export default async function EmployeeCardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser("qr.view");
  if (!sectionAccess(user).view.has("qr")) redirect("/dashboard?denied=1");
  const { id } = await params;
  const employeeId = Number(id);
  if (!Number.isInteger(employeeId) || employeeId <= 0) notFound();

  const employee = (await db.employee
    .findUnique({
      where: { id: employeeId },
      select: { id: true, employeeCode: true, fullName: true, locationId: true, departmentId: true, updatedAt: true, designation: { select: { name: true } }, location: { select: { name: true } } },
    })
    .catch(() => null)) as {
    id: number;
    employeeCode: string;
    fullName: string;
    locationId: number | null;
    departmentId: number | null;
    updatedAt: Date;
    designation: { name: string } | null;
    location: { name: string } | null;
  } | null;
  if (!employee) notFound();
  // Record-level access: other employees' records look like they do not exist.
  if (!employeeInScope(user, employee)) notFound();

  await recordFromPage(
    user,
    {
      eventType: "ID_CARD_PREVIEWED",
      description: `ID card preview opened for ${employee.employeeCode}`,
      permission: "qr.view",
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      employeeName: employee.fullName,
      locationId: employee.locationId,
      entity: "id_card",
      entityId: employee.id,
      idempotencyKey: `card-preview:${employee.id}:${user.id}:${Math.floor(Date.now() / 600_000)}`,
    },
    `/dashboard/employees/${employee.id}/card`,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={`/dashboard/employees/${employee.id}?tab=idCard`} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-brand-700">
            <ArrowLeft className="h-4 w-4" /> Back to employee record
          </Link>
          <h1 className="page-title mt-2">ID Card — {employee.fullName}</h1>
          <p className="page-subtitle">
            {employee.employeeCode} · {employee.designation?.name ?? "No designation"} · {employee.location?.name ?? "No location"}
          </p>
        </div>
        <Link href="/dashboard/qr-cards" className="text-sm font-medium text-brand-700 hover:underline">
          All ID cards →
        </Link>
      </div>
      <div className="card p-5">
        <IdCardStudio
          employeeId={employee.id}
          employeeCode={employee.employeeCode}
          fullName={employee.fullName}
          canPrint={can(user, "qr.print")}
          canManageQr={can(user, "qr.manage")}
          initialVersion={new Date(employee.updatedAt).getTime().toString()}
        />
      </div>
    </div>
  );
}
