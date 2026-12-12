import { employeeInScope } from "@bsc/backend/lib/data-scope";
import { IdentityCardPreview } from "@/components/employees/identity-card-preview";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { generateQrDataUrl, qrVerifyUrl } from "@bsc/backend/lib/qr";
import { getSettings } from "@bsc/backend/lib/settings";
import { PrintButton } from "@/components/employees/print-button";
import { recordFromPage } from "@bsc/backend/lib/audit-trail/page";

export const dynamic = "force-dynamic";

export default async function EmployeeCardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser("qr.print");
  const { id } = await params;
  const employeeId = Number(id);
  if (!Number.isFinite(employeeId)) notFound();

  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    include: { department: true, section: true, designation: true, location: true, user: { include: { team: true } } },
  }).catch(() => null);

  if (!employee) notFound();
  // Record-level access: other employees' records look like they do not exist.
  if (!employeeInScope(user, employee)) notFound();

  const token = await db.employeeQrToken.findFirst({ where: { employeeId: employee.id, isActive: true } }).catch(() => null);
  const settings = await getSettings();
  const qrDataUrl = token ? await generateQrDataUrl(qrVerifyUrl(token.token), 320) : null;
  if (qrDataUrl) {
    await recordFromPage(
      user,
      {
        eventType: "ID_CARD_PREVIEWED",
        description: `ID card preview opened for ${employee.employeeCode}`,
        permission: "qr.print",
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
  }

  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link href={`/dashboard/employees/${employee.id}?tab=idCard`} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-brand-700">
          <ArrowLeft className="h-4 w-4" /> Back to employee
        </Link>
        {qrDataUrl ? <PrintButton employeeId={employee.id} /> : null}
      </div>

      {!qrDataUrl ? (
        <div className="card p-8 text-center">
          <p className="text-sm font-medium text-slate-800">This employee has no active QR code.</p>
          <p className="mt-1 text-sm text-slate-500">Generate a QR code from the employee&apos;s QR Identity Card tab first.</p>
          <Link href={`/dashboard/employees/${employee.id}?tab=idCard`} className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline">
            Open QR tab
          </Link>
        </div>
      ) : (
        <div className="mx-auto max-w-[900px]">
          <IdentityCardPreview
            company={settings.companyName}
            qr={qrDataUrl}
            employee={{
              id: employee.id,
              employeeCode: employee.employeeCode,
              fullName: employee.fullName,
              designation: employee.designation?.name ?? "",
              department: employee.department?.name ?? "",
              team: employee.user?.team?.name ?? employee.department?.name ?? "",
              section: employee.section?.name ?? "",
              location: employee.location?.name ?? "",
              storePhone: employee.location?.phone ?? settings.companyPhone ?? null,
              storeAddress: employee.location?.address ?? null,
              permanentAddress: employee.permanentAddress ?? employee.currentAddress ?? null,
              bloodGroup: employee.bloodGroup ?? null,
              emergencyContactPhone: employee.emergencyContactPhone ?? null,
              photoPath: employee.photoPath,
              mobile: employee.mobile,
            }}
          />
          <p className="no-print mt-3 text-center text-xs text-slate-500">
            Use your browser&apos;s print dialog to print this identity card. The QR links to a secure, revocable employee token.
          </p>
          {can(user, "exports.view") ? (
            <div className="no-print mt-4 flex justify-center gap-2">
              <a
                href={`/api/exports?report=id-card&format=pdf&employeeId=${employee.id}`}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Download PDF card
              </a>
              <a
                href={`/api/employees/${employee.id}/qr?download=1`}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Download QR PNG
              </a>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
