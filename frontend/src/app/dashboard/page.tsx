import Link from "next/link";
import type { DbTypes } from "@bsc/backend/database/types";
import {
  AlertCircle,
  ArrowUpRight,
  ChevronRight,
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
import { buttonClass } from "@/components/ui/button";
import { DashboardFilters } from "@/components/dashboard/dashboard-filters";
import { BirthdayWidget, type BirthdayEmployee } from "@/components/dashboard/birthday-widget";
import { TrendAreaChart, LocationBarChart, type TrendPoint } from "@/components/dashboard/vision-charts";
import { DepartmentShareCard } from "@/components/dashboard/department-share-card";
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

  const overdueLoanCount = (loanPortfolio?.loans ?? []).filter((l) => l.position.overdueAmount > 0).length;

  const primaryKpis = [
    {
      permission: "employees.view",
      label: "Total employees",
      value: total,
      context: `${activePct}% active`,
      icon: Users,
      tone: "bg-brand-50 text-brand-700 ring-brand-100",
      href: "/dashboard/employees",
    },
    {
      permission: "employees.view",
      label: "Active employees",
      value: active,
      context: `${inactive} inactive`,
      icon: CheckCircle2,
      tone: "bg-emerald-50 text-emerald-700 ring-emerald-100",
      href: "/dashboard/employees?statusCode=ACTIVE",
    },
    {
      permission: "registrations.view",
      label: "Pending registrations",
      value: pendingRegs,
      context: `${approvedRegs} approved · ${rejectedRegs} rejected`,
      icon: ClipboardList,
      tone: "bg-amber-50 text-amber-800 ring-amber-100",
      href: "/dashboard/registrations?status=PENDING",
    },
    {
      permission: "qr.view",
      label: "Active QR codes",
      value: qrGeneratedCount,
      context: `${qrPct}% coverage`,
      icon: QrCode,
      tone: "bg-indigo-50 text-indigo-700 ring-indigo-100",
      href: "/dashboard/qr-cards",
    },
  ].filter((card) => can(user, card.permission));

  const attention = [
    { show: can(user, "registrations.view"), label: "Registrations awaiting review", value: pendingRegs, icon: ClipboardList, href: "/dashboard/registrations?status=PENDING", tone: "text-amber-700 bg-amber-50" },
    { show: can(user, "documents.view"), label: "Documents pending verification", value: pendingDocs, icon: FolderOpen, href: "/dashboard/documents?status=PENDING", tone: "text-amber-700 bg-amber-50" },
    { show: can(user, "documents.view"), label: "Employees without documents", value: employeesWithoutDocs, icon: FileWarning, href: "/dashboard/documents", tone: "text-red-700 bg-red-50" },
    { show: canSeeLoans && !!loanPortfolio, label: "Loans with overdue instalments", value: overdueLoanCount, icon: Wallet, href: "/dashboard/loan-management/overdue", tone: "text-red-700 bg-red-50" },
  ].filter((item) => item.show);
  const openItems = attention.filter((item) => item.value > 0);

  const health = [
    { show: can(user, "employees.view"), label: "Active workforce", value: active, of: total, color: "bg-emerald-600", href: "/dashboard/employees?statusCode=ACTIVE" },
    { show: can(user, "qr.view"), label: "QR code coverage", value: qrGeneratedCount, of: total, color: "bg-brand-600", href: "/dashboard/qr-cards" },
    { show: can(user, "bank.view"), label: "Bank accounts verified", value: bankVerifiedCount, of: total, color: "bg-indigo-600", href: "/dashboard/bank-details" },
    { show: can(user, "pf_esi.view"), label: "PF enrolled", value: pfCount, of: total, color: "bg-cyan-600", href: "/dashboard/pf-esi" },
    { show: can(user, "registrations.view"), label: "Registration approval rate", value: approvedRegs, of: totalRegs, color: "bg-emerald-600", href: "/dashboard/registrations?status=APPROVED" },
  ].filter((row) => row.show);

  const glance = [
    { permission: "registrations.view", label: "Approved registrations", value: approvedRegs, icon: CheckCircle2, href: "/dashboard/registrations?status=APPROVED" },
    { permission: "registrations.view", label: "Rejected registrations", value: rejectedRegs, icon: XCircle, href: "/dashboard/registrations?status=REJECTED" },
    { permission: "employees.view", label: "Inactive employees", value: inactive, icon: UserX, href: "/dashboard/employees?statusCode=INACTIVE" },
    { permission: "pf_esi.view", label: "PF enrolled", value: pfCount, icon: ShieldCheck, href: "/dashboard/pf-esi" },
    { permission: "pf_esi.view", label: "ESI enrolled", value: esiCount, icon: ShieldCheck, href: "/dashboard/pf-esi" },
    { permission: "bank.view", label: "Bank accounts verified", value: bankVerifiedCount, icon: CreditCard, href: "/dashboard/bank-details" },
    { permission: "job_applications.view", label: "Job applications", value: jobAppsCount, icon: Briefcase, href: "/dashboard/job-applications" },
  ].filter((card) => can(user, card.permission));

  const scopeLabel = locations.length === 1 ? locations[0].name : `${locations.length} locations`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow">{user.roleName} · {scopeLabel}</p>
          <h1 className="page-title mt-1">{t("dashboard.title")}</h1>
          <p className="page-subtitle">{t("dashboard.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can(user, "employees.view") ? (
            <Link href="/dashboard/employees" className={buttonClass({ variant: "outline", size: "sm", className: "h-9" })}>
              <Users className="h-4 w-4" /> Directory
            </Link>
          ) : null}
          {canSeeLoans ? (
            <Link href="/dashboard/loan-management" className={buttonClass({ variant: "outline", size: "sm", className: "h-9" })}>
              <Wallet className="h-4 w-4" /> Loans
            </Link>
          ) : null}
          <DashboardFilters
            departments={departments}
            locations={locations}
            filters={{ locationId, departmentId, from, to }}
          />
          {can(user, "registrations.create") ? (
            <Link href="/dashboard/registrations/new" className={buttonClass({ size: "sm", className: "h-9" })}>
              <UserPlus className="h-4 w-4" /> Register employee
            </Link>
          ) : null}
        </div>
      </div>

      {denied ? (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0" /> You do not have access to that module. Ask an administrator if you need it.
        </div>
      ) : null}

      {primaryKpis.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {primaryKpis.map((card) => (
            <Link
              key={card.label}
              href={card.href}
              className="card card-interactive animate-card-in group flex flex-col gap-3 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-[13px] font-medium text-slate-600">{card.label}</p>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset ${card.tone}`}>
                  <card.icon className="h-4 w-4" />
                </span>
              </div>
              <div className="flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[1.75rem] font-semibold leading-none tracking-tight text-slate-900">
                    <AnimatedNumber value={card.value} />
                  </p>
                  <p className="mt-2 truncate text-xs text-slate-500">{card.context}</p>
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-brand-600" aria-hidden />
              </div>
            </Link>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-12">
        {attention.length ? (
          <Card className="lg:col-span-5">
            <CardHeader
              title="Needs attention"
              description={openItems.length ? `${openItems.length} open ${openItems.length === 1 ? "item" : "items"} in your scope` : "Nothing waiting on you"}
            />
            {openItems.length ? (
              <ul className="divide-y divide-slate-100">
                {attention.map((item) => (
                  <li key={item.label}>
                    <Link href={item.href} className="group flex items-center gap-3 px-5 py-3 transition-colors duration-fast hover:bg-slate-50">
                      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${item.value > 0 ? item.tone : "bg-slate-100 text-slate-400"}`}>
                        <item.icon className="h-4 w-4" />
                      </span>
                      <span className={`min-w-0 flex-1 truncate text-sm ${item.value > 0 ? "font-medium text-slate-800" : "text-slate-500"}`}>{item.label}</span>
                      <span className={`text-sm font-semibold tabular-nums ${item.value > 0 ? "text-slate-900" : "text-slate-400"}`}>
                        <AnimatedNumber value={item.value} />
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-slate-500" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="All caught up" description="No registrations, documents or overdue loans need action right now." />
            )}
          </Card>
        ) : null}

        {health.length ? (
          <Card className={attention.length ? "lg:col-span-3" : "lg:col-span-5"}>
            <CardHeader title="Workforce health" description="Share of employees in scope" />
            <ul className="space-y-4 px-5 py-4">
              {health.map((row) => {
                const pct = row.of > 0 ? Math.round((row.value / row.of) * 100) : 0;
                return (
                  <li key={row.label}>
                    <Link href={row.href} className="group block">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-slate-700 group-hover:text-slate-900">{row.label}</span>
                        <span className="shrink-0 tabular-nums text-slate-500">
                          <span className="font-semibold text-slate-900">{pct}%</span> · {row.value}/{row.of}
                        </span>
                      </div>
                      <AnimatedBar percent={pct} colorClass={row.color} heightClass="h-1.5" className="mt-1.5" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : null}

        <Card className={attention.length || health.length ? "lg:col-span-4" : "lg:col-span-12"}>
          {canSeeLoans && loanPortfolio ? (
            <>
              <CardHeader
                title="Loan recovery"
                description="Recovered against total payable"
                action={
                  <Link href="/dashboard/loan-management" className="text-xs font-medium text-brand-700 hover:underline">
                    Open loans
                  </Link>
                }
              />
              <div className="flex items-center gap-5 px-5 py-4">
                <ProgressRing percent={loanRecoveredPct} size={104} strokeWidth={8} color="var(--chart-good)" label="Recovered" />
                <dl className="min-w-0 flex-1 space-y-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Recovered</dt>
                    <dd className="font-semibold tabular-nums text-slate-900"><AnimatedNumber value={loanTotals.recovered / 100} currency /></dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Outstanding</dt>
                    <dd className="font-semibold tabular-nums text-slate-900"><AnimatedNumber value={loanTotals.balance / 100} currency /></dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Overdue</dt>
                    <dd className={`font-semibold tabular-nums ${loanTotals.overdue > 0 ? "text-red-700" : "text-slate-900"}`}><AnimatedNumber value={loanTotals.overdue / 100} currency /></dd>
                  </div>
                </dl>
              </div>
            </>
          ) : (
            <>
              <CardHeader
                title="Registration pipeline"
                description="All registrations in scope"
                action={
                  can(user, "registrations.view") ? (
                    <Link href="/dashboard/registrations" className="text-xs font-medium text-brand-700 hover:underline">
                      Open queue
                    </Link>
                  ) : null
                }
              />
              <div className="px-5 py-4">
                {totalRegs > 0 ? (
                  <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                    <div className="h-full bg-emerald-600" style={{ width: `${(approvedRegs / totalRegs) * 100}%` }} />
                    <div className="h-full bg-amber-500" style={{ width: `${(pendingRegs / totalRegs) * 100}%` }} />
                    <div className="h-full bg-red-500" style={{ width: `${(rejectedRegs / totalRegs) * 100}%` }} />
                  </div>
                ) : null}
                <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                  {[
                    { label: "Approved", value: approvedRegs, dot: "bg-emerald-600" },
                    { label: "Pending", value: pendingRegs, dot: "bg-amber-500" },
                    { label: "Rejected", value: rejectedRegs, dot: "bg-red-500" },
                  ].map((s) => (
                    <div key={s.label}>
                      <dt className="flex items-center gap-1.5 text-xs text-slate-500"><span className={`h-2 w-2 rounded-full ${s.dot}`} />{s.label}</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-slate-900"><AnimatedNumber value={s.value} /></dd>
                    </div>
                  ))}
                </dl>
              </div>
            </>
          )}
        </Card>
      </div>

      {canSeeLoans && loanPortfolio && loanPortfolio.loans.length > 0 ? (
        <section aria-labelledby="dash-loans" className="space-y-3">
          <h2 id="dash-loans" className="section-title">Loan portfolio</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <LiquidWaveCard
              label="Total principal"
              amount={loanTotals.principal / 100}
              currency
              percent={100}
              tone="brand"
              hint={`${loanPortfolio.loans.length} loans on the ledger`}
            />
            <LiquidWaveCard
              label="Recovered"
              amount={loanTotals.recovered / 100}
              currency
              percent={loanRecoveredPct}
              tone="emerald"
              hint="Of total payable"
            />
            <LiquidWaveCard
              label="Outstanding balance"
              amount={loanTotals.balance / 100}
              currency
              percent={loanBalancePct}
              tone="indigo"
              hint="Of total payable"
            />
            <LiquidWaveCard
              label="Overdue amount"
              amount={loanTotals.overdue / 100}
              currency
              percent={loanOverduePct}
              tone="rose"
              hint={loanTotals.overdue > 0 ? "Requires follow-up" : "No overdue balance"}
            />
          </div>
        </section>
      ) : null}

      {can(user, "analytics.view") ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <TrendAreaChart
              title="Onboarding & registrations"
              subtitle="New records per month, last 12 months"
              badge={`${empMonthlyRows.length} new employees`}
              series={monthlySeries}
              primaryLabel="Employees"
              secondaryLabel="Registrations"
            />
          </div>
          <div className="lg:col-span-5">
            <LocationBarChart
              title="Headcount by location"
              subtitle="Employees in scope, largest first"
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

      <BirthdayWidget employees={birthdayEmployees} locations={locationList} />

      {glance.length ? (
        <Card>
          <CardHeader title="Records at a glance" description="Open any figure to see the records behind it" />
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-b-xl bg-slate-100 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
            {glance.map((card) => (
              <Link key={card.label} href={card.href} className="group bg-white px-4 py-3.5 transition-colors duration-fast hover:bg-slate-50">
                <p className="flex items-start gap-1.5 text-xs leading-snug text-slate-500">
                  <card.icon className="mt-px h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-brand-600" aria-hidden />
                  <span>{card.label}</span>
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
                  <AnimatedNumber value={card.value} />
                </p>
              </Link>
            ))}
          </div>
        </Card>
      ) : null}

      {can(user, "analytics.view") ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <DepartmentShareCard
            rows={byDepartment.map((row) => ({
              departmentId: row.departmentId,
              name: row.departmentId ? (deptMap.get(row.departmentId) ?? "Unknown") : "Unassigned",
              count: row._count._all,
            }))}
            maxCount={maxDept}
            canViewEmployees={can(user, "employees.view")}
            locationId={locationId || undefined}
          />

          <Card className="lg:col-span-5">
            <CardHeader
              title="Recent activity"
              description={canSeeAudit ? "Latest actions across the system" : "Headcount by location"}
              action={
                canSeeAudit ? (
                  <Link href="/dashboard/audit-logs" className="text-xs font-medium text-brand-700 hover:underline">
                    View all
                  </Link>
                ) : null
              }
            />
            {canSeeAudit ? (
              recentAuditLogs.length ? (
                <ol className="px-5 py-2">
                  {recentAuditLogs.map((log, idx) => (
                    <li key={log.id} className="relative flex gap-3 py-2.5">
                      {idx < recentAuditLogs.length - 1 ? (
                        <span aria-hidden className="absolute left-[11px] top-8 h-[calc(100%-1.5rem)] w-px bg-slate-200" />
                      ) : null}
                      <span className="relative mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-500">
                        <Activity className="h-3 w-3" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium capitalize text-slate-800">
                          {log.action.replace(/_/g, " ").toLowerCase()}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {log.actorName || "System"}{log.details ? ` · ${log.details}` : ""}
                        </p>
                      </div>
                      <time className="shrink-0 pt-0.5 text-2xs text-slate-400" dateTime={new Date(log.createdAt).toISOString()}>
                        {formatDateTime(log.createdAt)}
                      </time>
                    </li>
                  ))}
                </ol>
              ) : (
                <EmptyState icon={<Activity className="h-5 w-5" />} title="No activity yet" description="Actions taken in the system will be listed here." />
              )
            ) : byLocation.length ? (
              <ul className="divide-y divide-slate-100">
                {byLocation.map((row) => (
                  <li key={row.locationId ?? 0} className="flex items-center justify-between px-5 py-2.5 text-sm">
                    <span className="text-slate-700">{row.locationId ? locMap.get(row.locationId) : "Unassigned"}</span>
                    <span className="font-semibold tabular-nums text-slate-900"><AnimatedNumber value={row._count._all} /></span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No records yet" description="Employees will be counted here once they are added." />
            )}
          </Card>
        </div>
      ) : null}

      {can(user, "activity.view") ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {can(user, "employees.view") ? (
            <Card>
              <CardHeader
                title="Recently added employees"
                action={
                  <Link href="/dashboard/employees" className="text-xs font-medium text-brand-700 hover:underline">
                    View directory
                  </Link>
                }
              />
              {recentEmployees.length ? (
                <ul className="divide-y divide-slate-100">
                  {recentEmployees.map((employee) => (
                    <li key={employee.id}>
                      <Link href={`/dashboard/employees/${employee.id}`} className="flex items-center gap-3 px-5 py-3 transition-colors duration-fast hover:bg-slate-50">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-2xs font-semibold text-slate-600">
                          {initials(employee.fullName)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-800">{employee.fullName}</p>
                          <p className="truncate text-xs text-slate-500">
                            {employee.employeeCode} · {employee.department?.name ?? "No department"} · {employee.location?.name ?? "No location"}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <StatusBadge status={employee.statusCode} />
                          <p className="mt-1 text-2xs text-slate-400">{formatDate(employee.createdAt)}</p>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<Users className="h-5 w-5" />} title="No employees yet" description="Approved registrations will appear here." />
              )}
            </Card>
          ) : null}

          {can(user, "registrations.view") ? (
            <Card>
              <CardHeader
                title="Pending registrations"
                action={
                  <Link href="/dashboard/registrations?status=PENDING" className="text-xs font-medium text-brand-700 hover:underline">
                    Review all
                  </Link>
                }
              />
              {recentRegistrations.length ? (
                <ul className="divide-y divide-slate-100">
                  {recentRegistrations.map((reg) => (
                    <li key={reg.id}>
                      <Link href="/dashboard/registrations?status=PENDING" className="flex items-center gap-3 px-5 py-3 transition-colors duration-fast hover:bg-slate-50">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-amber-50 text-2xs font-semibold text-amber-800">
                          {initials(reg.fullName)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-800">{reg.fullName}</p>
                          <p className="truncate text-xs text-slate-500">{reg.referenceNo}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <StatusBadge status={reg.statusCode} />
                          <p className="mt-1 text-2xs text-slate-400">{formatDate(reg.createdAt)}</p>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<ClipboardList className="h-5 w-5" />} title="No pending registrations" description="New employee submissions will appear here for verification." />
              )}
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
