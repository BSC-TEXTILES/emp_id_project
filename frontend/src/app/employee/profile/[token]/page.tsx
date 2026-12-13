import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  AtSign,
  BadgeCheck,
  Briefcase,
  Building2,
  ExternalLink,
  Facebook,
  Globe,
  IdCard,
  Instagram,
  Layers,
  Linkedin,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  ShieldAlert,
  Twitter,
  Users,
  XCircle,
  Youtube,
} from "lucide-react";
import { getSessionUser, can } from "@bsc/backend/lib/auth";
import { employeeInScope } from "@bsc/backend/lib/data-scope";
import { db } from "@bsc/backend/lib/db";
import { rateLimit, rateLimitKey } from "@bsc/backend/lib/rate-limit";
import { resolvePublicProfile, type PublicProfile } from "@bsc/backend/lib/id-card/public-profile";
import { displayWebsite } from "@bsc/backend/lib/id-card/config";
import { ACTION_ICON_PATHS, COLORS, WAVE_PATHS } from "@bsc/backend/lib/id-card/artwork";
import type { SocialPlatform } from "@bsc/backend/lib/id-card/social";
import { BrandLogo } from "@/components/brand/brand-logo";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "BSC Textiles – Employee Profile",
  description: "Official BSC Textiles digital employee profile",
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

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-canvas text-slate-900">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col bg-white shadow-xl sm:my-6 sm:min-h-0 sm:overflow-hidden sm:rounded-3xl">
        <div className="flex w-full justify-end px-5 pt-4 sm:px-6">
          <ThemeSwitcher />
        </div>
        <header className="flex flex-col items-center gap-1.5 px-6 pb-5 pt-2">
          <div className="theme-light rounded-sm p-[3px] shadow-sm" style={{ backgroundColor: COLORS.logoTile }}>
            <div className="border border-white px-4 py-2">
              <BrandLogo className="h-12" priority />
            </div>
          </div>
          <p className="text-[10px] font-bold tracking-[0.18em] text-slate-800">THE COMPLETE FAMILY STORE</p>
        </header>
        {children}
        <footer className="mt-auto px-6 py-4 text-center text-[11px] leading-relaxed text-white/90" style={{ backgroundColor: COLORS.navy }}>
          <p className="font-bold tracking-wide text-white">BSC Textiles – Complete Family Store</p>
          <p className="mt-0.5 text-[10px] text-white/75">Official employee verification. Shows only information approved by BSC Textiles.</p>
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
        <h1 className="mt-4 text-xl font-bold">{title}</h1>
        <div className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-slate-600">{children}</div>
      </section>
    </Shell>
  );
}

function Row({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="flex items-start gap-3 py-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: COLORS.red }} aria-hidden />
      <div className="min-w-0">
        <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
        <dd className="break-words text-sm font-semibold text-slate-900">{value}</dd>
      </div>
    </div>
  );
}

