import Link from "next/link";
import type { DbTypes } from "@bsc/backend/database/types";
import {
  AlertCircle,
  ArrowRight,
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
  Wallet,
  Activity,
} from "lucide-react";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { employeeWhereFor, locationWhereFor, narrow, registrationWhereFor } from "@bsc/backend/lib/scope";
import { formatDate, formatDateTime } from "@bsc/backend/lib/format";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { AnimatedBar, AnimatedNumber, LiquidWaveCard, ProgressRing } from "@/components/ui/animated-metrics";
import { DashboardFilters } from "@/components/dashboard/dashboard-filters";
import { BirthdayWidget, type BirthdayEmployee } from "@/components/dashboard/birthday-widget";
import { TrendAreaChart, LocationBarChart, type TrendPoint } from "@/components/dashboard/vision-charts";
import { dispatchDailyBirthdayNotifications } from "@bsc/backend/lib/services/birthday-notifications";
import { loadPortfolio } from "@bsc/backend/lib/loans/recovery/queries";
import { loadLoanSettings, todayIst } from "@bsc/backend/lib/loans/recovery/common";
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

  const canSeeLoans = can(user, "loans.view") || can(user, "loan_recovery.view");
  const canSeeAudit = can(user, "audit.view") || can(user, "audit_trail.view");
  const twelveMonthsAgo = new Date();
  twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 11);
  twelveMonthsAgo.setDate(1);
  twelveMonthsAgo.setHours(0, 0, 0, 0);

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
    empMonthlyRows,
    regMonthlyRows,
    recentAuditLogs,
    loanPortfolio,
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
    db.employee.findMany({
      where: { ...employeeWhere, createdAt: { gte: twelveMonthsAgo } },
      select: { createdAt: true },
    }).catch(() => []),
    db.employeeRegistration.findMany({
      where: { ...registrationWhere, createdAt: { gte: twelveMonthsAgo } },
      select: { createdAt: true },
    }).catch(() => []),
    canSeeAudit
      ? db.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { id: true, actorName: true, action: true, entity: true, details: true, createdAt: true },
      }).catch(() => [])
      : Promise.resolve([]),
    canSeeLoans
      ? loadLoanSettings()
        .then((settings) =>
          loadPortfolio(
            user,
            {
              locationId: locationId ? Number(locationId) : null,
              departmentId: departmentId ? Number(departmentId) : null,
            },
            settings,
            todayIst(),
          ),
        )
        .catch(() => null)
      : Promise.resolve(null),
  ]);

  const [locationList, birthdayCandidates] = [locationsWithCode, rawBirthdayCandidates];

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const birthdayEmployees: BirthdayEmployee[] = [];
  for (const emp of birthdayCandidates) {
    if (!emp.dateOfBirth) continue;
    const dob = new Date(emp.dateOfBirth);
    if (Number.isNaN(dob.getTime())) continue;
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

  const [departmentNames, locationNames] = await Promise.all([
    db.department.findMany({ select: { id: true, name: true } }).catch(() => []),
    db.location.findMany({ select: { id: true, name: true } }).catch(() => []),
  ]);
  const deptMap = new Map(departmentNames.map((d) => [d.id, d.name]));
  const locMap = new Map(locationNames.map((l) => [l.id, l.name]));
  const maxDept = Math.max(1, ...byDepartment.map((d) => d._count._all));

  // Build real 12-month time series from actual DB rows
  const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthBuckets = new Map<string, TrendPoint>();
  for (let i = 0; i < 12; i++) {
    const d = new Date(twelveMonthsAgo.getFullYear(), twelveMonthsAgo.getMonth() + i, 1);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    monthBuckets.set(key, { label: MONTH_LABELS[d.getMonth()], primary: 0, secondary: 0 });
  }
  for (const row of empMonthlyRows) {
    const d = new Date(row.createdAt);
    const bucket = monthBuckets.get(`${d.getFullYear()}-${d.getMonth()}`);
    if (bucket) bucket.primary += 1;
  }
  for (const row of regMonthlyRows) {
    const d = new Date(row.createdAt);
    const bucket = monthBuckets.get(`${d.getFullYear()}-${d.getMonth()}`);
    if (bucket && bucket.secondary !== undefined) bucket.secondary += 1;
  }
  const monthlySeries = Array.from(monthBuckets.values());

  // Real loan portfolio totals from ledger
  const loanTotals = (loanPortfolio?.loans ?? []).reduce(
    (acc, l) => {
      acc.principal += l.position.principal;
      acc.totalPayable += l.position.totalPayable;
      acc.recovered += l.position.totalRecovered;
      acc.balance += Math.max(0, l.position.balance);
      acc.overdue += l.position.overdueAmount;
      return acc;
    },
    { principal: 0, totalPayable: 0, recovered: 0, balance: 0, overdue: 0 },
  );
  const loanBase = loanTotals.totalPayable > 0 ? loanTotals.totalPayable : loanTotals.principal;
  const loanRecoveredPct = loanBase > 0 ? Math.min(100, Math.round((loanTotals.recovered / loanBase) * 100)) : 0;
  const loanBalancePct = loanBase > 0 ? Math.min(100, Math.round((loanTotals.balance / loanBase) * 100)) : 0;
  const loanOverduePct = loanBase > 0 ? Math.min(100, Math.round((loanTotals.overdue / loanBase) * 100)) : 0;

  const activePct = total > 0 ? Math.round((active / total) * 100) : 0;
  const qrPct = total > 0 ? Math.round((qrGeneratedCount / total) * 100) : 0;
  const totalRegs = pendingRegs + approvedRegs + rejectedRegs;
  const approvalPct = totalRegs > 0 ? Math.round((approvedRegs / totalRegs) * 100) : 0;

  const primaryKpis = [
    {
      permission: "employees.view",
      label: "Total employees",
      value: total,
      badge: `${activePct}% active`,
      badgeTone: "text-emerald-500",
      icon: Users,
      tone: "bg-brand-600 text-raw-white shadow-sm shadow-brand-600/30",
      href: "/dashboard/employees",
    },
    {
      permission: "employees.view",
      label: "Active employees",
      value: active,
      badge: `${inactive} inactive`,
      badgeTone: "text-slate-400",
      icon: CheckCircle2,
      tone: "bg-emerald-600 text-raw-white shadow-sm shadow-emerald-600/30",
      href: "/dashboard/employees?statusCode=ACTIVE",
    },
    {
      permission: "registrations.view",
      label: "Pending registrations",
      value: pendingRegs,
      badge: `${approvedRegs} approved`,
      badgeTone: "text-amber-500",
      icon: ClipboardList,
      tone: "bg-amber-500 text-raw-white shadow-sm shadow-amber-500/30",
      href: "/dashboard/registrations?status=PENDING",
    },
    {
      permission: "qr.view",
      label: "QR codes active",
      value: qrGeneratedCount,
      badge: `${qrPct}% coverage`,
      badgeTone: "text-cyan-400",
      icon: QrCode,
      tone: "bg-cyan-600 text-raw-white shadow-sm shadow-cyan-600/30",
      href: "/dashboard/qr-cards",
    },
  ];

  const secondaryCards = [
    { permission: "registrations.view", label: "Approved registrations", value: approvedRegs, icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-700", href: "/dashboard/registrations?status=APPROVED" },
    { permission: "registrations.view", label: "Rejected registrations", value: rejectedRegs, icon: XCircle, tone: "bg-red-50 text-red-700", href: "/dashboard/registrations?status=REJECTED" },
    { permission: "documents.view", label: "Documents pending verification", value: pendingDocs, icon: FolderOpen, tone: "bg-amber-50 text-amber-700", href: "/dashboard/documents?status=PENDING" },
    { permission: "documents.view", label: "Employees without documents", value: employeesWithoutDocs, icon: FileWarning, tone: "bg-red-50 text-red-700", href: "/dashboard/documents" },
    { permission: "pf_esi.view", label: "PF Enrolled", value: pfCount, icon: ShieldCheck, tone: "bg-indigo-50 text-indigo-700", href: "/dashboard/pf-esi" },
    { permission: "pf_esi.view", label: "ESI Enrolled", value: esiCount, icon: ShieldCheck, tone: "bg-cyan-50 text-cyan-700", href: "/dashboard/pf-esi" },
    { permission: "bank.view", label: "Bank Accounts Verified", value: bankVerifiedCount, icon: CreditCard, tone: "bg-emerald-50 text-emerald-700", href: "/dashboard/bank-details" },
    { permission: "job_applications.view", label: "Job Applications", value: jobAppsCount, icon: Briefcase, tone: "bg-blue-50 text-blue-700", href: "/dashboard/job-applications" },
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

      {/* Top Primary KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {primaryKpis.filter((card) => can(user, card.permission)).map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="card animate-card-in group flex items-center justify-between gap-3 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-400/60 hover:shadow-md"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">{card.label}</p>
              <div className="mt-1 flex items-baseline gap-2">
                <p className="text-2xl font-bold tracking-tight text-slate-900">
                  <AnimatedNumber value={card.value} />
                </p>
                <span className={`text-xs font-semibold ${card.badgeTone}`}>{card.badge}</span>
              </div>
            </div>
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105 ${card.tone}`}>
              <card.icon className="h-5 w-5" />
            </span>
          </Link>
        ))}
      </div>

      {/* Vision UI Hero Bento Row */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="vision-hero relative overflow-hidden rounded-2xl p-6 text-raw-white lg:col-span-5">
          <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-cyan-400/20 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-14 right-12 h-40 w-40 rounded-full bg-brand-300/20 blur-2xl" />
          <div className="relative flex h-full flex-col justify-between gap-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-brand-100">Welcome back,</p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-raw-white">{user.name}</h2>
              <p className="mt-1.5 text-sm text-brand-100">
                {user.roleName} · {locations.length === 1 ? locations[0].name : `${locations.length} active locations`}
              </p>
              <p className="mt-3 max-w-md text-xs leading-relaxed text-brand-100/90">
                Live workforce, QR identity, and financial recovery metrics synchronized directly from your MySQL database.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {can(user, "registrations.create") ? (
                <Link
                  href="/dashboard/registrations/new"
                  className="theme-light inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-bold text-brand-900 shadow transition hover:bg-brand-50"
                >
                  <UserPlus className="h-4 w-4 text-brand-700" /> Register Employee
                </Link>
              ) : null}
              {can(user, "employees.view") ? (
                <Link
                  href="/dashboard/employees"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-raw-white/25 bg-raw-white/10 px-3.5 py-2 text-xs font-semibold text-raw-white backdrop-blur-sm transition hover:bg-raw-white/20"
                >
                  Directory <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : null}
              {canSeeLoans ? (
                <Link
                  href="/dashboard/loan-management"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-raw-white/25 bg-raw-white/10 px-3.5 py-2 text-xs font-semibold text-raw-white backdrop-blur-sm transition hover:bg-raw-white/20"
                >
                  <Wallet className="h-3.5 w-3.5" /> Loans
                </Link>
              ) : null}
            </div>
          </div>
        </div>

        <div className="card flex flex-col justify-between p-5 lg:col-span-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Active Workforce Rate</h3>
            <p className="mt-0.5 text-xs text-slate-500">From all employee records</p>
          </div>
          <div className="my-3 flex flex-col items-center justify-center">
            <ProgressRing percent={activePct} size={120} strokeWidth={10} color="#087DFF" label="Active" />
          </div>
          <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs">
            <span className="text-slate-500">0%</span>
            <span className="font-semibold text-slate-800">{active} / {total} active</span>
            <span className="text-slate-500">100%</span>
          </div>
        </div>

        <div className="card flex flex-col justify-between p-5 lg:col-span-4">
          {canSeeLoans && loanPortfolio ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Loan Recovery Tracking</h3>
                  <p className="mt-0.5 text-xs text-slate-500">Live ledger recovery ratio</p>
                </div>
                <Link href="/dashboard/loan-management" className="text-xs font-medium text-brand-600 hover:underline">
                  Open
                </Link>
              </div>
              <div className="mt-3 flex items-center justify-between gap-4">
                <div className="space-y-2.5 flex-1 min-w-0">
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <p className="text-[11px] text-slate-500">Recovered</p>
                    <p className="text-base font-bold text-slate-900">
                      <AnimatedNumber value={loanTotals.recovered / 100} currency />
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <p className="text-[11px] text-slate-500">Outstanding</p>
                    <p className="text-base font-bold text-slate-900">
                      <AnimatedNumber value={loanTotals.balance / 100} currency />
                    </p>
                  </div>
                </div>
                <ProgressRing percent={loanRecoveredPct} size={124} strokeWidth={10} color="#18C99A" label="Recovered" />
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Registration Approval</h3>
                  <p className="mt-0.5 text-xs text-slate-500">Verification throughput</p>
                </div>
                <Link href="/dashboard/registrations" className="text-xs font-medium text-brand-600 hover:underline">
                  Queue
                </Link>
              </div>
              <div className="mt-3 flex items-center justify-between gap-4">
                <div className="space-y-2.5 flex-1 min-w-0">
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <p className="text-[11px] text-slate-500">Approved</p>
                    <p className="text-base font-bold text-slate-900">
                      <AnimatedNumber value={approvedRegs} />
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <p className="text-[11px] text-slate-500">Pending Review</p>
                    <p className="text-base font-bold text-slate-900">
                      <AnimatedNumber value={pendingRegs} />
                    </p>
                  </div>
                </div>
                <ProgressRing percent={approvalPct} size={124} strokeWidth={10} color="#18C99A" label="Approved" />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Liquid Wave Financial Cards (Live Loan Portfolio) */}
      {canSeeLoans && loanPortfolio && loanPortfolio.loans.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <LiquidWaveCard
            label="Total Loan Principal"
            amount={loanTotals.principal / 100}
            currency
            percent={100}
            tone="brand"
            hint={`${loanPortfolio.loans.length} active / closed loans`}
          />
          <LiquidWaveCard
            label="Loan Recovered"
            amount={loanTotals.recovered / 100}
            currency
            percent={loanRecoveredPct}
            tone="emerald"
            hint={`${loanRecoveredPct}% of total payable`}
          />
          <LiquidWaveCard
            label="Pending Loan Balance"
            amount={loanTotals.balance / 100}
            currency
            percent={loanBalancePct}
            tone="indigo"
            hint={`${loanBalancePct}% remaining`}
          />
          <LiquidWaveCard
            label="Overdue Amount"
            amount={loanTotals.overdue / 100}
            currency
            percent={loanOverduePct}
            tone="rose"
            hint={loanTotals.overdue > 0 ? "Requires follow-up" : "No overdue balance"}
          />
        </div>
      ) : null}

      {/* Analytics Area & Bar Charts */}
      {can(user, "analytics.view") ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <TrendAreaChart
              title="Onboarding & Registration Overview"
              subtitle="Last 12 months from MySQL records"
              badge={`${empMonthlyRows.length} employees`}
              series={monthlySeries}
              primaryLabel="Employees"
              secondaryLabel="Registrations"
            />
          </div>
          <div className="lg:col-span-5">
            <LocationBarChart
              title="Active Workforce by Location"
              subtitle="Headcount across showrooms & HQ"
              items={byLocation.map((row) => ({
                id: row.locationId,
                name: row.locationId ? (locMap.get(row.locationId) ?? "Unknown") : "Unassigned",
                count: row._count._all,
              }))}
              total={total}
            />
          </div>
        </div>
      ) : null}

      {/* Birthday Management & Celebration Module */}
      <BirthdayWidget employees={birthdayEmployees} locations={locationList} />

      {/* Secondary Module KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {secondaryCards.filter((card) => can(user, card.permission)).map((card) => (
          <Link key={card.label} href={card.href} className="card animate-card-in p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md">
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
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader
              title="Departments & Workforce Share"
              description="Top departments by real headcount"
              action={
                can(user, "employees.view") ? (
                  <Link href="/dashboard/employees" className="text-xs font-medium text-brand-600 hover:underline">
                    View directory
                  </Link>
                ) : null
              }
            />
            <div className="space-y-3 px-5 py-4">
              {byDepartment.length ? (
                byDepartment.map((row) => (
                  <Link
                    key={row.departmentId ?? 0}
                    href={row.departmentId ? `/dashboard/employees?departmentId=${row.departmentId}` : "/dashboard/employees"}
                    className="block rounded-lg p-1.5 transition hover:bg-slate-50"
                  >
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-700">{row.departmentId ? deptMap.get(row.departmentId) : "Unassigned"}</span>
                      <span className="font-semibold text-slate-900">
                        <AnimatedNumber value={row._count._all} />
                      </span>
                    </div>
                    <div className="mt-1">
                      <AnimatedBar percent={(row._count._all / maxDept) * 100} />
                    </div>
                  </Link>
                ))
              ) : (
                <p className="text-sm text-slate-500">No employees recorded yet.</p>
              )}
            </div>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader
              title="Activity Overview"
              description="Latest system & HR actions"
              action={
                canSeeAudit ? (
                  <Link href="/dashboard/audit-logs" className="text-xs font-medium text-brand-600 hover:underline">
                    View all
                  </Link>
                ) : null
              }
            />
            {canSeeAudit && recentAuditLogs.length ? (
              <div className="divide-y divide-slate-100">
                {recentAuditLogs.map((log) => (
                  <div key={log.id} className="flex items-start gap-3 px-5 py-3">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                      <Activity className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {log.action.replace(/_/g, " ")}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {log.actorName || "System"}{log.details ? ` · ${log.details}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2 px-5 py-4">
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
                  <p className="text-sm text-slate-500">No recent activity available.</p>
                )}
              </div>
            )}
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
