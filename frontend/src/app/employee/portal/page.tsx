import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { getSettings } from "@bsc/backend/lib/settings";
import { Metadata } from "next";
import { EmployeePortalView } from "@/components/portal/employee-portal-view";
import { BrandLogo } from "@/components/brand/brand-logo";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";

export const metadata: Metadata = {
  title: "Employee Document & Service Portal | BSC HRMS",
  description: "View and manage your employee profile, uploaded documents, statutory PF/ESI, bank passbook, and digital ID card.",
};

export const dynamic = "force-dynamic";

export default async function EmployeePortalPage() {
  await requirePageUser("employee.self_service");
  const settings = await getSettings();

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="h-9 sm:h-10" priority />
            <div>
              <p className="text-sm font-semibold text-slate-900">{settings.companyName}</p>
              <p className="text-xs text-slate-500">Employee Document & Service Portal</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ThemeSwitcher />
            <LanguageSwitcher />
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Dashboard
            </Link>
          </div>
        </div>
      </header>
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        <EmployeePortalView />
      </div>
    </div>
  );
}
