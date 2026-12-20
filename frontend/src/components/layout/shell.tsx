"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  AlarmClock,
  BarChart3,
  Bell,
  BellRing,
  Boxes,
  Briefcase,
  Bug,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  DoorOpen,
  Download,
  FileBarChart,
  FileInput,
  FileLock2,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderArchive,
  FolderOpen,
  Gauge,
  HandCoins,
  History,
  Home,
  IdCard,
  KeyRound,
  KeySquare,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  LogOut,
  Mail,
  MapPin,
  Menu,
  Network,
  PlusCircle,
  QrCode,
  Receipt,
  ScanLine,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  UserCheck,
  UserPlus,
  UserRound,
  UserX,
  Users,
  UsersRound,
  Utensils,
  Wallet,
  Workflow,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ChangePasswordDialog } from "./change-password";
import { CommandPalette, type PaletteItem } from "./command-palette";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { useI18n } from "@/components/i18n/i18n-provider";
import { BrandLogo } from "@/components/brand/brand-logo";
import { RealtimeListener } from "@/components/realtime/realtime-listener";

type NavGroup = "people" | "security" | "loans" | "lunch" | "documents" | "operations" | "organization" | "admin";
type NavItem = {
  labelKey: string;
  href: string;
  icon: React.ElementType;
  permission?: string;
  alternatePermission?: string;
  /** A second permission the page itself also enforces (e.g. a profile section). */
  alsoRequires?: string;
  group?: NavGroup;
};

const GROUP_ORDER: NavGroup[] = ["people", "security", "loans", "lunch", "documents", "operations", "organization", "admin"];

/** Open/closed state per section is remembered (existing keys kept so preferences carry over). */
const GROUP_STORAGE_KEYS: Record<NavGroup, string> = {
  people: "bsc_nav_idcard_open",
  security: "bsc_nav_security_open",
  loans: "bsc_nav_loans_open",
  lunch: "bsc_nav_lunch_open",
  documents: "bsc_nav_documents_open",
  operations: "bsc_nav_operations_open",
  organization: "bsc_nav_organization_open",
  admin: "bsc_nav_admin_open",
};

const GROUP_ICON: Record<NavGroup, React.ElementType> = {
  people: IdCard,
  security: ShieldCheck,
  loans: Wallet,
  lunch: Utensils,
  documents: FolderArchive,
  operations: Boxes,
  organization: Building2,
  admin: ShieldCheck,
};

const GROUP_LABEL_KEY: Record<NavGroup, string> = {
  people: "nav.groupPeople",
  security: "nav.groupSecurity",
  loans: "nav.loanManagement",
  lunch: "nav.lunchManagement",
  documents: "nav.groupDocuments",
  operations: "nav.groupOperations",
  organization: "nav.groupOrganization",
  admin: "nav.groupAdmin",
};


