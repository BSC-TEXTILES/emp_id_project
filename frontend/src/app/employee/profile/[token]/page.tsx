import type { Metadata } from "next";
import { headers } from "next/headers";
import {
  AtSign,
  BadgeCheck,
  ExternalLink,
  Facebook,
  Globe,
  Instagram,
  Linkedin,
  Lock,
  MessageCircle,
  ShieldAlert,
  Twitter,
  XCircle,
  Youtube,
} from "lucide-react";
import { rateLimit, rateLimitKey } from "@bsc/backend/lib/rate-limit";
import { resolveQrLanding, type PublicQrLanding } from "@bsc/backend/lib/id-card/public-profile";
import { ACTION_ICON_PATHS, COLORS, WAVE_PATHS } from "@bsc/backend/lib/id-card/artwork";
import type { SocialPlatform } from "@bsc/backend/lib/id-card/social";
import { BrandLogo } from "@/components/brand/brand-logo";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "BSC Textiles – Official Digital Portal",
  description: "Official BSC Textiles social media and employee access portal",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

const SOCIAL_ICONS: Record<SocialPlatform, React.ElementType> = {
  instagram: Instagram,
  facebook: Facebook,
  youtube: Youtube,
  x: Twitter,
  linkedin: Linkedin,
  whatsapp: MessageCircle,
  pinterest: AtSign,
  threads: AtSign,
  website: Globe,
  other: Globe,
};

function buildEmployeeLoginHref(configuredUrl: string, token: string): string {
  const fallback = `/login?source=id_card&qr=${encodeURIComponent(token)}`;
  if (!configuredUrl) return fallback;
  try {
    const url = new URL(configuredUrl, "https://bsc.local");
    if (!url.searchParams.has("source")) url.searchParams.set("source", "id_card");
    if (!url.searchParams.has("qr")) url.searchParams.set("qr", token);
    if (url.origin === "https://bsc.local") {
      return `${url.pathname}${url.search}${url.hash}`;
    }
    return url.toString();
  } catch {
    return fallback;
  }
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-canvas text-slate-900">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col bg-white shadow-overlay sm:my-6 sm:min-h-0 sm:overflow-hidden sm:rounded-3xl">
        <div className="flex w-full justify-end px-5 pt-4 sm:px-6">
          <ThemeSwitcher />
        </div>
        <header className="flex flex-col items-center gap-1.5 px-6 pb-5 pt-2">
          <div className="rounded-sm p-[3px] shadow-sm" style={{ backgroundColor: COLORS.logoTile }}>
            <div className="border border-white px-4 py-2">
              <BrandLogo className="h-12" priority />
            </div>
          </div>
          <p className="text-[10px] font-bold tracking-[0.18em] text-slate-800">THE COMPLETE FAMILY STORE</p>
        </header>
        {children}
        <footer className="mt-auto px-6 py-4 text-center text-[11px] leading-relaxed text-white/90" style={{ backgroundColor: COLORS.navy }}>
          <p className="font-bold tracking-wide text-white">BSC Textiles – Complete Family Store</p>
          <p className="mt-0.5 text-[10px] text-white/75">Official BSC Textiles digital portal. Employee records are protected by login.</p>
        </footer>
      </div>
    </main>
  );
}

function Wave({ className }: { className?: string }) {
  return (
    <svg viewBox="10 62 50 14" preserveAspectRatio="none" className={className} aria-hidden>
      {WAVE_PATHS.map((d) => (
        <path key={d} d={d} fill={COLORS.wave} />
      ))}
    </svg>
  );
}

