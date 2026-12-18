"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  FileLock2,
  Share2,
  FileInput,
  Mail,
  ClipboardList,
  FileSpreadsheet,
  FolderOpen,
  History,
  Workflow,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Network,
  QrCode,
  ScanLine,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
  X,
  KeyRound,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Briefcase,
  Landmark,
  FileText,
  UserCheck,
  UsersRound,
  KeySquare,
  LayoutGrid,
  UserX,
  FileUp,
  Receipt,
  Bug,
  Gauge,
  HandCoins,
  CalendarClock,
  AlarmClock,
  FileBarChart,
  BellRing,
  SlidersHorizontal,
  Wallet,
  IdCard,
  Utensils,
  ListChecks,
  PlusCircle,
  Upload,
  BarChart3,
  UserRound,
  Download,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ChangePasswordDialog } from "./change-password";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { useI18n } from "@/components/i18n/i18n-provider";
import { BrandLogo } from "@/components/brand/brand-logo";
import { RealtimeListener } from "@/components/realtime/realtime-listener";
import { SidebarSearch } from "./sidebar-search";

type NavGroup = "loans" | "lunch" | "idcard" | "admin";
type NavItem = { labelKey: string; href: string; icon: React.ElementType; permission?: string; alternatePermission?: string; group?: NavGroup };

const GROUP_STORAGE_KEYS: Record<NavGroup, string> = {
  loans: "bsc_nav_loans_open",
  lunch: "bsc_nav_lunch_open",
  idcard: "bsc_nav_idcard_open",
  admin: "bsc_nav_admin_open",
};

