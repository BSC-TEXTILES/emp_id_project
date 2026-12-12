/**
 * Store / showroom details for the ID card back and the public QR profile.
 * Everything comes from the `locations` master (Administration → Store Settings).
 */

export type StoreRecord = {
  id: number;
  code: string;
  name: string;
  address: string | null;
  pincode?: string | null;
  phone: string | null;
  email?: string | null;
  mapUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export type StoreInfo = {
  code: string;
  name: string;
  address: string;
  pincode: string;
  phone: string;
  mapUrl: string;
};

const MAP_HOSTS = [
  "google.com",
  "www.google.com",
  "maps.google.com",
  "goo.gl",
  "maps.app.goo.gl",
  "g.co",
  "maps.apple.com",
  "www.openstreetmap.org",
  "openstreetmap.org",
  "www.bing.com",
  "bing.com",
];

/** Accepts only https links to a known map service; returns "" otherwise. */
export function sanitizeMapUrl(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return "";
    const host = url.hostname.toLowerCase();
    if (!MAP_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return "";
    return url.toString();
  } catch {
    return "";
  }
}

/** The full postal address with the PIN appended when the address text does not already contain it. */
export function fullStoreAddress(store: Pick<StoreRecord, "address" | "pincode">): string {
  const address = (store.address ?? "").trim().replace(/\s+/g, " ");
  const pin = (store.pincode ?? "").trim();
  if (!pin || address.includes(pin)) return address;
  const trimmed = address.replace(/[.,\s]+$/, "");
  return trimmed ? `${trimmed} - ${pin}` : pin;
}

/**
 * Map / Get Directions link for a store: the administrator's map URL first,
 * then the saved coordinates, then a search for the postal address.
 */
export function mapUrlForStore(store: StoreRecord): string {
  const explicit = sanitizeMapUrl(store.mapUrl);
  if (explicit) return explicit;
  const lat = Number(store.latitude);
  const lng = Number(store.longitude);
  if (store.latitude != null && store.longitude != null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  const address = fullStoreAddress(store);
  if (!address) return "";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

export function storeInfo(store: StoreRecord | null | undefined): StoreInfo | null {
  if (!store) return null;
  return {
    code: store.code,
    name: store.name,
    address: fullStoreAddress(store),
    pincode: (store.pincode ?? "").trim(),
    phone: (store.phone ?? "").trim(),
    mapUrl: mapUrlForStore(store),
  };
}
