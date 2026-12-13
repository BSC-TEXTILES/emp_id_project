import { db } from "../db";
import { appUrl } from "../qr";
import { getSettings } from "../settings";

/**
 * ID card and public QR profile configuration, stored in `system_settings` and
 * edited under Administration → ID Card & Profile Settings. Defaults are the
 * values printed on the approved BSC ID card artwork.
 */

export const PUBLIC_PROFILE_FIELDS = [
  { key: "photo", label: "Employee photograph" },
  { key: "employeeCode", label: "Employee ID" },
  { key: "designation", label: "Designation" },
  { key: "role", label: "Role (employment type)" },
  { key: "team", label: "Team / department" },
  { key: "section", label: "Section" },
  { key: "location", label: "Assigned showroom / location" },
  { key: "storeAddress", label: "Store postal address" },
  { key: "storeContact", label: "Store contact number" },
  { key: "mapLink", label: "Map / Get Directions link" },
  { key: "companyContact", label: "Company phone & email" },
  { key: "website", label: "Official website" },
  { key: "socialLinks", label: "Social media & official accounts" },
] as const;

export type PublicProfileFieldKey = (typeof PUBLIC_PROFILE_FIELDS)[number]["key"];
export type PublicProfileFields = Record<PublicProfileFieldKey, boolean>;

export const DEFAULT_PROFILE_FIELDS: PublicProfileFields = Object.fromEntries(
  PUBLIC_PROFILE_FIELDS.map((f) => [f.key, true]),
) as PublicProfileFields;

export type ReturnAddressMode = "company" | "store";

export type CardSocialActionsConfig = {
  instagramUrl: string;
  facebookUrl: string;
  employeeLoginUrl: string;
  showInstagramIcon: boolean;
  showFacebookIcon: boolean;
  showEmployeeLoginIcon: boolean;
};

export type IdCardConfig = {
  company: {
    name: string;
    legalName: string;
    phone: string;
    email: string;
    website: string;
    address: string;
  };
  card: {
    /** "company": the head-office address below; "store": the employee's assigned store. */
    returnMode: ReturnAddressMode;
    returnName: string;
    returnAddress: string;
    returnPhone: string;
  };
  actions: CardSocialActionsConfig;
  profileFields: PublicProfileFields;
};

export const ID_CARD_DEFAULTS = {
  legalName: "BSC TEXTILES PVT. LTD",
  website: "https://www.houseofbsc.com",
  returnAddress: "Dental College Rd, MCC B Block,\nKuvempu Nagar, Davangere,\nKarnataka 577004",
  returnPhone: "+91 90715 55508",
  returnMode: "company" as ReturnAddressMode,
  instagramUrl: "https://www.instagram.com/bsc.since1938/",
  facebookUrl: "https://www.facebook.com/BSC.Since1938/",
  showInstagramIcon: true,
  showFacebookIcon: true,
  showEmployeeLoginIcon: true,
};

/** system_settings keys owned by this module. */
export const ID_CARD_SETTING_KEYS = {
  legalName: "company_legal_name",
  website: "company_website",
  returnMode: "id_card_return_mode",
  returnAddress: "id_card_return_address",
  returnPhone: "id_card_return_phone",
  profileFields: "public_profile_fields",
  instagramUrl: "id_card_instagram_url",
  facebookUrl: "id_card_facebook_url",
  employeeLoginUrl: "id_card_employee_login_url",
  showInstagramIcon: "id_card_show_instagram",
  showFacebookIcon: "id_card_show_facebook",
  showEmployeeLoginIcon: "id_card_show_employee_login",
} as const;

export function parseProfileFields(raw: string | null | undefined): PublicProfileFields {
  const out = { ...DEFAULT_PROFILE_FIELDS };
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const field of PUBLIC_PROFILE_FIELDS) {
      if (typeof parsed[field.key] === "boolean") out[field.key] = parsed[field.key] as boolean;
    }
  } catch {
    // keep defaults
  }
  return out;
}

/** A phone number made only of zeros is a template placeholder and is never shown. */
export function isPlaceholderPhone(value: string | null | undefined): boolean {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length === 0 || /^(91)?0+$/.test(digits);
}

/** "www.houseofbsc.com" → "https://www.houseofbsc.com"; rejects anything that is not http(s). */
export function normalizeWebsite(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) return "";
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}

/** "https://www.houseofbsc.com/" → "www.houseofbsc.com" (as printed on the card). */
export function displayWebsite(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

/** Validates an external social URL (https only, platform host allowlist) or login URL (https or in-app path). */
export function normalizeActionUrl(value: string | null | undefined, kind: "instagram" | "facebook" | "employee_login"): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  if (kind === "employee_login" && raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\")) {
    return `${appUrl().replace(/\/$/, "")}${raw}`;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) return "";
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.username || url.password) return "";
    if (kind === "instagram" || kind === "facebook") {
      if (url.protocol !== "https:") return "";
      const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
      const allowed = kind === "instagram" ? ["instagram.com"] : ["facebook.com", "fb.com", "fb.me"];
      if (!allowed.some((h) => host === h || host.endsWith(`.${h}`))) return "";
    } else if (url.protocol !== "https:" && url.protocol !== "http:") {
      return "";
    }
    return url.toString();
  } catch {
    return "";
  }
}

