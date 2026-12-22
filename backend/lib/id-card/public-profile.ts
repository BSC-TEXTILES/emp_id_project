import { db } from "../db";
import { getIdCardConfig, type CardSocialActionsConfig, type PublicProfileFields } from "./config";
import { listSocialLinks, type SocialLink } from "./social";
import { storeInfo, type StoreInfo } from "./stores";
import { isWellFormedToken, LEGACY_CARD_DESIGN_VERSION } from "./tokens";

/**
 * Public digital employee profile opened by scanning the ID card QR code.
 *
 * This is a deliberate allow-list: only the fields below can ever leave the
 * server, and each one is further gated by the administrator's visibility
 * settings. Salary, bank, identity documents, personal phone numbers, home
 * addresses and HR records are never selected here.
 */

export type PublicEmployee = {
  fullName: string;
  employeeCode: string | null;
  designation: string | null;
  role: string | null;
  team: string | null;
  section: string | null;
  location: string | null;
  hasPhoto: boolean;
};

export type PublicCompany = {
  name: string;
  legalName: string;
  phone: string | null;
  email: string | null;
  website: string | null;
};

export type PublicQrLanding =
  | { state: "invalid" }
  | {
      state: "active";
      company: PublicCompany;
      social: SocialLink[];
      actions: CardSocialActionsConfig;
    };
export type PublicProfile =
  | { state: "invalid" }
  | { state: "inactive"; fullName: string; statusName: string; company: PublicCompany }
  | {
      state: "active";
      employeeId: number;
      employee: PublicEmployee;
      store: (StoreInfo & { showAddress: boolean; showPhone: boolean; showMap: boolean }) | null;
      company: PublicCompany;
      social: SocialLink[];
      actions: CardSocialActionsConfig;
      fields: PublicProfileFields;
    };

type TokenWithEmployee = {
  id: number;
  isActive: boolean;
  cardDesignVersion?: string | null;
  employeeId: number;
  employee: {
    id: number;
    fullName: string;
    employeeCode: string;
    statusCode: string;
    photoPath: string | null;
    designation: { name: string } | null;
    department: { name: string } | null;
    section: { name: string } | null;
    employmentType: { name: string } | null;
    status: { name: string } | null;
    user: { team: { name: string } | null } | null;
    location: {
      id: number;
      code: string;
      name: string;
      address: string | null;
      pincode: string | null;
      phone: string | null;
      mapUrl: string | null;
      latitude: number | null;
      longitude: number | null;
    } | null;
  } | null;
};

export async function findActiveToken(token: string): Promise<TokenWithEmployee | null> {
  if (!isWellFormedToken(token)) return null;
  const row = (await db.employeeQrToken.findUnique({
    where: { token },
    select: {
      id: true,
      isActive: true,
      cardDesignVersion: true,
      employeeId: true,
      employee: {
        select: {
          id: true,
          fullName: true,
          employeeCode: true,
          statusCode: true,
          photoPath: true,
          designation: { select: { name: true } },
          department: { select: { name: true } },
          section: { select: { name: true } },
          employmentType: { select: { name: true } },
          status: { select: { name: true } },
          user: { select: { team: { select: { name: true } } } },
          location: {
            select: { id: true, code: true, name: true, address: true, pincode: true, phone: true, mapUrl: true, latitude: true, longitude: true },
          },
        },
      },
    },
  })) as TokenWithEmployee | null;
  if (!row || !row.isActive || row.cardDesignVersion === LEGACY_CARD_DESIGN_VERSION || !row.employee) return null;
  return row;
}

/** Counts a scan (atomic increment). Failures never block the profile. */
export async function recordScan(tokenId: number): Promise<void> {
  try {
    await db.$executeRawUnsafe(
      "UPDATE `employee_qr_tokens` SET `scanCount` = `scanCount` + 1, `lastScannedAt` = CURRENT_TIMESTAMP(3) WHERE `id` = ?",
      tokenId,
    );
  } catch {
    // statistics only
  }
}

export function buildPublicProfile(
  row: TokenWithEmployee,
  fields: PublicProfileFields,
  company: PublicCompany,
  social: SocialLink[],
  actions?: CardSocialActionsConfig,
): PublicProfile {
  const e = row.employee!;
  if (e.statusCode !== "ACTIVE") {
    return { state: "inactive", fullName: e.fullName, statusName: e.status?.name || e.statusCode, company };
  }
  const store = storeInfo(e.location);
  return {
    state: "active",
    employeeId: e.id,
    employee: {
      fullName: e.fullName,
      employeeCode: fields.employeeCode ? e.employeeCode : null,
      designation: fields.designation ? e.designation?.name ?? null : null,
      role: fields.role ? e.employmentType?.name ?? null : null,
      team: fields.team ? e.user?.team?.name ?? e.department?.name ?? null : null,
      section: fields.section ? e.section?.name ?? null : null,
      location: fields.location ? e.location?.name ?? null : null,
      hasPhoto: fields.photo && Boolean(e.photoPath),
    },
    store:
      store && (fields.location || fields.storeAddress || fields.storeContact || fields.mapLink)
        ? {
            ...store,
            showAddress: fields.storeAddress && Boolean(store.address),
            showPhone: fields.storeContact && Boolean(store.phone),
            showMap: fields.mapLink && Boolean(store.mapUrl),
          }
        : null,
    company: {
      ...company,
      phone: fields.companyContact ? company.phone : null,
      email: fields.companyContact ? company.email : null,
      website: fields.website ? company.website : null,
    },
    social: fields.socialLinks ? social : [],
    actions: actions ?? {
      instagramUrl: "",
      facebookUrl: "",
      employeeLoginUrl: "/login?source=id_card",
      showInstagramIcon: false,
      showFacebookIcon: false,
      showEmployeeLoginIcon: true,
    },
    fields,
  };
}

export async function resolvePublicProfile(token: string, opts: { countScan?: boolean } = {}): Promise<PublicProfile> {
  const row = await findActiveToken(token);
  if (!row) return { state: "invalid" };
  const [config, social] = await Promise.all([getIdCardConfig(), listSocialLinks(true)]);
  if (opts.countScan !== false) await recordScan(row.id);
  const company: PublicCompany = {
    name: config.company.name,
    legalName: config.company.legalName,
    phone: config.company.phone || null,
    email: config.company.email || null,
    website: config.company.website || null,
  };
  return buildPublicProfile(row, config.profileFields, company, social, config.actions);
}

/**
 * Privacy-enforced public QR scan response: verifies the token is active and belongs
 * to an ACTIVE employee, increments scan telemetry, and returns ONLY BSC Textiles
 * branding + social media & Employee ID Card login actions. Zero employee details
 * are exposed without authentication.
 */
export async function resolveQrLanding(token: string, opts: { countScan?: boolean } = {}): Promise<PublicQrLanding> {
  const row = await findActiveToken(token);
  if (!row || row.employee?.statusCode !== "ACTIVE") {
    return { state: "invalid" };
  }
  const [config, social] = await Promise.all([getIdCardConfig(), listSocialLinks(true)]);
  if (opts.countScan !== false) await recordScan(row.id);
  return {
    state: "active",
    company: {
      name: config.company.name,
      legalName: config.company.legalName,
      phone: config.company.phone || null,
      email: config.company.email || null,
      website: config.company.website || null,
    },
    social: config.profileFields.socialLinks ? social : [],
    actions: config.actions,
  };
}
