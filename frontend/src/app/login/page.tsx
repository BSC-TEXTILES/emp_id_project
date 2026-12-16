import { Suspense } from "react";
import { redirect } from "next/navigation";
import { verifyPassword as verify } from "@bsc/backend/lib/security/password";
import { BadgeCheck, FileText, QrCode, ShieldCheck } from "lucide-react";
import { getSessionUser } from "@bsc/backend/lib/auth";
import { landingPathFor } from "@bsc/backend/lib/landing";
import { db } from "@bsc/backend/lib/db";
import { getSettings } from "@bsc/backend/lib/settings";
import { LoginForm, type DemoAccount } from "@/components/auth/login-form";
import { getI18n } from "@bsc/backend/lib/i18n/server";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { BrandLogo } from "@/components/brand/brand-logo";

export const dynamic = "force-dynamic";

/**
 * Returns only the demo accounts whose displayed password currently works, and
 * nothing at all unless SHOW_DEMO_LOGIN=true.
 */
async function verifiedDemoAccounts(accounts: DemoAccount[]): Promise<DemoAccount[]> {
  if (process.env.SHOW_DEMO_LOGIN !== "true") return [];
  const checked = await Promise.all(
    accounts.map(async (account) => {
      if (!account.password) return null;
      try {
        const user = await db.user.findFirst({
          where: { email: account.email },
          select: { passwordHash: true, status: true },
        });
        if (!user || user.status !== "ACTIVE") return null;
        const matches = await verify(user.passwordHash, account.password).catch(() => false);
        return matches ? account : null;
      } catch {
        return null;
      }
    }),
  );
  return checked.filter((account): account is DemoAccount => account !== null);
}

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) redirect(landingPathFor(user));
  const [settings, { t }] = await Promise.all([getSettings(), getI18n()]);

  // The panel is opt-in (SHOW_DEMO_LOGIN=true) and every password is checked
  // against the stored hash before it is rendered, so it can never advertise a
  // password that would fail with 401 (for example after a production seed
  // generated its own password instead of using SEED_ADMIN_PASSWORD).
  const candidates: DemoAccount[] = [
    {
      role: t("login.roleSuperAdmin"),
      access: t("login.demoSuperAdminAccess"),
      email: process.env.SEED_ADMIN_EMAIL ?? "admin@bsctextiles.com",
      password: process.env.SEED_ADMIN_PASSWORD ?? "",
    },
    {
      role: t("login.roleHrAdmin"),
      access: t("login.demoHrAdminAccess"),
      email: process.env.SEED_HR_EMAIL ?? "hr@bsctextiles.com",
      password: process.env.SEED_HR_PASSWORD ?? "",
    },
  ];
  const demoAccounts = await verifiedDemoAccounts(candidates);

  return (
    <main className="relative flex min-h-screen flex-col lg:flex-row">
      <section className="relative flex flex-col justify-between overflow-hidden bg-gradient-to-br from-brand-900 via-brand-800 to-brand-950 px-8 py-10 text-white lg:w-[46%] lg:px-14 lg:py-14">
        <div>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-raw-white px-3 py-2 shadow-sm ring-1 ring-white/20">
                <BrandLogo className="h-10 sm:h-12" priority />
              </div>
              <div>
                <p className="text-lg font-semibold leading-tight">{settings.companyName}</p>
                <p className="text-xs text-brand-200">{settings.companyTagline}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <ThemeSwitcher />
              <LanguageSwitcher />
            </div>
          </div>

          <h1 className="mt-12 max-w-md text-3xl font-semibold leading-tight lg:text-4xl">{t("login.heroTitle")}</h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-brand-100">
            {t("login.heroBody")}
          </p>

          <ul className="mt-10 space-y-4">
            {[
              { icon: FileText, title: "Digital document records", text: "Store, version and verify every employee document." },
              { icon: QrCode, title: "Secure QR identity", text: "Every approved employee gets a unique, revocable QR card." },
              { icon: ShieldCheck, title: "Role-based access", text: "HR, location managers and admins see only what they should." },
            ].map((item) => (
              <li key={item.title} className="flex gap-3">
                <item.icon className="mt-0.5 h-5 w-5 shrink-0 text-brand-200" />
                <div>
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="text-xs text-brand-200">{item.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-12 flex items-center gap-2 text-xs text-brand-200">
          <BadgeCheck className="h-4 w-4" />
          <span>{t("login.authorized")}</span>
        </div>
      </section>

      <section className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-6 lg:hidden">
            <div className="flex items-center gap-2">
              <BrandLogo className="h-10" priority />
              <p className="text-sm font-semibold text-slate-900">{settings.companyName}</p>
            </div>
          </div>
          <div className="card p-6 sm:p-8">
            <h2 className="text-xl font-semibold text-slate-900">{t("login.title")}</h2>
            <p className="mt-1 text-sm text-slate-500">{t("login.subtitle")}</p>
            <div className="mt-6">
              <Suspense fallback={<div className="h-64 animate-pulse rounded-lg bg-slate-100" />}>
                <LoginForm demoAccounts={demoAccounts} />
              </Suspense>
            </div>
          </div>
          <p className="mt-5 text-center text-xs text-slate-400">
            {settings.companyName} · Internal HRMS · {new Date().getFullYear()}
          </p>
        </div>
      </section>
    </main>
  );
}