export type CardActionLink = {
  kind: "instagram" | "facebook" | "employee_login";
  label: string;
  url: string;
};

export function cardActionLinksFromConfig(actions: CardSocialActionsConfig): CardActionLink[] {
  const out: CardActionLink[] = [];
  if (actions.showInstagramIcon && actions.instagramUrl) {
    out.push({ kind: "instagram", label: "Instagram", url: actions.instagramUrl });
  }
  if (actions.showFacebookIcon && actions.facebookUrl) {
    out.push({ kind: "facebook", label: "Facebook", url: actions.facebookUrl });
  }
  if (actions.showEmployeeLoginIcon && actions.employeeLoginUrl) {
    out.push({ kind: "employee_login", label: "Employee ID Card Login", url: actions.employeeLoginUrl });
  }
  return out;
}

export async function getIdCardConfig(): Promise<IdCardConfig> {
  const settings = await getSettings();
  let map = new Map<string, string>();
  let socialFallback: { instagram?: string; facebook?: string } = {};
  try {
    const keys = Object.values(ID_CARD_SETTING_KEYS);
    const [rows, activeSocial] = await Promise.all([
      db.systemSetting.findMany({ where: { key: { in: keys } } }),
      db.companySocialLink
        .findMany({
          where: { isActive: true, platform: { in: ["instagram", "facebook"] } },
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: { platform: true, url: true },
        })
        .catch(() => []),
    ]);
    map = new Map(rows.map((r: { key: string; value: string | null }) => [r.key, r.value ?? ""]));
    for (const row of activeSocial as Array<{ platform: string; url: string }>) {
      if (row.platform === "instagram" && !socialFallback.instagram) socialFallback.instagram = row.url;
      if (row.platform === "facebook" && !socialFallback.facebook) socialFallback.facebook = row.url;
    }
  } catch {
    // Database unavailable: fall back to the artwork defaults.
  }
  const get = (key: string) => (map.get(key) ?? "").trim();
  const mode = get(ID_CARD_SETTING_KEYS.returnMode);
  const defaultLoginUrl = `${appUrl().replace(/\/$/, "")}/login?source=id_card`;
  const boolVal = (key: string, fallback: boolean) => (map.has(key) ? get(key) !== "false" : fallback);

  const instagramUrl =
    normalizeActionUrl(get(ID_CARD_SETTING_KEYS.instagramUrl), "instagram") ||
    normalizeActionUrl(socialFallback.instagram, "instagram") ||
    ID_CARD_DEFAULTS.instagramUrl;
  const facebookUrl =
    normalizeActionUrl(get(ID_CARD_SETTING_KEYS.facebookUrl), "facebook") ||
    normalizeActionUrl(socialFallback.facebook, "facebook") ||
    ID_CARD_DEFAULTS.facebookUrl;
  const employeeLoginUrl =
    normalizeActionUrl(get(ID_CARD_SETTING_KEYS.employeeLoginUrl), "employee_login") || defaultLoginUrl;

  return {
    company: {
      name: settings.companyName,
      legalName: get(ID_CARD_SETTING_KEYS.legalName) || ID_CARD_DEFAULTS.legalName,
      phone: isPlaceholderPhone(settings.companyPhone) ? "" : settings.companyPhone,
      email: settings.companyEmail,
      website: normalizeWebsite(get(ID_CARD_SETTING_KEYS.website)) || ID_CARD_DEFAULTS.website,
      address: settings.companyAddress,
    },
    card: {
      returnMode: mode === "store" ? "store" : "company",
      returnName: get(ID_CARD_SETTING_KEYS.legalName) || ID_CARD_DEFAULTS.legalName,
      returnAddress: map.has(ID_CARD_SETTING_KEYS.returnAddress)
        ? get(ID_CARD_SETTING_KEYS.returnAddress)
        : ID_CARD_DEFAULTS.returnAddress,
      returnPhone: map.has(ID_CARD_SETTING_KEYS.returnPhone)
        ? get(ID_CARD_SETTING_KEYS.returnPhone)
        : ID_CARD_DEFAULTS.returnPhone,
    },
    actions: {
      instagramUrl,
      facebookUrl,
      employeeLoginUrl,
      showInstagramIcon: boolVal(ID_CARD_SETTING_KEYS.showInstagramIcon, ID_CARD_DEFAULTS.showInstagramIcon),
      showFacebookIcon: boolVal(ID_CARD_SETTING_KEYS.showFacebookIcon, ID_CARD_DEFAULTS.showFacebookIcon),
      showEmployeeLoginIcon: boolVal(ID_CARD_SETTING_KEYS.showEmployeeLoginIcon, ID_CARD_DEFAULTS.showEmployeeLoginIcon),
    },
    profileFields: parseProfileFields(map.get(ID_CARD_SETTING_KEYS.profileFields)),
  };
}