const NAV: NavItem[] = [
  { labelKey: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard, permission: "dashboard.view" },
  { labelKey: "nav.employees", href: "/dashboard/employees", icon: Users, permission: "employees.view", group: "people" },
  { labelKey: "nav.qrCards", href: "/dashboard/qr-cards", icon: IdCard, permission: "qr.view", group: "people" },
  { labelKey: "nav.attendanceDashboard", href: "/dashboard/attendance", icon: ClipboardList, permission: "attendance.view", group: "people" },
  { labelKey: "nav.employeeStatusManagement", href: "/dashboard/attendance/status", icon: UserCheck, permission: "attendance.status", alternatePermission: "employees.status", group: "people" },
  { labelKey: "nav.registration", href: "/dashboard/registrations/new", icon: UserPlus, permission: "registrations.create", group: "people" },
  { labelKey: "nav.pendingRegistrations", href: "/dashboard/registrations", icon: ClipboardList, permission: "registrations.view", group: "people" },
  { labelKey: "nav.rejectedRecords", href: "/dashboard/rejected-records", icon: UserX, permission: "registrations.view", group: "people" },
  { labelKey: "nav.myAttendance", href: "/dashboard/attendance/me", icon: CalendarClock, permission: "employee.self_service", group: "people" },
  { labelKey: "nav.idCardSettings", href: "/dashboard/settings/id-card", icon: Settings, permission: "settings.manage", alternatePermission: "masters.manage", group: "people" },
  { labelKey: "nav.lifecycle", href: "/dashboard/lifecycle", icon: Workflow, permission: "lifecycle.view", group: "people" },
  { labelKey: "nav.myCardStatus", href: "/dashboard/lifecycle/me", icon: Workflow, permission: "employee.self_service", group: "people" },
  { labelKey: "nav.employeePortal", href: "/employee/portal", icon: UserCheck, permission: "employee.self_service", group: "people" },
  { labelKey: "nav.attendanceScan", href: "/dashboard/attendance/scan", icon: QrCode, permission: "attendance.scan", alternatePermission: "security.scan", group: "security" },
  { labelKey: "nav.securityDashboard", href: "/dashboard/security", icon: ShieldCheck, permission: "security.view", alternatePermission: "attendance.view", group: "security" },
  { labelKey: "nav.employeeVerification", href: "/dashboard/security/verify", icon: ScanLine, permission: "security.view", alternatePermission: "security.scan", group: "security" },
  { labelKey: "nav.entryExitTracking", href: "/dashboard/security/entry-exit", icon: DoorOpen, permission: "security.view", alternatePermission: "attendance.view", group: "security" },
  { labelKey: "nav.scanHistory", href: "/dashboard/security/history", icon: History, permission: "security.view", alternatePermission: "attendance.view", group: "security" },
  { labelKey: "nav.loanDashboard", href: "/dashboard/loan-management", icon: Gauge, permission: "loan_recovery.view", group: "loans" },
  { labelKey: "nav.loanRecords", href: "/dashboard/loans", icon: Landmark, permission: "loans.view", alternatePermission: "employee.self_service", group: "loans" },
  { labelKey: "nav.loanRecovery", href: "/dashboard/loan-management/recovery", icon: HandCoins, permission: "loan_recovery.view", group: "loans" },
  { labelKey: "nav.loanMonthlyImport", href: "/dashboard/loan-management/import", icon: FileUp, permission: "loan_recovery.view", group: "loans" },
  { labelKey: "nav.loanDue", href: "/dashboard/loan-management/due", icon: CalendarClock, permission: "loan_recovery.view", group: "loans" },
  { labelKey: "nav.loanOverdue", href: "/dashboard/loan-management/overdue", icon: AlarmClock, permission: "loan_recovery.view", group: "loans" },
  { labelKey: "nav.loanReports", href: "/dashboard/loan-management/reports", icon: FileBarChart, permission: "loan_recovery.view", group: "loans" },
  { labelKey: "nav.loanNotifications", href: "/dashboard/loan-management/notifications", icon: BellRing, permission: "loan_notifications.view", group: "loans" },
  { labelKey: "nav.loanSettings", href: "/dashboard/loan-management/settings", icon: SlidersHorizontal, permission: "loan_recovery.view", group: "loans" },
  { labelKey: "nav.loanImport", href: "/dashboard/loans/import", icon: FileSpreadsheet, permission: "loans.repay", group: "loans" },
  { labelKey: "nav.loanDocuments", href: "/dashboard/loan-documents", icon: FolderOpen, permission: "loan_documents.view", alternatePermission: "employee.self_service", group: "loans" },
  { labelKey: "nav.lunchDashboard", href: "/dashboard/lunch-amount", icon: Gauge, permission: "lunch.view", group: "lunch" },
  { labelKey: "nav.lunchRecords", href: "/dashboard/lunch-amount/records", icon: ListChecks, permission: "lunch.view", group: "lunch" },
  { labelKey: "nav.lunchAdd", href: "/dashboard/lunch-amount/new", icon: PlusCircle, permission: "lunch.create", group: "lunch" },
  { labelKey: "nav.lunchImport", href: "/dashboard/lunch-amount/import", icon: Upload, permission: "lunch.import", group: "lunch" },
  { labelKey: "nav.lunchImportHistory", href: "/dashboard/lunch-amount/import/history", icon: History, permission: "lunch.view", group: "lunch" },
  { labelKey: "nav.lunchMonthlyReports", href: "/dashboard/lunch-amount/reports/monthly", icon: BarChart3, permission: "lunch.view", group: "lunch" },
  { labelKey: "nav.lunchLocationReports", href: "/dashboard/lunch-amount/reports/location", icon: MapPin, permission: "lunch.view", group: "lunch" },
  { labelKey: "nav.lunchEmployeeReports", href: "/dashboard/lunch-amount/reports/employee", icon: UserRound, permission: "lunch.view", group: "lunch" },
  { labelKey: "nav.lunchSettings", href: "/dashboard/lunch-amount/settings", icon: SlidersHorizontal, permission: "lunch.settings", group: "lunch" },
  { labelKey: "nav.lunchAudit", href: "/dashboard/lunch-amount/audit", icon: ClipboardList, permission: "lunch.settings", group: "lunch" },
  { labelKey: "nav.lunchExport", href: "/dashboard/lunch-amount/export", icon: Download, permission: "lunch.export", group: "lunch" },
  { labelKey: "nav.documents", href: "/dashboard/documents", icon: FolderOpen, permission: "documents.view", group: "documents" },
  { labelKey: "nav.secureDocuments", href: "/dashboard/secure-documents", icon: Share2, permission: "secure_docs.view", group: "documents" },
  { labelKey: "nav.myDocuments", href: "/dashboard/my-documents", icon: FileLock2, group: "documents" },
  { labelKey: "nav.pfEsi", href: "/dashboard/pf-esi", icon: FileText, permission: "pf_esi.view", group: "documents" },
  { labelKey: "nav.bankDetails", href: "/dashboard/bank-details", icon: Landmark, permission: "bank.view", alsoRequires: "employees.section.salary.view", group: "documents" },
  { labelKey: "nav.salaryDocumentation", href: "/dashboard/salary-documentation", icon: Receipt, permission: "salary_docs.view", alternatePermission: "employee.self_service", group: "documents" },
  { labelKey: "nav.masterImport", href: "/dashboard/master-import", icon: FileInput, permission: "master_import.view", group: "operations" },
  { labelKey: "nav.jobApplications", href: "/dashboard/job-applications", icon: Briefcase, permission: "job_applications.view", group: "operations" },
  { labelKey: "nav.reports", href: "/dashboard/reports", icon: FileSpreadsheet, permission: "exports.view", group: "operations" },
  { labelKey: "nav.notifications", href: "/dashboard/notifications", icon: Bell, permission: "notifications.view", group: "operations" },
  { labelKey: "nav.org", href: "/dashboard/departments", icon: Network, permission: "masters.manage", group: "organization" },
  { labelKey: "nav.locations", href: "/dashboard/locations", icon: MapPin, permission: "masters.manage", group: "organization" },
  { labelKey: "nav.teams", href: "/dashboard/teams", icon: UsersRound, permission: "teams.view", group: "organization" },
  { labelKey: "nav.users", href: "/dashboard/users", icon: ShieldCheck, permission: "users.manage", group: "admin" },
  { labelKey: "nav.roles", href: "/dashboard/roles", icon: KeySquare, permission: "roles.manage", group: "admin" },
  { labelKey: "nav.access", href: "/dashboard/access", icon: LayoutGrid, permission: "users.manage", group: "admin" },
  { labelKey: "nav.auditTrail", href: "/dashboard/audit", icon: ShieldCheck, permission: "audit_trail.view", group: "admin" },
  { labelKey: "nav.audit", href: "/dashboard/audit-logs", icon: History, permission: "audit.view", group: "admin" },
  { labelKey: "nav.errorTracking", href: "/dashboard/error-tracking", icon: Bug, permission: "error_tracking.view", group: "admin" },
  { labelKey: "nav.emailCenter", href: "/dashboard/email", icon: Mail, permission: "email.view", group: "admin" },
  { labelKey: "nav.settings", href: "/dashboard/settings", icon: Settings, permission: "settings.manage", group: "admin" },
];

