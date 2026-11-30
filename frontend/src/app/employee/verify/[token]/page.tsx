import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { prisma } from "@bsc/backend/lib/db";
import { getSessionUser, can } from "@bsc/backend/lib/auth";
import { logActivity, writeAudit } from "@bsc/backend/lib/audit";
import { getSettings } from "@bsc/backend/lib/settings";
import { rateLimit, rateLimitKey } from "@bsc/backend/lib/rate-limit";
import { BrandLogo } from "@/components/brand/brand-logo";
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  IdCard,
  Lock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  Briefcase,
  Layers,
} from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "BSC TEXTILES – EMPLOYEE VERIFICATION",
  description: "Official BSC Textiles Public Credential Verification Portal",
};

export default async function VerifyQrPage({ params }: { params: Promise<{ token: string }> }) {
  const reqHeaders = await headers();
  const forwarded = reqHeaders.get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",")[0]?.trim() || reqHeaders.get("x-real-ip") || "127.0.0.1";

  // Rate-limit public verification requests (60 checks per minute per IP)
  const rl = rateLimit(rateLimitKey("qr-verify", ip), 60, 60_000);
  if (!rl.ok) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12 text-slate-100">
        <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center shadow-2xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <h1 className="mt-5 text-xl font-bold text-white">Too Many Verification Requests</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            Rate limit exceeded. Please wait {rl.retryAfter} seconds before verifying another credential.
          </p>
        </div>
      </main>
    );
  }

  const user = await getSessionUser().catch(() => null);
  const { token } = await params;
  const settings = await getSettings();

  // If a full URL was encoded in the QR, accept just the last segment.
  const clean = decodeURIComponent(token).split("/").filter(Boolean).pop() ?? "";

  const qr = await prisma.employeeQrToken.findUnique({
    where: { token: clean },
    include: {
      employee: {
        include: {
          department: true,
          section: true,
          subsection: true,
          designation: true,
          location: true,
          employmentType: true,
          status: true,
        },
      },
    },
  });

  // State 1: Invalid QR Code or Revoked Token
  if (!qr || !qr.isActive || !qr.employee) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12 text-slate-100">
        <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex justify-center">
            <div className="rounded-2xl bg-white p-2.5 shadow">
              <BrandLogo className="h-9" priority />
            </div>
          </div>
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400">
            <XCircle className="h-8 w-8" />
          </div>
          <h1 className="mt-5 text-xl font-bold text-white">Invalid QR Code</h1>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-rose-400">
            Employee Record Not Found
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            This QR verification code does not belong to any active BSC Textiles employee credential. It may be expired, invalid, or re-issued.
          </p>
          <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400 text-left space-y-1.5">
            <p className="font-semibold text-slate-300">Corporate Security Notice:</p>
            <p>If you believe this ID card should be valid, please contact BSC Textiles Corporate HR Department.</p>
          </div>
          {user && can(user, "scan.use") ? (
            <Link
              href="/dashboard/scan"
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 py-3 text-sm font-semibold text-white transition hover:bg-brand-600"
            >
              Open HR Scanner
            </Link>
          ) : null}
        </div>
      </main>
    );
  }

  // Record verification scan timestamp
  await prisma.employeeQrToken.update({
    where: { id: qr.id },
    data: { lastScannedAt: new Date() },
  });

  if (user && can(user, "scan.use")) {
    await Promise.all([
      logActivity({
        employeeId: qr.employeeId,
        actorId: user.id,
        action: "QR_SCANNED",
        details: `Scanned via QR verification link for ${qr.employee.employeeCode}`,
      }),
      writeAudit({
        actorId: user.id,
        actorName: user.name,
        action: "QR_SCANNED",
        entity: "employee",
        entityId: qr.employeeId,
        details: qr.employee.employeeCode,
        ip,
      }),
    ]);
  }

  const employee = qr.employee;
  const isActive = employee.statusCode === "ACTIVE";
  const isHrViewer = Boolean(user && can(user, "employees.view"));

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-brand-950 text-slate-100 px-4 py-8 sm:py-12 flex flex-col items-center justify-center">
      <div className="w-full max-w-xl">
        {/* Top Branding Header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="rounded-2xl bg-white p-3 shadow-lg">
            <BrandLogo className="h-10" priority />
          </div>
          <h2 className="mt-3 text-xs font-bold uppercase tracking-widest text-slate-300">
            BSC TEXTILES – EMPLOYEE VERIFICATION
          </h2>
          <p className="text-[11px] text-slate-400">Official Public Credential Verification Portal</p>
        </div>

        {/* Verification Card */}
        <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/95 shadow-2xl backdrop-blur-xl">
          {/* Status Banner */}
          {isActive ? (
            <div className="flex items-center justify-between border-b border-emerald-500/20 bg-emerald-500/10 px-6 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Verified Active Employee
                </span>
              </div>
              <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                Active Staff
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between border-b border-amber-500/20 bg-amber-500/10 px-6 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-white shadow-sm">
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Inactive Employee
                </span>
              </div>
              <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                {employee.status.name || "Inactive"}
              </span>
            </div>
          )}

          <div className="p-6 sm:p-8">
            {/* Employee Portrait & Primary Name/ID */}
            <div className="flex flex-col sm:flex-row items-center gap-6">
              <div className="relative h-32 w-28 shrink-0 overflow-hidden rounded-2xl border-2 border-brand-500/40 bg-slate-800 shadow-md">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/employees/${employee.id}/photo?t=${Date.now()}`}
                  alt={employee.fullName}
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="text-center sm:text-left flex-1 min-w-0">
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-brand-500/30 bg-brand-500/10 px-2.5 py-1 text-xs font-mono font-bold text-brand-300">
                  <IdCard className="h-3.5 w-3.5" />
                  <span>{employee.employeeCode}</span>
                </div>
                <h1 className="mt-2 text-2xl font-black text-white tracking-tight break-words">
                  {employee.fullName}
                </h1>
                <p className="mt-1 text-sm font-semibold text-brand-400">
                  {employee.designation?.name ?? "Staff Member"}
                </p>
                <p className="text-xs text-slate-400">
                  {employee.department?.name ?? "BSC Textiles"}
                  {employee.section?.name ? ` / ${employee.section.name}` : ""}
                </p>
              </div>
            </div>

            {/* Approved Verification Details Grid */}
            <div className="mt-8 grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-2xl border border-slate-800 bg-slate-800/50 p-3.5">
                <div className="flex items-center gap-2 text-slate-400">
                  <Building2 className="h-4 w-4 text-brand-400" />
                  <span className="font-semibold uppercase tracking-wider text-[10px]">Company</span>
                </div>
                <p className="mt-1 font-bold text-white text-sm">{settings.companyName}</p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-800/50 p-3.5">
                <div className="flex items-center gap-2 text-slate-400">
                  <MapPin className="h-4 w-4 text-brand-400" />
                  <span className="font-semibold uppercase tracking-wider text-[10px]">Store Location</span>
                </div>
                <p className="mt-1 font-bold text-white text-sm">
                  {employee.location?.name ?? "Showroom"}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-800/50 p-3.5">
                <div className="flex items-center gap-2 text-slate-400">
                  <Layers className="h-4 w-4 text-brand-400" />
                  <span className="font-semibold uppercase tracking-wider text-[10px]">Department & Section</span>
                </div>
                <p className="mt-1 font-bold text-white text-sm">
                  {employee.department?.name ?? "—"}
                  {employee.section?.name ? ` / ${employee.section.name}` : ""}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-800/50 p-3.5">
                <div className="flex items-center gap-2 text-slate-400">
                  <Briefcase className="h-4 w-4 text-brand-400" />
                  <span className="font-semibold uppercase tracking-wider text-[10px]">Designation</span>
                </div>
                <p className="mt-1 font-bold text-white text-sm">
                  {employee.designation?.name ?? "Staff"}
                </p>
              </div>
            </div>

            {/* Authorized HR Viewer Navigation */}
            {isHrViewer && (
              <div className="mt-6 border-t border-slate-800 pt-5 flex items-center justify-between">
                <span className="text-xs text-slate-400">Logged in as {user?.name} (Authorized HR)</span>
                <Link
                  href={`/dashboard/employees/${employee.id}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-4 py-2 text-xs font-bold text-white shadow-md hover:bg-brand-600 transition"
                >
                  <span>Open HR Master Profile</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}

            {/* Privacy Compliance Banner */}
            <div className="mt-8 flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-[11px] text-slate-400 leading-relaxed">
              <Lock className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-300">Privacy & Data Protection Notice:</p>
                <p>
                  In compliance with BSC Textiles enterprise privacy policy, confidential personal identifiers (Aadhaar, PAN, Bank accounts, residential address, salary, phone numbers and PF/ESIC data) are strictly protected and never displayed on public verification.
                </p>
              </div>
            </div>
          </div>

          {/* Card Footer */}
          <div className="border-t border-slate-800 bg-slate-950/80 px-6 py-4 text-center text-[11px] text-slate-500">
            <p className="font-semibold text-slate-400">BSC Textiles Private Limited</p>
            <p className="mt-0.5">Davanagere | Shivamogga | Belagavi</p>
            <p className="mt-1 font-mono text-[10px] text-slate-600">
              Verified: {new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
