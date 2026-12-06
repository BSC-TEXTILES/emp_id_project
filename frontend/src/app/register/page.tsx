import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { getSettings } from "@bsc/backend/lib/settings";
import { getI18n } from "@bsc/backend/lib/i18n/server";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { BrandLogo } from "@/components/brand/brand-logo";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Employee Registration — BSC Textiles",
};

export default async function RegisterPage() {
  const [settings, { t }] = await Promise.all([
    getSettings(),
    getI18n(),
  ]);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="h-9 sm:h-11" priority />
            <div>
              <p className="text-sm font-semibold text-slate-900">{settings.companyName}</p>
              <p className="text-xs text-slate-500">{t("register.selfRegistration")}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" /> {t("register.hrLogin")}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <div className="rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 text-rose-600">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">Employee Self-Registration Locked</h1>
          <p className="mt-2 text-base font-medium text-rose-700">
            Given time is over. Connect to the admin.
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Public self-registration is currently closed for {settings.companyName}. Please contact your HR or system administrator for assistance.
          </p>
          <div className="mt-6">
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
            >
              <ArrowLeft className="h-4 w-4" /> Back to Login
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