function Message({ icon, tone, title, children }: { icon: React.ReactNode; tone: "red" | "amber"; title: string; children: React.ReactNode }) {
  return (
    <Shell>
      <section className="px-6 pb-10 pt-4 text-center">
        <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-2xl ${tone === "red" ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-600"}`}>{icon}</div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">{title}</h1>
        <div className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-slate-600">{children}</div>
      </section>
    </Shell>
  );
}

export default async function EmployeeProfilePage({ params }: { params: Promise<{ token: string }> }) {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  const rl = rateLimit(rateLimitKey("qr-profile", ip), 60, 60_000);
  if (!rl.ok) {
    return (
      <Message icon={<ShieldAlert className="h-8 w-8" />} tone="amber" title="Too many requests">
        Please wait {rl.retryAfter} seconds and scan the card again.
      </Message>
    );
  }

  const { token: rawToken } = await params;
  const token = decodeURIComponent(rawToken).split("/").filter(Boolean).pop() ?? "";
  let landing: PublicQrLanding;
  try {
    landing = await resolveQrLanding(token);
  } catch (error) {
    console.error("[profile] lookup failed", (error as Error).message);
    return (
      <Message icon={<ShieldAlert className="h-8 w-8" />} tone="amber" title="Portal temporarily unavailable">
        The verification service could not be reached. Please try again in a few minutes.
      </Message>
    );
  }

  if (landing.state === "invalid") {
    return (
      <Message icon={<XCircle className="h-8 w-8" />} tone="red" title="Invalid or Deactivated QR Code">
        This QR code does not belong to an active BSC Textiles ID card or has been deactivated. Please contact BSC Textiles HR for assistance.
      </Message>
    );
  }

  const { company, social, actions } = landing;
  const extraSocial = social.filter((link) => {
    if (link.platform === "instagram" && actions.showInstagramIcon && actions.instagramUrl) return false;
    if (link.platform === "facebook" && actions.showFacebookIcon && actions.facebookUrl) return false;
    return true;
  });
  const loginHref = buildEmployeeLoginHref(actions.employeeLoginUrl, token);

  return (
    <Shell>
      {/* Brand hero band — zero personal employee details shown */}
      <section className="relative overflow-hidden px-6 py-7 text-center text-white" style={{ backgroundColor: COLORS.red }}>
        <Wave className="pointer-events-none absolute bottom-2 right-0 h-14 w-4/5 opacity-95" />
        <p className="relative text-[11px] font-bold uppercase tracking-[0.2em] text-white/90">Since 1938</p>
        <h1 className="relative mt-1.5 text-2xl font-extrabold tracking-tight">{company.name}</h1>
        <p className="relative mt-1 text-xs font-medium text-white/90">{company.legalName}</p>
        <p className="relative mt-4 inline-flex items-center gap-1.5 rounded-full bg-raw-white px-3.5 py-1 text-xs font-bold text-emerald-700 shadow-sm">
          <BadgeCheck className="h-4 w-4" /> Official BSC Textiles Card
        </p>
      </section>

      <div className="space-y-4 px-5 py-6">
        {(actions.showInstagramIcon && actions.instagramUrl) || (actions.showFacebookIcon && actions.facebookUrl) ? (
          <section className="rounded-2xl border border-slate-200 p-4">
            <h2 className="text-center text-xs font-extrabold uppercase tracking-[0.14em] text-slate-700">
              Connect with BSC Textiles
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {actions.showInstagramIcon && actions.instagramUrl ? (
                <a
                  href={actions.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl border border-pink-200 bg-pink-50 px-3 py-3 text-center transition hover:border-pink-300 hover:bg-pink-100 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400"
                >
                  <svg viewBox="0 0 24 24" className="h-7 w-7 shrink-0" aria-hidden>
                    <path d={ACTION_ICON_PATHS.instagram} fill="#E1306C" />
                  </svg>
                  <span className="text-xs font-bold text-slate-900">Instagram</span>
                </a>
              ) : null}

              {actions.showFacebookIcon && actions.facebookUrl ? (
                <a
                  href={actions.facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-3 text-center transition hover:border-blue-300 hover:bg-blue-100 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  <svg viewBox="0 0 24 24" className="h-7 w-7 shrink-0" aria-hidden>
                    <circle cx="12" cy="12" r="11" fill="#1877F2" />
                    <path d={ACTION_ICON_PATHS.facebook} fill="#FFFFFF" />
                  </svg>
                  <span className="text-xs font-bold text-slate-900">Facebook</span>
                </a>
              ) : null}
            </div>
          </section>
        ) : null}

        {actions.showEmployeeLoginIcon ? (
          <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              <Lock className="h-3.5 w-3.5 text-slate-500" aria-hidden />
              <span>Private Employee Access</span>
            </div>
            <a
              href={loginHref}
              className="mt-3 flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
              style={{ backgroundColor: COLORS.navy }}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden>
                <path d={ACTION_ICON_PATHS.employee_login} fill="#FFFFFF" />
              </svg>
              <span>Employee ID Card Login</span>
            </a>
            <p className="mt-2.5 text-center text-[11px] leading-relaxed text-slate-500">
              Sign in with your registered mobile number and password to view authorized employee details.
            </p>
          </section>
        ) : null}

        {extraSocial.length > 0 ? (
          <section className="rounded-2xl border border-slate-200 p-4">
            <ul className="grid gap-2">
              {extraSocial.map((link) => {
                const Icon = SOCIAL_ICONS[link.platform] ?? Globe;
                return (
                  <li key={link.id}>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 transition hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: COLORS.red }}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-slate-900">{link.label}</span>
                        {link.handle ? <span className="block truncate text-xs text-slate-500">{link.handle}</span> : null}
                      </span>
                      <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </Shell>
  );
}
