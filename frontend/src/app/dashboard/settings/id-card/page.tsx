import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { PUBLIC_PROFILE_FIELDS, getIdCardConfig } from "@bsc/backend/lib/id-card/config";
import { SOCIAL_PLATFORMS, listSocialLinks } from "@bsc/backend/lib/id-card/social";
import { fullStoreAddress, mapUrlForStore, type StoreRecord } from "@bsc/backend/lib/id-card/stores";
import { appUrl } from "@bsc/backend/lib/qr";
import { IdCardSettingsForm, SocialLinksManager, StoreSettingsManager, type StoreValue } from "@/components/id-card/id-card-settings";

export const dynamic = "force-dynamic";

export default async function IdCardSettingsPage() {
  const user = await requirePageUser();
  const manageSettings = can(user, "settings.manage");
  const manageStores = can(user, "masters.manage");
  if (!manageSettings && !manageStores) redirect("/dashboard?denied=1");

  const [config, social, stores, sampleEmp] = await Promise.all([
    manageSettings ? getIdCardConfig() : null,
    manageSettings ? listSocialLinks(false) : [],
    manageStores
      ? (db.location.findMany({
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: { id: true, code: true, name: true, address: true, pincode: true, phone: true, email: true, mapUrl: true, latitude: true, longitude: true, isActive: true },
        }) as Promise<Array<StoreRecord & { isActive: boolean }>>)
      : [],
    manageSettings
      ? db.employee
          .findFirst({
            where: { statusCode: "ACTIVE" },
            orderBy: { id: "asc" },
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              qrTokens: { where: { isActive: true }, take: 1, select: { token: true } },
            },
          })
          .catch(() => null)
      : null,
  ]);

  const storeValues: StoreValue[] = stores.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    address: s.address ?? null,
    pincode: s.pincode ?? null,
    phone: s.phone ?? null,
    mapUrl: s.mapUrl ?? null,
    latitude: s.latitude === null || s.latitude === undefined ? null : Number(s.latitude),
    longitude: s.longitude === null || s.longitude === undefined ? null : Number(s.longitude),
    isActive: Boolean(s.isActive),
    fullAddress: fullStoreAddress(s),
    directionsUrl: mapUrlForStore(s),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">ID Card &amp; Profile Settings</h1>
          <p className="page-subtitle">
            Card back-side text, social &amp; login icons, public QR profile, and store directions. Profile links use <span className="font-mono">{appUrl()}</span> (APP_URL).
          </p>
        </div>
        <Link href="/dashboard/qr-cards" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
          ID Card Management <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>

      {config ? (
        <IdCardSettingsForm
          fields={PUBLIC_PROFILE_FIELDS.map((f) => ({ key: f.key, label: f.label }))}
          sampleEmployee={
            sampleEmp
              ? {
                  id: sampleEmp.id,
                  employeeCode: sampleEmp.employeeCode,
                  fullName: sampleEmp.fullName,
                  qrToken: sampleEmp.qrTokens[0]?.token ?? null,
                }
              : null
          }
          initial={{
            legalName: config.company.legalName,
            website: config.company.website,
            returnMode: config.card.returnMode,
            returnAddress: config.card.returnAddress,
            returnPhone: config.card.returnPhone,
            profileFields: config.profileFields,
            instagramUrl: config.actions.instagramUrl,
            facebookUrl: config.actions.facebookUrl,
            employeeLoginUrl: config.actions.employeeLoginUrl,
            showInstagramIcon: config.actions.showInstagramIcon,
            showFacebookIcon: config.actions.showFacebookIcon,
            showEmployeeLoginIcon: config.actions.showEmployeeLoginIcon,
          }}
        />
      ) : null}

      {manageSettings ? (
        <SocialLinksManager
          initial={social}
          platforms={Object.fromEntries(Object.entries(SOCIAL_PLATFORMS).map(([k, v]) => [k, { label: v.label, hosts: [...v.hosts] }]))}
        />
      ) : null}

      {manageStores ? <StoreSettingsManager initial={storeValues} /> : null}
    </div>
  );
}
