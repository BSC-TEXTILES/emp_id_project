import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { prisma } from "@bsc/backend/lib/db";
import { assertEmployeeInScope } from "@bsc/backend/lib/scope";
import { generateQrDataUrl, qrVerifyUrl } from "@bsc/backend/lib/qr";
import { getSettings } from "@bsc/backend/lib/settings";
import { PrintButton } from "@/components/employees/print-button";

export const dynamic = "force-dynamic";

export default async function EmployeeCardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser("qr.view");
  const { id } = await params;
  const employee = await prisma.employee.findUnique({
    where: { id: Number(id) },
    include: { department: true, designation: true, location: true },
  });
  if (!employee) notFound();
  assertEmployeeInScope(user, employee.locationId);

  const token = await prisma.employeeQrToken.findFirst({ where: { employeeId: employee.id, isActive: true } });
  const settings = await getSettings();
  const qrDataUrl = token ? await generateQrDataUrl(qrVerifyUrl(token.token), 320) : null;

  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link href={`/dashboard/employees/${employee.id}?tab=qr`} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-brand-700">
          <ArrowLeft className="h-4 w-4" /> Back to employee
        </Link>
        {qrDataUrl ? <PrintButton /> : null}
      </div>

      {!qrDataUrl ? (
        <div className="card p-8 text-center">
          <p className="text-sm font-medium text-slate-800">This employee has no active QR code.</p>
          <p className="mt-1 text-sm text-slate-500">Generate a QR code from the employee&apos;s QR Identity Card tab first.</p>
          <Link href={`/dashboard/employees/${employee.id}?tab=qr`} className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline">
            Open QR tab
          </Link>
        </div>
      ) : (
        <div className="mx-auto max-w-[520px]">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card">
            <div className="flex items-center justify-between bg-gradient-to-r from-brand-900 to-brand-700 px-5 py-4 text-white">
              <div>
                <p className="text-sm font-bold uppercase tracking-wide">{settings.companyName}</p>
                <p className="text-[10px] uppercase tracking-widest text-brand-200">Employee identity card</p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-[10px] font-bold ring-1 ring-white/30">
                BSC
              </div>
            </div>
            <div className="flex gap-4 p-5">
              {employee.photoPath ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/employees/${employee.id}/photo`} alt={employee.fullName} className="h-28 w-24 rounded-lg border border-slate-200 object-cover" />
              ) : (
                <div className="flex h-28 w-24 items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-400">Photo</div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-lg font-semibold text-slate-900">{employee.fullName}</p>
                <p className="text-xs font-medium text-brand-700">{employee.designation?.name ?? "—"}</p>
                <dl className="mt-2 space-y-1 text-[11px]">
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 text-slate-500">Employee ID</dt>
                    <dd className="font-mono font-semibold text-slate-800">{employee.employeeCode}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 text-slate-500">Department</dt>
                    <dd className="font-medium text-slate-800">{employee.department?.name ?? "—"}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 text-slate-500">Location</dt>
                    <dd className="font-medium text-slate-800">{employee.location?.name ?? "—"}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 text-slate-500">Blood group</dt>
                    <dd className="font-medium text-slate-800">{employee.bloodGroup ?? "—"}</dd>
                  </div>
                </dl>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrDataUrl} alt={`QR code for ${employee.employeeCode}`} className="h-24 w-24 self-start rounded border border-slate-200" />
            </div>
            <div className="flex items-center justify-between bg-brand-50 px-5 py-2 text-[10px] text-brand-800">
              <span>Property of {settings.companyName}. If found, please return to the nearest showroom.</span>
              <span className="hidden sm:inline">{employee.mobile}</span>
            </div>
          </div>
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