const NAV: NavItem[] = [
  { labelKey: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard, permission: "dashboard.view" },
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
  { labelKey: "nav.lunchExport", href: "/dashboard/lunch-amount/export", icon: Download, permission: "lunch.export", group: "lunch" },
  { labelKey: "nav.registration", href: "/dashboard/registrations/new", icon: UserPlus, permission: "registrations.create", group: "idcard" },
  { labelKey: "nav.pendingRegistrations", href: "/dashboard/registrations", icon: ClipboardList, permission: "registrations.view", group: "idcard" },
  { labelKey: "nav.rejectedRecords", href: "/dashboard/rejected-records", icon: UserX, permission: "registrations.view", group: "idcard" },
  { labelKey: "nav.employees", href: "/dashboard/employees", icon: Users, permission: "employees.view", group: "idcard" },
  { labelKey: "nav.qrCards", href: "/dashboard/qr-cards", icon: QrCode, permission: "qr.view", group: "idcard" },
  { labelKey: "nav.idCardSettings", href: "/dashboard/settings/id-card", icon: IdCard, permission: "settings.manage", alternatePermission: "masters.manage", group: "idcard" },
  { labelKey: "nav.lifecycle", href: "/dashboard/lifecycle", icon: Workflow, permission: "lifecycle.view", group: "idcard" },
  { labelKey: "nav.myCardStatus", href: "/dashboard/lifecycle/me", icon: Workflow, permission: "employee.self_service", group: "idcard" },
  { labelKey: "nav.documents", href: "/dashboard/documents", icon: FolderOpen, permission: "documents.view" },
  { labelKey: "nav.secureDocuments", href: "/dashboard/secure-documents", icon: Share2, permission: "secure_docs.view" },
  { labelKey: "nav.myDocuments", href: "/dashboard/my-documents", icon: FileLock2 },
  { labelKey: "nav.masterImport", href: "/dashboard/master-import", icon: FileInput, permission: "master_import.view" },
  { labelKey: "nav.pfEsi", href: "/dashboard/pf-esi", icon: FileText, permission: "pf_esi.view" },
  { labelKey: "nav.bankDetails", href: "/dashboard/bank-details", icon: Landmark, permission: "bank.view" },
  { labelKey: "nav.salaryDocumentation", href: "/dashboard/salary-documentation", icon: Receipt, permission: "salary_docs.view", alternatePermission: "employee.self_service" },
  { labelKey: "nav.jobApplications", href: "/dashboard/job-applications", icon: Briefcase, permission: "job_applications.view" },
  { labelKey: "nav.employeePortal", href: "/employee/portal", icon: UserCheck, permission: "employee.self_service" },
  { labelKey: "nav.scan", href: "/dashboard/scan", icon: ScanLine, permission: "scan.use" },
  { labelKey: "nav.reports", href: "/dashboard/reports", icon: FileSpreadsheet, permission: "exports.view" },
  { labelKey: "nav.org", href: "/dashboard/departments", icon: Network, permission: "masters.manage" },
  { labelKey: "nav.locations", href: "/dashboard/locations", icon: MapPin, permission: "masters.manage" },
  { labelKey: "nav.teams", href: "/dashboard/teams", icon: UsersRound, permission: "teams.view" },
  { labelKey: "nav.notifications", href: "/dashboard/notifications", icon: Bell, permission: "notifications.view" },
  { labelKey: "nav.users", href: "/dashboard/users", icon: ShieldCheck, permission: "users.manage", group: "admin" },
  { labelKey: "nav.roles", href: "/dashboard/roles", icon: KeySquare, permission: "roles.manage", group: "admin" },
  { labelKey: "nav.access", href: "/dashboard/access", icon: LayoutGrid, permission: "users.manage", group: "admin" },
  { labelKey: "nav.auditTrail", href: "/dashboard/audit", icon: ShieldCheck, permission: "audit_trail.view", group: "admin" },
  { labelKey: "nav.audit", href: "/dashboard/audit-logs", icon: History, permission: "audit.view", group: "admin" },
  { labelKey: "nav.errorTracking", href: "/dashboard/error-tracking", icon: Bug, permission: "error_tracking.view", group: "admin" },
  { labelKey: "nav.emailCenter", href: "/dashboard/email", icon: Mail, permission: "email.view", group: "admin" },
  { labelKey: "nav.settings", href: "/dashboard/settings", icon: Settings, permission: "settings.manage", group: "admin" },
];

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
  const [menuOpen, setMenuOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("bsc_sidebar_collapsed") === "true") {
        setCollapsed(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("bsc_sidebar_collapsed", String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  const items = NAV.filter((item) => !item.permission || user.permissions.includes(item.permission) || (!!item.alternatePermission && user.permissions.includes(item.alternatePermission)));

  // The most specific matching link is active (e.g. /dashboard/loans/import, not /dashboard/loans too).
  const activeHref = items
    .map((item) => item.href)
    .filter((href) => (href === "/dashboard" ? pathname === "/dashboard" : pathname === href || pathname.startsWith(href + "/")))
    .sort((a, b) => b.length - a.length)[0];

  function isActive(href: string) {
    return href === activeHref;
  }

  const [groupOpen, setGroupOpen] = useState<Record<NavGroup, boolean>>({
    loans: true,
    lunch: true,
    idcard: true,
    admin: true,
  });
  useEffect(() => {
    try {
      setGroupOpen({
        loans: localStorage.getItem(GROUP_STORAGE_KEYS.loans) !== "false",
        lunch: localStorage.getItem(GROUP_STORAGE_KEYS.lunch) !== "false",
        idcard: localStorage.getItem(GROUP_STORAGE_KEYS.idcard) !== "false",
        admin: localStorage.getItem(GROUP_STORAGE_KEYS.admin) !== "false",
      });
    } catch {
      // ignore storage errors
    }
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

  const GROUP_META: Record<NavGroup, { label: string; icon: React.ElementType }> = {
    loans: { label: t("nav.loanManagement"), icon: Wallet },
    lunch: { label: t("nav.lunchManagement"), icon: Utensils },
    idcard: { label: "Employee ID Card", icon: IdCard },
    admin: { label: "Administration", icon: ShieldCheck },
  };

  async function logout() {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "x-requested-with": "bsc-hrms" },
    }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  }

  const renderLink = (item: NavItem, isCollapsed: boolean) => {
    const active = isActive(item.href);
    const label = t(item.labelKey);
    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch={false}
        title={isCollapsed ? label : undefined}
        aria-current={active ? "page" : undefined}
        onClick={() => setMobileOpen(false)}
        className={cn(
          "group flex items-center rounded-lg py-2 text-sm font-medium transition-colors",
          isCollapsed ? "justify-center px-2" : "gap-2.5 px-3",
          active
            ? "bg-brand-50 text-brand-800"
            : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
        )}
      >
        <item.icon
          className={cn(
            "h-[17px] w-[17px] shrink-0 transition-colors",
            active ? "text-brand-700" : "text-slate-400 group-hover:text-slate-600",
          )}
        />
        {!isCollapsed ? <span className="truncate">{label}</span> : null}
      </Link>
    );
  };

  const renderSidebar = (isMobile = false) => {
    const isCollapsed = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col">
        <div className={cn("flex h-16 items-center border-b border-slate-200", isCollapsed ? "justify-center px-2" : "gap-2.5 px-4")}>
          <BrandLogo className="h-9 shrink-0" priority />
          {!isCollapsed ? (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">{companyName}</p>
              <p className="text-[11px] uppercase tracking-wide text-slate-400">HRMS</p>
            </div>
          ) : null}
          {!isMobile ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:inline-flex"
            >
              {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          ) : null}
          <button
            className="ml-auto rounded p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <SidebarSearch
          collapsed={isCollapsed}
          navItems={items.map((item) => ({ href: item.href, label: t(item.labelKey), icon: item.icon }))}
          onExpandRequest={() => {
            setCollapsed(false);
            try {
              localStorage.setItem("bsc_sidebar_collapsed", "false");
            } catch {
              // ignore
            }
          }}
          onNavigate={() => setMobileOpen(false)}
        />

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
          {items.map((item) => {
            if (item.group) {
              const g = item.group;
              const gItems = items.filter((entry) => entry.group === g);
              if (item !== gItems[0]) return null;
              const gActive = gItems.some((entry) => isActive(entry.href));
              const open = groupOpen[g] || gActive || isCollapsed;
              const meta = GROUP_META[g];
              const GroupIcon = meta.icon;
              return (
                <div key={`group-${g}`} className="py-0.5">
                  {!isCollapsed ? (
                    <button
                      type="button"
                      onClick={() => toggleGroup(g)}
                      aria-expanded={open}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors",
                        gActive ? "text-brand-800" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                      )}
                    >
                      <GroupIcon className={cn("h-[18px] w-[18px] shrink-0", gActive ? "text-brand-700" : "text-slate-400")} />
                      <span className="flex-1 truncate">{meta.label}</span>
                      <ChevronDown className={cn("h-4 w-4 text-slate-400 transition-transform", open ? "rotate-0" : "-rotate-90")} />
                    </button>
                  ) : (
                    <div className="mx-auto my-1 h-px w-8 bg-slate-200" aria-hidden />
                  )}
                  {open ? (
                    <div className={cn("space-y-0.5", !isCollapsed && "ml-3 border-l border-slate-200 pl-2")}>
                      {gItems.map((gItem) => renderLink(gItem, isCollapsed))}
                    </div>
                  ) : null}
                  {isCollapsed ? <div className="mx-auto my-1 h-px w-8 bg-slate-200" aria-hidden /> : null}
                </div>
              );
            }
            return renderLink(item, isCollapsed);
          })}
        </nav>
        <div className="border-t border-slate-200 px-3 py-3 space-y-2.5">
          {!isCollapsed ? (
            <>
              {user.permissions.includes("error_tracking.view") || user.permissions.includes("settings.manage") ? (
                <Link
                  href={user.permissions.includes("error_tracking.view") ? "/dashboard/error-tracking" : "/dashboard/settings"}
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-left transition-colors hover:border-brand-300 hover:bg-slate-50"
                >
                  <p className="text-xs font-semibold text-slate-800">System Health &amp; Settings</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Diagnostics &amp; configuration</p>
                </Link>
              ) : null}
              <div>
                <p className="px-2 text-[11px] uppercase tracking-wide text-slate-400">{user.roleName}</p>
                <p className="truncate px-2 text-sm font-medium text-slate-700">{user.name}</p>
              </div>
            </>
          ) : (
            <div
              title={`${user.name} (${user.roleName})`}
              className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800"
            >
              {user.name.split(" ").map((p) => p[0]).slice(0, 2).join("")}
            </div>
          )}
        </div>
      </div>
    );
  };

  const activeNav = items.find((item) => isActive(item.href));
  const currentTitle = activeNav ? t(activeNav.labelKey) : t("nav.dashboard");

  return (
    <div className="min-h-screen bg-canvas">
      <aside className={cn("vision-sidebar fixed inset-y-0 left-0 z-30 hidden border-r border-slate-200 bg-white transition-all duration-200 lg:block", collapsed ? "w-[72px]" : "w-[268px]")}>
        {renderSidebar(false)}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-overlay/50" onClick={() => setMobileOpen(false)} />
          <aside className="vision-sidebar absolute inset-y-0 left-0 w-72 bg-white shadow-xl">{renderSidebar(true)}</aside>
        </div>
      ) : null}

      <div className={cn("min-w-0 transition-all duration-200", collapsed ? "lg:pl-[72px]" : "lg:pl-[268px]")}>
        <header className="vision-topbar sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-5 lg:px-6">
          <button
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="hidden sm:block">
            <div className="flex items-center text-xs text-slate-500">
              <span>{t("header.employeeManagement")}</span>
              <span className="mx-1.5 text-slate-400" aria-hidden>/</span>
              <span className="font-medium text-slate-700">{currentTitle}</span>
            </div>
            <p className="text-sm font-semibold leading-tight text-slate-900">{currentTitle}</p>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <ThemeSwitcher />
            <LanguageSwitcher />
            {user.permissions.includes("notifications.view") ? (
              <Link
                href="/dashboard/notifications"
                prefetch={false}
                className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="Notifications"
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                ) : null}
              </Link>
            ) : null}

            <div className="relative">
              <button
                onClick={() => setMenuOpen((v) => !v)}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800">
                  {user.name
                    .split(" ")
                    .map((p) => p[0])
                    .slice(0, 2)
                    .join("")}
                </span>
                <span className="hidden sm:block">
                  <span className="block text-xs font-semibold text-slate-800">{user.name}</span>
                  <span className="block text-[11px] text-slate-500">{user.roleName}</span>
                </span>
                <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
              </button>

              {menuOpen ? (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 z-20 mt-2 w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                    <div className="border-b border-slate-100 px-3 py-2">
                      <p className="truncate text-sm font-medium text-slate-800">{user.name}</p>
                      <p className="truncate text-xs text-slate-500">{user.email}</p>
                    </div>
                    <button
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-600 hover:bg-slate-50"
                      onClick={() => {
                        setMenuOpen(false);
                        setPasswordOpen(true);
                      }}
                    >
                      <KeyRound className="h-4 w-4" /> {t("action.changePassword")}
                    </button>
                    <button
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50"
                      onClick={logout}
                    >
                      <LogOut className="h-4 w-4" /> {t("action.signOut")}
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </header>

        <main className="w-full min-w-0 max-w-none px-4 py-5 sm:px-5 lg:px-6 lg:py-6">{children}</main>
      </div>

      <RealtimeListener />
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </div>
  );
}
