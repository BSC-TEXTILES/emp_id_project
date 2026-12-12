import { db } from "../db";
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
  profileFields: PublicProfileFields;
};

export const ID_CARD_DEFAULTS = {
  legalName: "BSC TEXTILES PVT. LTD",
  website: "https://www.houseofbsc.com",
  returnAddress: "Parekh Vinayaka Mall, BH Road,\nShivamogga - 577201, Karnataka, India.",
  returnPhone: "+91 9900025508",
  returnMode: "company" as ReturnAddressMode,
};

/** system_settings keys owned by this module. */
export const ID_CARD_SETTING_KEYS = {
  legalName: "company_legal_name",
  website: "company_website",
  returnMode: "id_card_return_mode",
  returnAddress: "id_card_return_address",
  returnPhone: "id_card_return_phone",
  profileFields: "public_profile_fields",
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

export async function getIdCardConfig(): Promise<IdCardConfig> {
  const settings = await getSettings();
  let map = new Map<string, string>();
  try {
    const keys = Object.values(ID_CARD_SETTING_KEYS);
    const rows = await db.systemSetting.findMany({ where: { key: { in: keys } } });
    map = new Map(rows.map((r: { key: string; value: string | null }) => [r.key, r.value ?? ""]));
  } catch {
    // Database unavailable: fall back to the artwork defaults.
  }
  const get = (key: string) => (map.get(key) ?? "").trim();
  const mode = get(ID_CARD_SETTING_KEYS.returnMode);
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
    profileFields: parseProfileFields(map.get(ID_CARD_SETTING_KEYS.profileFields)),
  };
}
