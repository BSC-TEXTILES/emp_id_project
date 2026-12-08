"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  ClipboardList,
  FileSpreadsheet,
  FolderOpen,
  History,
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
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ChangePasswordDialog } from "./change-password";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { useI18n } from "@/components/i18n/i18n-provider";
import { BrandLogo } from "@/components/brand/brand-logo";
import { RealtimeListener } from "@/components/realtime/realtime-listener";
import { SidebarSearch } from "./sidebar-search";

type NavItem = { labelKey: string; href: string; icon: React.ElementType; permission?: string; alternatePermission?: string };

const NAV: NavItem[] = [
  { labelKey: "nav.loanDocuments", href: "/dashboard/loan-documents", icon: FolderOpen, permission: "loan_documents.view", alternatePermission: "employee.self_service" },
  { labelKey: "nav.loans", href: "/dashboard/loans", icon: Landmark, permission: "loans.view", alternatePermission: "employee.self_service" },
  { labelKey: "nav.loanImport", href: "/dashboard/loans/import", icon: FileUp, permission: "loans.repay" },
  { labelKey: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard, permission: "dashboard.view" },
  { labelKey: "nav.registration", href: "/dashboard/registrations/new", icon: UserPlus, permission: "registrations.create" },
  { labelKey: "nav.pendingRegistrations", href: "/dashboard/registrations", icon: ClipboardList, permission: "registrations.view" },
  { labelKey: "nav.rejectedRecords", href: "/dashboard/rejected-records", icon: UserX, permission: "registrations.view" },
  { labelKey: "nav.employees", href: "/dashboard/employees", icon: Users, permission: "employees.view" },
  { labelKey: "nav.documents", href: "/dashboard/documents", icon: FolderOpen, permission: "documents.view" },
  { labelKey: "nav.pfEsi", href: "/dashboard/pf-esi", icon: FileText, permission: "pf_esi.view" },
  { labelKey: "nav.bankDetails", href: "/dashboard/bank-details", icon: Landmark, permission: "bank.view" },
  { labelKey: "nav.salaryDocumentation", href: "/dashboard/salary-documentation", icon: Receipt, permission: "salary_docs.view", alternatePermission: "employee.self_service" },
  { labelKey: "nav.jobApplications", href: "/dashboard/job-applications", icon: Briefcase, permission: "job_applications.view" },
  { labelKey: "nav.employeePortal", href: "/employee/portal", icon: UserCheck, permission: "employee.self_service" },
  { labelKey: "nav.scan", href: "/dashboard/scan", icon: ScanLine, permission: "scan.use" },
  { labelKey: "nav.qrCards", href: "/dashboard/qr-cards", icon: QrCode, permission: "qr.view" },
  { labelKey: "nav.reports", href: "/dashboard/reports", icon: FileSpreadsheet, permission: "exports.view" },
  { labelKey: "nav.org", href: "/dashboard/departments", icon: Network, permission: "masters.manage" },
  { labelKey: "nav.locations", href: "/dashboard/locations", icon: MapPin, permission: "masters.manage" },
  { labelKey: "nav.teams", href: "/dashboard/teams", icon: UsersRound, permission: "teams.view" },
  { labelKey: "nav.notifications", href: "/dashboard/notifications", icon: Bell, permission: "notifications.view" },
  { labelKey: "nav.users", href: "/dashboard/users", icon: ShieldCheck, permission: "users.manage" },
  { labelKey: "nav.roles", href: "/dashboard/roles", icon: KeySquare, permission: "roles.manage" },
  { labelKey: "nav.access", href: "/dashboard/access", icon: LayoutGrid, permission: "users.manage" },
  { labelKey: "nav.audit", href: "/dashboard/audit-logs", icon: History, permission: "audit.view" },
  { labelKey: "nav.errorTracking", href: "/dashboard/error-tracking", icon: Bug, permission: "error_tracking.view" },
  { labelKey: "nav.settings", href: "/dashboard/settings", icon: Settings, permission: "settings.manage" },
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

  function isActive(href: string) {
    if (href === "/dashboard") return pathname === "/dashboard";
    return pathname === href || pathname.startsWith(href + "/");
  }

  async function logout() {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "x-requested-with": "bsc-hrms" },
    }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  }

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
          const active = isActive(item.href);
          const label = t(item.labelKey);
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              title={isCollapsed ? label : undefined}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center rounded-lg py-2 text-sm font-medium transition-colors",
                isCollapsed ? "justify-center px-2" : "gap-3 px-3",
                active ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
              )}
            >
              <item.icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-brand-700" : "text-slate-400")} />
              {!isCollapsed ? <span className="truncate">{label}</span> : null}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-slate-200 px-3 py-3">
        {!isCollapsed ? (
          <>
            <p className="px-2 text-[11px] uppercase tracking-wide text-slate-400">{user.roleName}</p>
            <p className="truncate px-2 text-sm font-medium text-slate-700">{user.name}</p>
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

  return (
    <div className="min-h-screen bg-slate-50">
      <aside className={cn("fixed inset-y-0 left-0 z-30 hidden border-r border-slate-200 bg-white transition-all duration-200 lg:block", collapsed ? "w-[72px]" : "w-64")}>
        {renderSidebar(false)}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl">{renderSidebar(true)}</aside>
        </div>
      ) : null}

      <div className={cn("transition-all duration-200", collapsed ? "lg:pl-[72px]" : "lg:pl-64")}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <button
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="hidden text-sm text-slate-500 sm:block">
            <span className="font-medium text-slate-700">{t("header.employeeManagement")}</span>
            <span className="mx-2 text-slate-300">/</span>
            <span className="text-slate-500">{user.roleName}</span>
          </div>

          <div className="ml-auto flex items-center gap-2">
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

        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>

      <RealtimeListener />
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </div>
  );
}
