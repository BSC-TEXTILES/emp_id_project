import Link from "next/link";
import type { DbTypes } from "@bsc/backend/database/types";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  FileWarning,
  FolderOpen,
  Users,
  UserX,
  XCircle,
  ShieldCheck,
  CreditCard,
  Briefcase,
  QrCode,
  UserPlus,
} from "lucide-react";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { employeeWhereFor, locationWhereFor, narrow, registrationWhereFor } from "@bsc/backend/lib/scope";
import { formatDate } from "@bsc/backend/lib/format";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { AnimatedBar, AnimatedNumber } from "@/components/ui/animated-metrics";
import { DashboardFilters } from "@/components/dashboard/dashboard-filters";
import { BirthdayWidget, type BirthdayEmployee } from "@/components/dashboard/birthday-widget";
import { dispatchDailyBirthdayNotifications } from "@bsc/backend/lib/services/birthday-notifications";
import { calculateAge } from "@bsc/backend/lib/birthday";
import { getI18n } from "@bsc/backend/lib/i18n/server";

export const dynamic = "force-dynamic";

function toIsoOrNull(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val.toISOString();
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("dashboard.view");
  const { t } = await getI18n();
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const locationId = get("locationId");
  const departmentId = get("departmentId");
  const from = get("from");
  const to = get("to");
  const denied = params.denied === "1";

  const employeeWhere: DbTypes.EmployeeWhereInput = {
    ...employeeWhereFor(user),
    ...(departmentId ? { departmentId: Number(departmentId) } : {}),
    ...(locationId ? { locationId: Number(locationId) } : {}),
  };
  narrow(employeeWhere, employeeWhereFor(user));

  const registrationWhere: DbTypes.EmployeeRegistrationWhereInput = {};
  if (departmentId) registrationWhere.departmentId = Number(departmentId);
  if (locationId) registrationWhere.locationId = Number(locationId);
  narrow(registrationWhere, registrationWhereFor(user));
  if (from || to) {
    registrationWhere.createdAt = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
  }

  const [
    total,
    active,
    inactive,
    pendingRegs,
    approvedRegs,
    rejectedRegs,
    byDepartment,
    byLocation,
    recentEmployees,
    recentRegistrations,
    pendingDocs,
    employeesWithoutDocs,
    departments,
    locations,
    pfCount,
    esiCount,
    bankVerifiedCount,
    jobAppsCount,
    qrGeneratedCount,
    locationsWithCode,
    rawBirthdayCandidates,
  ] = await Promise.all([
    db.employee.count({ where: employeeWhere }).catch(() => 0),
    db.employee.count({ where: { ...employeeWhere, statusCode: "ACTIVE" } }).catch(() => 0),
    db.employee.count({ where: { ...employeeWhere, statusCode: { not: "ACTIVE" } } }).catch(() => 0),
    db.employeeRegistration.count({ where: { ...registrationWhere, statusCode: "PENDING" } }).catch(() => 0),
    db.employeeRegistration.count({ where: { ...registrationWhere, statusCode: "APPROVED" } }).catch(() => 0),
    db.employeeRegistration.count({ where: { ...registrationWhere, statusCode: "REJECTED" } }).catch(() => 0),
    db.employee.groupBy({
      by: ["departmentId"],
      where: employeeWhere,
      _count: { _all: true },
      orderBy: { _count: { departmentId: "desc" } },
      take: 8,
    }).catch(() => []),
    db.employee.groupBy({
      by: ["locationId"],
      where: employeeWhere,
      _count: { _all: true },
      orderBy: { _count: { locationId: "desc" } },
      take: 6,
    }).catch(() => []),
    db.employee.findMany({
      where: employeeWhere,
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        createdAt: true,
        statusCode: true,
        department: { select: { name: true } },
        location: { select: { name: true } },
      },
    }).catch(() => []),
    db.employeeRegistration.findMany({
      where: { ...registrationWhere, statusCode: "PENDING" },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, referenceNo: true, fullName: true, createdAt: true, statusCode: true },
    }).catch(() => []),
    db.employeeDocument.count({
      where: { verificationStatus: "PENDING", isCurrent: true, employee: { is: employeeWhere } },
    }).catch(() => 0),
    db.employee.count({ where: { ...employeeWhere, documents: { none: { isCurrent: true } } } }).catch(() => 0),
    db.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }).catch(() => []),
    db.location.findMany({
      where: locationWhereFor(user),
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }).catch(() => []),
    db.employeePfDetail.count({ where: { employee: { is: employeeWhere } } }).catch(() => 0),
    db.employeeEsiDetail.count({ where: { employee: { is: employeeWhere } } }).catch(() => 0),
    db.employeeBankDetail.count({ where: { verificationStatus: "VERIFIED", employee: { is: employeeWhere } } }).catch(() => 0),
    db.jobApplication.count().catch(() => 0),
    db.employeeQrToken.count({ where: { revokedAt: null, employee: { is: employeeWhere } } }).catch(() => 0),
    db.location.findMany({
      where: locationWhereFor(user),
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }).catch(() => []),
    db.employee.findMany({
      where: {
        ...employeeWhere,
        statusCode: "ACTIVE",
        dateOfBirth: { not: null },
      },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        guardianRelation: true,
        fatherName: true,
        photoPath: true,
        dateOfBirth: true,
        joiningDate: true,
        location: { select: { id: true, code: true, name: true } },
        department: { select: { name: true } },
        designation: { select: { name: true } },
        section: { select: { name: true } },
      },
    }).catch(() => []),
  ]);

  const [locationList, birthdayCandidates] = [locationsWithCode, rawBirthdayCandidates];

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const birthdayEmployees: BirthdayEmployee[] = [];
  for (const emp of birthdayCandidates) {
    if (!emp.dateOfBirth) continue;
    const dob = new Date(emp.dateOfBirth);
    const dobMonth = dob.getMonth();
    const dobDay = dob.getDate();

    let nextBday = new Date(now.getFullYear(), dobMonth, dobDay);
    if (nextBday < todayMidnight) {
      nextBday = new Date(now.getFullYear() + 1, dobMonth, dobDay);
    }

    const diffMs = nextBday.getTime() - todayMidnight.getTime();
    const daysUntil = Math.round(diffMs / (1000 * 60 * 60 * 24));

    if (daysUntil <= 30) {
      birthdayEmployees.push({
        id: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        dateOfBirth: toIsoOrNull(emp.dateOfBirth),
        photoPath: emp.photoPath,
        locationId: emp.location?.id ?? null,
        locationName: emp.location?.name ?? null,
        locationCode: emp.location?.code ?? null,
        departmentName: emp.department?.name ?? null,
        sectionName: emp.section?.name ?? null,
        designationName: emp.designation?.name ?? null,
        joiningDate: toIsoOrNull(emp.joiningDate),
        age: calculateAge(emp.dateOfBirth!),
        daysUntilBirthday: daysUntil,
      });
    }
  }

  birthdayEmployees.sort((a, b) => ((a.daysUntilBirthday ?? 0) - (b.daysUntilBirthday ?? 0)));

  // Trigger automated deduplicated birthday notification check for today
  dispatchDailyBirthdayNotifications().catch(() => undefined);

  const departmentNames = await db.department.findMany({ select: { id: true, name: true } });
  const locationNames = await db.location.findMany({ select: { id: true, name: true } });
  const deptMap = new Map(departmentNames.map((d) => [d.id, d.name]));
  const locMap = new Map(locationNames.map((l) => [l.id, l.name]));
  const maxDept = Math.max(1, ...byDepartment.map((d) => d._count._all));

  const cards = [
    { permission: "employees.view", label: "Total employees", value: total, icon: Users, tone: "bg-brand-50 text-brand-700", href: "/dashboard/employees" },
    { permission: "employees.view", label: "Active employees", value: active, icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-700", href: "/dashboard/employees?statusCode=ACTIVE" },
    { permission: "registrations.view", label: "Pending registrations", value: pendingRegs, icon: ClipboardList, tone: "bg-amber-50 text-amber-700", href: "/dashboard/registrations?status=PENDING" },
    { permission: "registrations.view", label: "Approved registrations", value: approvedRegs, icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-700", href: "/dashboard/registrations?status=APPROVED" },
    { permission: "registrations.view", label: "Rejected registrations", value: rejectedRegs, icon: XCircle, tone: "bg-red-50 text-red-700", href: "/dashboard/registrations?status=REJECTED" },
    { permission: "documents.view", label: "Documents pending verification", value: pendingDocs, icon: FolderOpen, tone: "bg-amber-50 text-amber-700", href: "/dashboard/documents?status=PENDING" },
    { permission: "documents.view", label: "Employees without documents", value: employeesWithoutDocs, icon: FileWarning, tone: "bg-red-50 text-red-700", href: "/dashboard/documents" },
    { permission: "pf_esi.view", label: "PF Enrolled", value: pfCount, icon: ShieldCheck, tone: "bg-indigo-50 text-indigo-700", href: "/dashboard/pf-esi" },
    { permission: "pf_esi.view", label: "ESI Enrolled", value: esiCount, icon: ShieldCheck, tone: "bg-cyan-50 text-cyan-700", href: "/dashboard/pf-esi" },
    { permission: "bank.view", label: "Bank Accounts Verified", value: bankVerifiedCount, icon: CreditCard, tone: "bg-emerald-50 text-emerald-700", href: "/dashboard/bank-details" },
    { permission: "job_applications.view", label: "Job Applications", value: jobAppsCount, icon: Briefcase, tone: "bg-blue-50 text-blue-700", href: "/dashboard/job-applications" },
    { permission: "qr.view", label: "QR Codes Active", value: qrGeneratedCount, icon: QrCode, tone: "bg-purple-50 text-purple-700", href: "/dashboard/employees" },
    { permission: "employees.view", label: "Inactive employees", value: inactive, icon: UserX, tone: "bg-slate-100 text-slate-600", href: "/dashboard/employees?statusCode=INACTIVE" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">{t("dashboard.title")}</h1>
          <p className="page-subtitle">{t("dashboard.subtitle")}</p>
        </div>
        <DashboardFilters
          departments={departments}
          locations={locations}
          filters={{ locationId, departmentId, from, to }}
        />
      </div>

      {denied ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          <AlertCircle className="h-4 w-4" /> You do not have access to that module. Ask an administrator if you need it.
        </div>
      ) : null}

      {/* Quick Employee Registration for HR / Admin */}
      {can(user, "registrations.create") ? (
        <div className="rounded-2xl border border-brand-200 bg-gradient-to-r from-brand-900 via-brand-800 to-brand-700 p-5 text-white shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-raw-white/15 text-white font-bold text-xs backdrop-blur-sm">
                  HR
                </span>
                <h2 className="text-base font-bold tracking-tight">Direct Employee Registration</h2>
              </div>
              <p className="max-w-2xl text-xs text-brand-100">
                Register new employees directly from the dashboard. Enforces mandatory unique Employee ID, validated Date of Birth, contact details, showroom assignments, documents, and ID card generation.
              </p>
            </div>
            <Link
              href="/dashboard/registrations/new"
              className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-brand-900 shadow hover:bg-brand-50 transition"
            >
              <UserPlus className="h-4 w-4 text-brand-700" /> Register Employee
            </Link>
          </div>
        </div>
      ) : null}

      {/* Birthday Management & Celebration Module */}
      <BirthdayWidget employees={birthdayEmployees} locations={locationList} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.filter((card) => can(user, card.permission)).map((card) => (
          <Link key={card.label} href={card.href} className="card animate-card-in p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{card.label}</p>
                <p className="mt-2 text-2xl font-semibold text-slate-900">
                  <AnimatedNumber value={card.value} />
                </p>
              </div>
              <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${card.tone}`}>
                <card.icon className="h-5 w-5" />
              </span>
            </div>
          </Link>
        ))}
      </div>

      {can(user, "analytics.view") ? (
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Employees by department" description="Top departments by headcount" />
          <div className="space-y-3 px-5 py-4">
            {byDepartment.length ? (
              byDepartment.map((row) => (
                <div key={row.departmentId ?? 0}>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-700">{row.departmentId ? deptMap.get(row.departmentId) : "Unassigned"}</span>
                    <span className="font-medium text-slate-900">
                      <AnimatedNumber value={row._count._all} />
                    </span>
                  </div>
                  <div className="mt-1">
                    <AnimatedBar percent={(row._count._all / maxDept) * 100} />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">No employees recorded yet.</p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Employees by location" description="Headcount across showrooms and HQ" />
          <div className="space-y-3 px-5 py-4">
            {byLocation.length ? (
              byLocation.map((row) => (
                <div key={row.locationId ?? 0} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2">
                  <span className="text-sm text-slate-700">{row.locationId ? locMap.get(row.locationId) : "Unassigned"}</span>
                  <span className="text-sm font-semibold text-slate-900">
                    <AnimatedNumber value={row._count._all} />
                  </span>
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">No location assignment yet.</p>
            )}
          </div>
        </Card>
      </div>
      ) : null}

      {can(user, "activity.view") ? (
      <div className="grid gap-4 lg:grid-cols-2">
        {can(user, "employees.view") ? (
        <Card>
          <CardHeader
            title="Recently registered employees"
            action={
              <Link href="/dashboard/employees" className="text-xs font-medium text-brand-700 hover:underline">
                View directory
              </Link>
            }
          />
          {recentEmployees.length ? (
            <div className="divide-y divide-slate-100">
              {recentEmployees.map((employee) => (
                <Link key={employee.id} href={`/dashboard/employees/${employee.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{employee.fullName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {employee.employeeCode} · {employee.department?.name ?? "No department"} · {employee.location?.name ?? "No location"}
                    </p>
                  </div>
                  <div className="text-right">
                    <StatusBadge status={employee.statusCode} />
                    <p className="mt-1 text-[11px] text-slate-400">{formatDate(employee.createdAt)}</p>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState title="No employees yet" description="Approved registrations will appear here." />
          )}
        </Card>
        ) : null}

        {can(user, "registrations.view") ? (
        <Card>
          <CardHeader
            title="Pending registrations"
            action={
              can(user, "registrations.view") ? (
                <Link href="/dashboard/registrations?status=PENDING" className="text-xs font-medium text-brand-700 hover:underline">
                  Review all
                </Link>
              ) : null
            }
          />
          {recentRegistrations.length ? (
            <div className="divide-y divide-slate-100">
              {recentRegistrations.map((reg) => (
                <Link key={reg.id} href={`/dashboard/registrations?status=PENDING`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{reg.fullName}</p>
                    <p className="text-xs text-slate-500">{reg.referenceNo}</p>
                  </div>
                  <div className="text-right">
                    <StatusBadge status={reg.statusCode} />
                    <p className="mt-1 text-[11px] text-slate-400">{formatDate(reg.createdAt)}</p>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState title="No pending registrations" description="New employee submissions will appear here for verification." />
          )}
        </Card>
        ) : null}
      </div>
      ) : null}
    </div>
  );
}