const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

function readGroupState(): Record<NavGroup, boolean> {
  const out = Object.fromEntries(GROUP_ORDER.map((g) => [g, true])) as Record<NavGroup, boolean>;
  try {
    for (const g of GROUP_ORDER) out[g] = localStorage.getItem(GROUP_STORAGE_KEYS[g]) !== "false";
  } catch {
    // storage unavailable: everything open
  }
  return out;
}

export function Shell({
  user,
  unreadCount,
  companyName,
  children,
}: {
  user: { name: string; email: string; roleName: string; permissions: string[] };
  unreadCount: number;
  companyName: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState<Record<NavGroup, boolean>>(() => Object.fromEntries(GROUP_ORDER.map((g) => [g, true])) as Record<NavGroup, boolean>);

  useEffect(() => {
    try {
      if (localStorage.getItem("bsc_sidebar_collapsed") === "true") setCollapsed(true);
    } catch {
      // ignore storage errors
    }
    setGroupOpen(readGroupState());
  }, []);

  // A navigation closes the mobile drawer.
  useEffect(() => setMobileOpen(false), [pathname]);

  // Ctrl/⌘ K or "/" opens search from anywhere (not while typing in a field).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSearchOpen((o) => !o);
      } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("bsc_sidebar_collapsed", String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  function toggleGroup(group: NavGroup) {
    setGroupOpen((prev) => {
      const next = !prev[group];
      try {
        localStorage.setItem(GROUP_STORAGE_KEYS[group], String(next));
      } catch {
        // ignore storage errors
      }
      return { ...prev, [group]: next };
    });
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST", headers: { "x-requested-with": "bsc-hrms" } }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  }

  const items = useMemo(
    () =>
      NAV.filter(
        (item) =>
          (!item.permission || user.permissions.includes(item.permission) || (!!item.alternatePermission && user.permissions.includes(item.alternatePermission))) &&
          (!item.alsoRequires || user.permissions.includes(item.alsoRequires)),
      ),
    [user.permissions],
  );

  // The most specific matching link is active (e.g. /dashboard/loans/import, not /dashboard/loans too).
  const activeHref = items
    .map((item) => item.href)
    .filter((href) => (href === "/dashboard" ? pathname === "/dashboard" : pathname === href || pathname.startsWith(href + "/")))
    .sort((a, b) => b.length - a.length)[0];
  const activeItem = items.find((i) => i.href === activeHref);

  const ungrouped = items.filter((i) => !i.group);
  const sections = GROUP_ORDER.map((g) => ({ group: g, items: items.filter((i) => i.group === g) })).filter((s) => s.items.length);

  const paletteItems: PaletteItem[] = useMemo(
    () => items.map((i) => ({ href: i.href, label: t(i.labelKey), group: i.group ? t(GROUP_LABEL_KEY[i.group]) : t("header.employeeManagement"), icon: i.icon })),
    [items, t],
  );

  // Breadcrumb: section › page › (detail when deeper than the nav entry).
  const crumbs: { label: string; href?: string }[] = [];
  if (activeItem?.group) crumbs.push({ label: t(GROUP_LABEL_KEY[activeItem.group]) });
  if (activeItem && activeItem.href !== "/dashboard") crumbs.push({ label: t(activeItem.labelKey), href: activeItem.href });
  if (activeItem && pathname !== activeItem.href && activeItem.href !== "/dashboard") crumbs.push({ label: "Details" });
  if (!activeItem && pathname !== "/dashboard") crumbs.push({ label: t("header.employeeManagement") });

  const navLink = (item: NavItem, isCollapsed: boolean) => {
    const active = item.href === activeHref;
    const label = t(item.labelKey);
    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch={false}
        title={isCollapsed ? label : undefined}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative flex items-center rounded-lg text-[0.8125rem] transition-colors duration-fast",
          isCollapsed ? "mx-auto h-9 w-9 justify-center" : "h-8 gap-2.5 pl-2.5 pr-2",
          active ? "bg-brand-50 font-medium text-brand-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
        )}
      >
        {active && !isCollapsed ? <span className="absolute -left-3 top-1.5 h-5 w-[3px] rounded-r-full bg-brand-600" aria-hidden /> : null}
        <item.icon className={cn("h-4 w-4 shrink-0", active ? "text-brand-700" : "text-slate-400 group-hover:text-slate-600")} aria-hidden />
        {!isCollapsed ? <span className="truncate">{label}</span> : <span className="sr-only">{label}</span>}
      </Link>
    );
  };

  const sidebar = (isMobile: boolean) => {
    const isCollapsed = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col">
        <div className={cn("flex h-14 shrink-0 items-center border-b border-slate-200", isCollapsed ? "justify-center px-2" : "gap-2.5 px-4")}>
          <BrandLogo className={cn("shrink-0", isCollapsed ? "h-7" : "h-8")} priority />
          {!isCollapsed ? (
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[0.8125rem] font-semibold text-slate-900">{companyName}</p>
              <p className="text-2xs font-medium uppercase tracking-[0.08em] text-slate-500">HRMS</p>
            </div>
          ) : null}
          {isMobile ? (
            <DialogPrimitive.Close className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close navigation">
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          ) : null}
        </div>

        <nav className={cn("flex-1 overflow-y-auto overscroll-contain py-3", isCollapsed ? "px-2" : "px-3")} aria-label="Main navigation">
          <div className="space-y-0.5">{ungrouped.map((item) => navLink(item, isCollapsed))}</div>
          {sections.map(({ group, items: groupItems }) => {
            const open = groupOpen[group] || groupItems.some((i) => i.href === activeHref) || isCollapsed;
            const label = t(GROUP_LABEL_KEY[group]);
            const GroupIcon = GROUP_ICON[group];
            return (
              <div key={group} className="mt-4">
                {isCollapsed ? (
                  <div className="mx-auto mb-2 h-px w-6 bg-slate-200" title={label} aria-hidden />
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group)}
                    aria-expanded={open}
                    className="group mb-1 flex w-full items-center gap-2 rounded-md px-2.5 py-1 text-left"
                  >
                    <GroupIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                    <span className="flex-1 truncate text-2xs font-semibold uppercase tracking-[0.08em] text-slate-500 group-hover:text-slate-800">{label}</span>
                    <ChevronDown className={cn("h-3.5 w-3.5 text-slate-400 transition-transform duration-base ease-out", !open && "-rotate-90")} aria-hidden />
                  </button>
                )}
                <div className={cn("grid transition-[grid-template-rows,opacity] duration-base ease-out", open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                  <div className="min-h-0 space-y-0.5 overflow-hidden">{groupItems.map((item) => navLink(item, isCollapsed))}</div>
                </div>
              </div>
            );
          })}
        </nav>

        {!isMobile ? (
          <div className="shrink-0 border-t border-slate-200 p-2">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className={cn("flex h-8 w-full items-center gap-2 rounded-lg text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800", isCollapsed ? "justify-center" : "px-2.5")}
            >
              {isCollapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
              {!isCollapsed ? "Collapse" : null}
            </button>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-canvas">
      <a href="#main" className="sr-only z-50 rounded-md bg-white px-3 py-2 text-sm font-medium shadow-raised focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Skip to content
      </a>

      <aside
        className={cn(
          "vision-sidebar fixed inset-y-0 left-0 z-30 hidden border-r border-slate-200 bg-white transition-[width] duration-slow ease-out lg:block",
          collapsed ? "w-[68px]" : "w-[264px]",
        )}
      >
        {sidebar(false)}
      </aside>

      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-overlay/45 data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out lg:hidden" />
          <DialogPrimitive.Content className="vision-sidebar fixed inset-y-0 left-0 z-50 w-[min(19rem,86vw)] bg-white shadow-overlay data-[state=open]:animate-drawer-in data-[state=closed]:animate-fade-out lg:hidden">
            <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">Main navigation</DialogPrimitive.Description>
            {sidebar(true)}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className={cn("min-w-0 transition-[padding] duration-slow ease-out", collapsed ? "lg:pl-[68px]" : "lg:pl-[264px]")}>
        <header className="vision-topbar sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-slate-200 bg-white/90 px-3 backdrop-blur-md supports-[backdrop-filter]:bg-white/75 sm:gap-3 sm:px-5 lg:px-6">
          <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu className="h-5 w-5" />
          </button>

          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[0.8125rem] md:flex">
            <Link href="/dashboard" prefetch={false} className="rounded p-0.5 text-slate-400 transition-colors hover:text-slate-700" aria-label={t("nav.dashboard")}>
              <Home className="h-4 w-4" />
            </Link>
            {crumbs.map((c, i) => (
              <span key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" aria-hidden />
                {c.href && i < crumbs.length - 1 ? (
                  <Link href={c.href} prefetch={false} className="truncate text-slate-500 transition-colors hover:text-slate-900">
                    {c.label}
                  </Link>
                ) : (
                  <span className={cn("truncate", i === crumbs.length - 1 ? "font-medium text-slate-900" : "text-slate-500")} aria-current={i === crumbs.length - 1 ? "page" : undefined}>
                    {c.label}
                  </span>
                )}
              </span>
            ))}
          </nav>
          <p className="truncate text-sm font-semibold text-slate-900 md:hidden">{activeItem ? t(activeItem.labelKey) : companyName}</p>

          <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="group flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 text-sm text-slate-500 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-700 sm:w-56 lg:w-72"
              aria-label={t("header.searchHint")}
              aria-keyshortcuts="Control+K Meta+K"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="hidden flex-1 truncate text-left sm:block">{t("header.searchHint")}</span>
              <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 font-sans text-2xs font-medium text-slate-500 lg:block">Ctrl K</kbd>
            </button>
            <ThemeSwitcher />
            <LanguageSwitcher />
            {user.permissions.includes("notifications.view") ? (
              <Link href="/dashboard/notifications" prefetch={false} className="relative rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800" aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}>
                <Bell className="h-[18px] w-[18px]" />
                {unreadCount > 0 ? (
                  <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-white">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                ) : null}
              </Link>
            ) : null}

            <DropdownMenu.Root>
              <DropdownMenu.Trigger className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-1.5 text-left transition-colors hover:bg-slate-100 data-[state=open]:bg-slate-100" aria-label="Account menu">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white">{initials(user.name)}</span>
                <span className="hidden leading-tight xl:block">
                  <span className="block max-w-[10rem] truncate text-[0.8125rem] font-medium text-slate-900">{user.name}</span>
                  <span className="block max-w-[10rem] truncate text-2xs text-slate-500">{user.roleName}</span>
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 xl:block" />
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content align="end" sideOffset={6} className="z-50 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-overlay data-[state=open]:animate-menu-in">
                  <div className="flex items-center gap-3 px-2.5 py-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white">{initials(user.name)}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
                      <p className="truncate text-xs text-slate-500">{user.email}</p>
                      <p className="mt-0.5 truncate text-2xs font-medium uppercase tracking-[0.06em] text-slate-500">{user.roleName}</p>
                    </div>
                  </div>
                  <DropdownMenu.Separator className="my-1 h-px bg-slate-100" />
                  <DropdownMenu.Item
                    onSelect={() => setPasswordOpen(true)}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-700 outline-none data-[highlighted]:bg-slate-100 data-[highlighted]:text-slate-900"
                  >
                    <KeyRound className="h-4 w-4 text-slate-400" /> {t("action.changePassword")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={logout}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-red-600 outline-none data-[highlighted]:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" /> {t("action.signOut")}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </header>

        <main id="main" className="w-full min-w-0 max-w-none px-4 py-5 sm:px-5 lg:px-6 lg:py-6">
          <div key={pathname} className="page-enter">
            {children}
          </div>
        </main>
      </div>

      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} pages={paletteItems} canSearchEmployees={user.permissions.includes("employees.view")} />
      <RealtimeListener />
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </div>
  );
}
