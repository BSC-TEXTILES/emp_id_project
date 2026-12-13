import { db } from "./db";

export type AppSettings = {
  companyName: string;
  companyTagline: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  employeeIdPrefix: string;
  employeeIdPadding: number;
  defaultLocationCode: string;
  locationCodeMap: Record<string, string>;
  loanCategories: string[];
  loanDocumentCategories: string[];
  publicRegistrationLocked: boolean;
  publicRegistrationLockMessage: string;
  publicRegistrationDeadline: string;
  publicRegistrationUpdatedAt: string | null;
};

export const DEFAULT_LOAN_CATEGORIES = [
  "PERSONAL",
  "MEDICAL",
  "EDUCATION",
  "HOME",
  "VEHICLE",
  "OTHER",
];

export const DEFAULT_LOAN_DOCUMENT_CATEGORIES = [
  "Application",
  "Sanction Letter",
  "Agreement",
  "Salary Slip",
  "Promissory Note",
  "Repayment Receipt",
  "KYC",
  "OTHER",
];

export const DEFAULT_LOCATION_MAP: Record<string, string> = {
  default: "DVG",
  davangere: "DVG",
  davanagere: "DVG",
  dvg: "DVG",
  dav: "DVG",
  shivamogga: "SHV",
  shimoga: "SHV",
  shv: "SHV",
  shi: "SHV",
  belagavi: "BLG",
  belgaum: "BLG",
  blg: "BLG",
  bel: "BLG",
};

const DEFAULTS: AppSettings = {
  companyName: "BSC Textiles",
  companyTagline: "Employee Management & Digital Records",
  companyAddress: "Medical College Rd, MCC B Block, Kuvempu Nagar, Davangere, Karnataka 577004",
  companyPhone: "+91 90715 55508",
  companyEmail: "bscdvgtechteam@gmail.com",
  employeeIdPrefix: "BSC",
  employeeIdPadding: 4,
  defaultLocationCode: "DVG",
  locationCodeMap: DEFAULT_LOCATION_MAP,
  loanCategories: DEFAULT_LOAN_CATEGORIES,
  loanDocumentCategories: DEFAULT_LOAN_DOCUMENT_CATEGORIES,
  publicRegistrationLocked: false,
  publicRegistrationLockMessage: "Given time is over. Connect to the admin.",
  publicRegistrationDeadline: "",
  publicRegistrationUpdatedAt: null,
};

/** Parses YYYY-MM-DDTHH:mm in Asia/Kolkata (+05:30) and checks if the deadline has passed. */
export function isPublicRegistrationLocked(settings: AppSettings, now = new Date()): boolean {
  if (settings.publicRegistrationLocked) return true;
  const raw = settings.publicRegistrationDeadline?.trim();
  if (!raw) return false;
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw) ? `${raw}:00+05:30` : raw;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return false;
  return now.getTime() >= ms;
}

export async function getSettings(): Promise<AppSettings> {
  try {
    const rows = await db.systemSetting.findMany();
    const map = new Map(rows.map((r) => [r.key, r.value ?? ""]));

    let locationMap = DEFAULT_LOCATION_MAP;
    const rawMap = map.get("employee_id_location_map");
    if (rawMap) {
      try {
        locationMap = { ...DEFAULT_LOCATION_MAP, ...JSON.parse(rawMap) };
      } catch {
        // ignore JSON parse error, use default
      }
    }

    let loanCats = DEFAULT_LOAN_CATEGORIES;
    const rawLoanCats = map.get("loan_categories");
    if (rawLoanCats) {
      try {
        const parsed = JSON.parse(rawLoanCats);
        if (Array.isArray(parsed) && parsed.length > 0) loanCats = parsed;
      } catch {
        // ignore
      }
    }

    let docCats = DEFAULT_LOAN_DOCUMENT_CATEGORIES;
    const rawDocCats = map.get("loan_document_categories");
    if (rawDocCats) {
      try {
        const parsed = JSON.parse(rawDocCats);
        if (Array.isArray(parsed) && parsed.length > 0) docCats = parsed;
      } catch {
        // ignore
      }
    }

    return {
      companyName: map.get("company_name") || DEFAULTS.companyName,
      companyTagline: map.get("company_tagline") || DEFAULTS.companyTagline,
      companyAddress: map.get("company_address") || DEFAULTS.companyAddress,
      companyPhone: map.get("company_phone") || DEFAULTS.companyPhone,
      companyEmail: map.get("company_email") || DEFAULTS.companyEmail,
      employeeIdPrefix: (map.get("employee_id_prefix") || DEFAULTS.employeeIdPrefix).toUpperCase(),
      employeeIdPadding: Math.min(8, Math.max(1, Number(map.get("employee_id_padding")) || 4)),
      defaultLocationCode: (map.get("employee_id_default_location") || DEFAULTS.defaultLocationCode).toUpperCase(),
      locationCodeMap: locationMap,
      loanCategories: loanCats,
      loanDocumentCategories: docCats,
      publicRegistrationLocked: map.get("public_registration_locked") === "true",
      publicRegistrationLockMessage:
        map.get("public_registration_lock_message") || DEFAULTS.publicRegistrationLockMessage,
      publicRegistrationDeadline: map.get("public_registration_deadline") || "",
      publicRegistrationUpdatedAt: (() => {
        const lockRow = rows.find((r) => r.key === "public_registration_locked" || r.key === "public_registration_deadline");
        return lockRow?.updatedAt ? new Date(lockRow.updatedAt).toISOString() : null;
      })(),
    };
  } catch {
    return DEFAULTS;
  }
}
