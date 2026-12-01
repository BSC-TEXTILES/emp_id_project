/**
 * Structured address helpers shared by the registration form, employee edit
 * form and every API route that persists addresses.
 *
 * Database columns are named `<prefix><Key>` (e.g. `presentHouse`,
 * `permanentPincode`). The legacy free-text `currentAddress` field is kept in
 * sync by composing the structured present address, so existing reports,
 * exports and pages keep working without changes.
 */

export const ADDRESS_KEYS = [
  "house",
  "street",
  "area",
  "village",
  "city",
  "district",
  "state",
  "pincode",
  "country",
  "latitude",
  "longitude",
  "placeId",
] as const;

export type AddressKey = (typeof ADDRESS_KEYS)[number];
export type AddressData = Record<AddressKey, string>;
export type AddressPrefix = "present" | "permanent";

export const EMPTY_ADDRESS: AddressData = {
  house: "",
  street: "",
  area: "",
  village: "",
  city: "",
  district: "",
  state: "",
  pincode: "",
  country: "",
  latitude: "",
  longitude: "",
  placeId: "",
};

export function addressField(prefix: AddressPrefix, key: AddressKey): string {
  return `${prefix}${key.charAt(0).toUpperCase()}${key.slice(1)}`;
}

export function emptyAddress(): AddressData {
  return { ...EMPTY_ADDRESS };
}

/** Reads a structured address out of a flat string map (form values). */
export function readAddress(values: Record<string, unknown>, prefix: AddressPrefix): AddressData {
  const out = emptyAddress();
  for (const key of ADDRESS_KEYS) {
    const value = values[addressField(prefix, key)];
    if (value !== undefined && value !== null) out[key] = String(value);
  }
  return out;
}

/** Writes a structured address into a flat string map (form state). */
export function writeAddress(prefix: AddressPrefix, data: AddressData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ADDRESS_KEYS) out[addressField(prefix, key)] = data[key] ?? "";
  return out;
}

export function isAddressEmpty(data: Partial<AddressData>): boolean {
  return ADDRESS_KEYS.every((key) => !String(data[key] ?? "").trim());
}

/** Single-line representation used by directory tables, PDFs and the legacy column. */
export function composeAddress(data: Partial<AddressData>): string {
  return [data.house, data.street, data.area, data.village, data.city, data.district, data.state, data.pincode, data.country]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(", ");
}

function optional(value: string | undefined) {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Converts an address to database column values. Empty strings become
 * `undefined` so a PATCH never overwrites stored data with blanks.
 */
export function addressColumns(prefix: AddressPrefix, data: Partial<AddressData>): Record<string, string | number | undefined> {
  const out: Record<string, string | number | undefined> = {};
  for (const key of ADDRESS_KEYS) {
    if (key === "latitude" || key === "longitude") {
      const raw = optional(data[key]);
      const parsed = raw === undefined ? NaN : Number(raw);
      out[addressField(prefix, key)] = Number.isFinite(parsed) ? parsed : undefined;
      continue;
    }
    out[addressField(prefix, key)] = optional(data[key]);
  }
  return out;
}

/**
 * Server-side mirror of "same as permanent address": when the flag is set the
 * permanent address is authoritative and present values are ignored.
 */
export function applySameAsPermanent(
  present: AddressData,
  permanent: AddressData,
  sameAsPermanent: boolean,
): AddressData {
  return sameAsPermanent ? { ...permanent } : present;
}

/** Splits a Google formatted address into a best-effort single line. */
export function normalizedCountry(country: string | undefined): string {
  const value = (country ?? "").trim();
  return value || "India";
}
