import Link from "next/link";
import { ArrowLeft, Clock, Lock, ShieldCheck } from "lucide-react";
import { getRegistrationOptions, type RegistrationOptions } from "@bsc/backend/lib/masters";
import { getSettings, isPublicRegistrationLocked } from "@bsc/backend/lib/settings";
import { getI18n } from "@bsc/backend/lib/i18n/server";
import { RegistrationForm } from "@/components/registration/registration-form";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { BrandLogo } from "@/components/brand/brand-logo";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Employee Registration — BSC Textiles",
};

const EMPTY_OPTIONS: RegistrationOptions = {
  departments: [],
  sections: [],
  subsections: [],
  floors: [],
  designations: [],
  locations: [],
  employmentTypes: [],
  reportingManagers: [],
};

export default async function RegisterPage() {
  let dbUnavailable = false;
  const [options, settings, { t }] = await Promise.all([
    getRegistrationOptions().catch(() => {
      dbUnavailable = true;
      return EMPTY_OPTIONS;
    }),
    getSettings(),
    getI18n(),
  ]);

  const isLocked = isPublicRegistrationLocked(settings);
  const deadlineFormatted = settings.publicRegistrationDeadline
    ? new Date(`${settings.publicRegistrationDeadline}:00+05:30`).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;

  return (
    <div className="min-h-screen bg-canvas">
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
            <ThemeSwitcher />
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

      {isLocked ? (
        <main className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
          <div className="rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 text-rose-600">
              <Lock className="h-7 w-7" />
            </div>
            <h1 className="mt-4 text-xl font-bold text-slate-900">Employee Self-Registration Locked</h1>
            <p className="mt-2 text-base font-medium text-rose-700">
              {settings.publicRegistrationLockMessage || "Given time is over. Connect to the admin."}
            </p>
            {deadlineFormatted ? (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                <Clock className="h-3.5 w-3.5" /> Last Date &amp; Time: {deadlineFormatted}
              </p>
            ) : null}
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
      ) : (
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
          <div className="mb-6">
            <h1 className="page-title">{t("register.title")}</h1>
            <p className="page-subtitle">{t("register.subtitle")}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs text-brand-800">
                <ShieldCheck className="h-4 w-4" />
                {t("register.note")} {settings.companyName}
              </div>
              {deadlineFormatted ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                  <Clock className="h-3.5 w-3.5" /> Last Date &amp; Time to Register: {deadlineFormatted}
                </div>
              ) : null}
            </div>
          </div>

          {dbUnavailable ? (
            <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Registration options could not be loaded because the database is temporarily unavailable. Please try again shortly or contact the administrator.
            </div>
          ) : null}

          <RegistrationForm options={options} mode="public" />
        </main>
      )}
    </div>
  );
}