function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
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
  let profile: PublicProfile;
  try {
    profile = await resolvePublicProfile(token);
  } catch (error) {
    console.error("[profile] lookup failed", (error as Error).message);
    return (
      <Message icon={<ShieldAlert className="h-8 w-8" />} tone="amber" title="Profile temporarily unavailable">
        The verification service could not be reached. Please try again in a few minutes.
      </Message>
    );
  }

  if (profile.state === "invalid") {
    return (
      <Message icon={<XCircle className="h-8 w-8" />} tone="red" title="Invalid QR Code">
        This QR code does not belong to an active BSC Textiles employee card. It may have been revoked or replaced. Please contact BSC Textiles HR if you believe this is an error.
      </Message>
    );
  }

  if (profile.state === "inactive") {
    return (
      <Message icon={<ShieldAlert className="h-8 w-8" />} tone="amber" title="Not an active employee">
        <p>
          <span className="font-semibold text-slate-900">{profile.fullName}</span> is not currently an active employee of {profile.company.legalName} (status: {profile.statusName}).
        </p>
        <p className="mt-2">This ID card is no longer valid.</p>
      </Message>
    );
  }

  // Staff with access to this employee get a shortcut to the internal record (permission-checked again there).
  const user = await getSessionUser().catch(() => null);
  let staffLink = false;
  if (user && can(user, "employees.view")) {
    const e = (await db.employee.findUnique({ where: { id: profile.employeeId }, select: { id: true, locationId: true, departmentId: true } }).catch(() => null)) as
      | { id: number; locationId: number | null; departmentId: number | null }
      | null;
    staffLink = Boolean(e && employeeInScope(user, e));
  }

  const { employee, store, company, social, actions } = profile;
  const extraSocial = social.filter((link) => {
    if (link.platform === "instagram" && actions.showInstagramIcon && actions.instagramUrl) return false;
    if (link.platform === "facebook" && actions.showFacebookIcon && actions.facebookUrl) return false;
    return true;
  });
  const verifiedAt = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <Shell>
      {/* Hero: the card's red band, wave and circular photo */}
      <section className="relative mt-16 px-6 pb-7 pt-20 text-center text-white" style={{ backgroundColor: COLORS.red }}>
        <Wave className="pointer-events-none absolute bottom-3 right-0 h-14 w-4/5 opacity-95" />
        <div className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2">
          <div className="h-32 w-32 overflow-hidden rounded-full border-[5px] bg-[#848586]" style={{ borderColor: COLORS.photoRing }}>
            {employee.hasPhoto ? (
              <img src={`/api/public/profile/${encodeURIComponent(token)}/photo`} alt={employee.fullName} width={128} height={128} className="h-full w-full object-cover" />
            ) : (
              <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden>
                <circle cx="50" cy="40" r="18" fill="#98999C" />
                <ellipse cx="50" cy="96" rx="36" ry="30" fill="#98999C" />
              </svg>
            )}
          </div>
        </div>
        <h1 className="relative text-2xl font-extrabold uppercase tracking-tight">{employee.fullName}</h1>
        {employee.designation ? <p className="relative mt-1 text-sm font-bold uppercase tracking-wide text-white/95">{employee.designation}</p> : null}
        {employee.employeeCode ? <p className="relative mt-3 text-sm font-bold tracking-wide">EMPLOYEE ID: {employee.employeeCode}</p> : null}
        <p className="relative mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-bold text-emerald-700 shadow-sm">
          <BadgeCheck className="h-4 w-4" /> Verified active employee
        </p>
        <p className="relative mt-2 text-[11px] font-medium text-white">Checked {verifiedAt} IST</p>
      </section>

      <div className="space-y-4 px-5 py-5">
        {employee.role || employee.team || employee.section || employee.location ? (
          <section className="rounded-2xl border border-slate-200 px-4 py-1">
            <dl className="divide-y divide-slate-100">
              <Row icon={Briefcase} label="Role" value={employee.role} />
              <Row icon={Users} label="Team" value={employee.team} />
              <Row icon={Layers} label="Section" value={employee.section} />
              <Row icon={MapPin} label="Showroom" value={employee.location} />
              <Row icon={Building2} label="Company" value={company.legalName} />
            </dl>
          </section>
        ) : null}

        {store && (store.showAddress || store.showPhone || store.showMap) ? (
          <section className="rounded-2xl border border-slate-200 p-4">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <MapPin className="h-4 w-4" style={{ color: COLORS.red }} /> {company.name} — {store.name}
            </h2>
            {store.showAddress ? <p className="mt-2 text-sm leading-relaxed text-slate-700">{store.address}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {store.showMap ? (
                <a
                  href={store.mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold text-white shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                  style={{ backgroundColor: COLORS.navy }}
                >
                  <Navigation className="h-4 w-4" /> Get directions
                </a>
              ) : null}
              {store.showPhone ? (
                <a href={telHref(store.phone)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-800 hover:bg-slate-50">
                  <Phone className="h-4 w-4" /> {store.phone}
                </a>
              ) : null}
            </div>
          </section>
        ) : null}

        {company.phone || company.email || company.website ? (
          <section className="rounded-2xl border border-slate-200 p-4">
            <h2 className="text-sm font-bold text-slate-900">{company.legalName}</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {company.phone ? (
                <li>
                  <a href={telHref(company.phone)} className="inline-flex min-h-9 items-center gap-2 font-semibold text-slate-800 hover:underline">
                    <Phone className="h-4 w-4 text-slate-500" /> {company.phone}
                  </a>
                </li>
              ) : null}
              {company.email ? (
                <li>
                  <a href={`mailto:${company.email}`} className="inline-flex min-h-9 items-center gap-2 break-all font-semibold text-slate-800 hover:underline">
                    <Mail className="h-4 w-4 text-slate-500" /> {company.email}
                  </a>
                </li>
              ) : null}
              {company.website ? (
                <li>
                  <a href={company.website} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-2 font-semibold text-red-700 hover:underline">
                    <Globe className="h-4 w-4" style={{ color: COLORS.red }} /> {displayWebsite(company.website)}
                  </a>
                </li>
              ) : null}
            </ul>
          </section>
        ) : null}

        {(actions.showInstagramIcon && actions.instagramUrl) || (actions.showFacebookIcon && actions.facebookUrl) || (actions.showEmployeeLoginIcon && actions.employeeLoginUrl) || extraSocial.length > 0 ? (
          <section className="rounded-2xl border border-slate-200 p-4">
            <h2 className="text-center text-xs font-extrabold uppercase tracking-[0.14em] text-slate-700">
              Connect with BSC Textiles
            </h2>

            {((actions.showInstagramIcon && actions.instagramUrl) || (actions.showFacebookIcon && actions.facebookUrl)) ? (
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                {actions.showInstagramIcon && actions.instagramUrl ? (
                  <a
                    href={actions.instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-14 flex-col items-center justify-center gap-1.5 rounded-xl border border-pink-200 bg-pink-50 px-3 py-2.5 text-center transition hover:border-pink-300 hover:bg-pink-100 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400"
                  >
                    <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" aria-hidden>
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
                    className="flex min-h-14 flex-col items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-center transition hover:border-blue-300 hover:bg-blue-100 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                  >
                    <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" aria-hidden>
                      <circle cx="12" cy="12" r="11" fill="#1877F2" />
                      <path d={ACTION_ICON_PATHS.facebook} fill="#FFFFFF" />
                    </svg>
                    <span className="text-xs font-bold text-slate-900">Facebook</span>
                  </a>
                ) : null}
              </div>
            ) : null}

            {actions.showEmployeeLoginIcon && actions.employeeLoginUrl ? (
              <a
                href={actions.employeeLoginUrl}
                className="mt-2.5 flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                style={{ backgroundColor: COLORS.navy }}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden>
                  <path d={ACTION_ICON_PATHS.employee_login} fill="#FFFFFF" />
                </svg>
                <span>Employee ID Card Login</span>
              </a>
            ) : null}

            {extraSocial.length > 0 ? (
              <ul className="mt-3 grid gap-2 border-t border-slate-100 pt-3">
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
            ) : null}
          </section>
        ) : null}

        {staffLink ? (
          <Link
            href={`/dashboard/employees/${profile.employeeId}`}
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            <IdCard className="h-4 w-4" /> Open employee record (staff)
          </Link>
        ) : null}
      </div>
    </Shell>
  );
}
