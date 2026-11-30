import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@bsc/backend/lib/db";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { logActivity, writeAudit } from "@bsc/backend/lib/audit";
import { ShieldAlert, QrCode } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function VerifyQrPage({ params }: { params: Promise<{ token: string }> }) {
  const user = await requirePageUser("scan.use");
  const { token } = await params;

  // If a full URL was encoded in the QR, accept just the last segment.
  const clean = decodeURIComponent(token).split("/").filter(Boolean).pop() ?? "";
  const qr = await prisma.employeeQrToken.findUnique({ where: { token: clean }, include: { employee: true } });

  if (!qr || !qr.isActive) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="card w-full max-w-md p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50">
            <ShieldAlert className="h-7 w-7 text-red-600" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-slate-900">Invalid or revoked QR code</h1>
          <p className="mt-2 text-sm text-slate-500">
            This QR code does not belong to an active employee record. It may have been regenerated or revoked by HR.
          </p>
          <Link
            href="/dashboard/scan"
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-800"
          >
            <QrCode className="h-4 w-4" /> Open QR scanner
          </Link>
        </div>
      </main>
    );
  }

  if (user.roleCode === "LOCATION_MANAGER" && qr.employee.locationId !== user.locationId) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="card w-full max-w-md p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50">
            <ShieldAlert className="h-7 w-7 text-amber-600" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-slate-900">Access restricted</h1>
          <p className="mt-2 text-sm text-slate-500">
            This employee belongs to another location. Contact HR if you need access.
          </p>
          <Link href="/dashboard" className="mt-6 inline-block text-sm font-medium text-brand-700 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </main>
    );
  }

  await prisma.employeeQrToken.update({ where: { id: qr.id }, data: { lastScannedAt: new Date() } });
  if (can(user, "scan.use")) {
    await Promise.all([
      logActivity({ employeeId: qr.employeeId, actorId: user.id, action: "QR_SCANNED", details: "Scanned via QR verification link" }),
      writeAudit({
        actorId: user.id,
        actorName: user.name,
        action: "QR_SCANNED",
        entity: "employee",
        entityId: qr.employeeId,
        details: qr.employee.employeeCode,
      }),
    ]);
  }

  redirect(`/dashboard/employees/${qr.employeeId}?scanned=1`);
}
