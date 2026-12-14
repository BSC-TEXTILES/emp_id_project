import { AddressData, emptyAddress, normalizedCountry } from "../address";

/**
 * Server-side Google Places (New) client.
 *
 * The API key never reaches the browser: the registration form calls our own
 * `/api/places/*` routes, which proxy to Google. This allows the key to be
 * restricted to the server IP / Places API only instead of exposing an
 * unrestricted browser key.
 */

const API_KEY = () => process.env.GOOGLE_MAPS_API_KEY?.trim() ?? "";
const PLACES_BASE = "https://places.googleapis.com/v1";

export function placesConfigured(): boolean {
  return API_KEY().length > 0;
}

export type PlaceSuggestion = {
  placeId: string;
  main: string;
  secondary: string;
  description: string;
};

export type PlaceDetails = {
  placeId: string;
  formattedAddress: string;
  latitude: number | null;
  longitude: number | null;
  address: AddressData;
};

export class PlacesError extends Error {
  status: number;
  code: "not_configured" | "invalid_request" | "quota" | "provider_error" | "timeout";
  constructor(message: string, code: PlacesError["code"], status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

type CacheEntry<T> = { value: T; expiresAt: number };
const CACHE_TTL_MS = 10 * 60_000;
const MAX_CACHE_ENTRIES = 500;
const cache = new Map<string, CacheEntry<unknown>>();

function cacheGet<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt < Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return hit.value as T;
}

function cacheSet(key: string, value: unknown) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function sanitizeSessionToken(token: unknown): string | undefined {
  if (typeof token !== "string") return undefined;
  const value = token.trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(value) ? value : undefined;
}

async function placesFetch(url: string, init: RequestInit, code: PlacesError["code"] = "provider_error") {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(7000) } as RequestInit);
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new PlacesError(
      timedOut ? "The address service did not respond in time." : "The address service is unreachable.",
      timedOut ? "timeout" : "provider_error",
      504,
    );
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => "");
    let providerMessage = "";
    try {
      providerMessage = (JSON.parse(raw) as { error?: { message?: string } }).error?.message ?? "";
    } catch {
      providerMessage = "";
    }
    if (response.status === 429) {
      throw new PlacesError("Address lookup quota exceeded. Please enter the address manually.", "quota", 429);
    }
    if (response.status === 400) {
      throw new PlacesError("The address search request was rejected by Google.", "invalid_request", 400);
    }
    throw new PlacesError(
      `Google Places returned an error (${response.status}).${providerMessage ? ` ${providerMessage}` : ""}`,
      code,
      502,
    );
  }

  return response;
}

/** Autocomplete suggestions, biased to India but not restricted to it. */
export async function autocompletePlaces(input: string, sessionToken?: unknown): Promise<PlaceSuggestion[]> {
  if (!placesConfigured()) throw new PlacesError("Google Places is not configured", "not_configured", 503);
  const query = input.trim().slice(0, 160);
  if (query.length < 3) return [];

  const token = sanitizeSessionToken(sessionToken);
  const cacheKey = `ac:${query.toLowerCase()}:${token ?? ""}`;
  const cached = cacheGet<PlaceSuggestion[]>(cacheKey);
  if (cached) return cached;

  const body: Record<string, unknown> = {
    input: query,
    languageCode: "en",
    regionCode: "in",
  };
  if (token) body.sessionToken = token;

  const response = await placesFetch(`${PLACES_BASE}/places:autocomplete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": API_KEY(),
      "X-Goog-FieldMask":
        "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text",
    },
    body: JSON.stringify(body),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    suggestions?: {
      placePrediction?: {
        placeId?: string;
        text?: { text?: string };
        structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
      };
    }[];
  };

  const suggestions: PlaceSuggestion[] = [];
  for (const item of payload.suggestions ?? []) {
    const prediction = item.placePrediction;
    if (!prediction?.placeId) continue;
    const main = prediction.structuredFormat?.mainText?.text ?? prediction.text?.text ?? "";
    const secondary = prediction.structuredFormat?.secondaryText?.text ?? "";
    suggestions.push({
      placeId: prediction.placeId,
      main,
      secondary,
      description: prediction.text?.text ?? [main, secondary].filter(Boolean).join(", "),
    });
    if (suggestions.length >= 6) break;
  }

  cacheSet(cacheKey, suggestions);
  return suggestions;
}

type GoogleComponent = { longText?: string; shortText?: string; types?: string[] };

const COMPONENT_MAP: { key: keyof AddressData; types: string[] }[] = [
  { key: "house", types: ["premise", "subpremise", "street_number"] },
  { key: "street", types: ["route"] },
  {
    key: "area",
    types: [
      "neighborhood",
      "sublocality_level_3",
      "sublocality_level_2",
      "sublocality_level_1",
      "sublocality",
    ],
  },
  { key: "village", types: ["administrative_area_level_4", "administrative_area_level_3"] },
  { key: "city", types: ["locality", "postal_town"] },
  { key: "district", types: ["administrative_area_level_2"] },
  { key: "state", types: ["administrative_area_level_1"] },
  { key: "pincode", types: ["postal_code"] },
  { key: "country", types: ["country"] },
];

/**
 * Fills gaps common in Google Places / Nominatim Indian responses (e.g. postal-code
 * or taluk results that omit `city` or `area`) from the formatted string & sibling fields.
 */
export function enrichAddress(address: AddressData, formattedText?: string): AddressData {
  const out = { ...address };
  const text = (formattedText ?? "").trim();

  if (!out.pincode && text) {
    const pinMatch = text.match(/\b([1-9]\d{5})\b/);
    if (pinMatch) out.pincode = pinMatch[1];
  }

  // Strip "Taluku" / "Taluk" / "District" noise when copying between fallback fields
  const cleanPlace = (v: string) => v.replace(/\s+(taluku?|tehsil|district)$/i, "").trim();

  if (!out.city && out.village) out.city = cleanPlace(out.village);
  if (!out.village && out.city) out.village = out.city;
  if (!out.area && out.street) out.area = out.street;
  if (!out.area && out.village) out.area = cleanPlace(out.village);
  if (!out.district && out.city) out.district = out.city;

  if (text) {
    const parts = text
      .split(",")
      .map((p) => p.replace(/\b[1-9]\d{5}\b/g, "").trim())
      .filter((p) => p.length > 0 && p.toLowerCase() !== "india");
    if (!out.area && parts.length >= 1) out.area = cleanPlace(parts[0]);
    if (!out.village && parts.length >= 1) out.village = cleanPlace(parts[0]);
    if (!out.city && parts.length >= 2) out.city = cleanPlace(parts[1]);
    if (!out.district && parts.length >= 3) out.district = cleanPlace(parts[parts.length - 2]);
    if (!out.state && parts.length >= 1) out.state = parts[parts.length - 1];
  }

  if (!out.country && (out.pincode || out.state)) {
    out.country = "India";
  } else {
    out.country = normalizedCountry(out.country);
  }
  return out;
}

export function mapAddressComponents(
  components: GoogleComponent[],
  location?: { latitude?: number; longitude?: number } | null,
  placeId?: string,
  formattedText?: string,
): AddressData {
  const address = emptyAddress();
  for (const { key, types } of COMPONENT_MAP) {
    const match = components.find((component) => (component.types ?? []).some((type) => types.includes(type)));
    if (match) address[key] = (match.longText ?? match.shortText ?? "").trim();
  }
  if (location?.latitude !== undefined && location?.latitude !== null) {
    address.latitude = String(location.latitude);
  }
  if (location?.longitude !== undefined && location?.longitude !== null) {
    address.longitude = String(location.longitude);
  }
  if (placeId) address.placeId = placeId;
  return enrichAddress(address, formattedText);
}

/** Resolves fallback `pin:` / `osm:` or text queries when Google Places is unavailable. */
export async function placeDetailsFallback(placeId: string, fallbackText?: string): Promise<PlaceDetails | null> {
  const id = (placeId ?? "").trim();
  const cached = cacheGet<PlaceDetails>(`pd:${id}`);
  if (cached) return { ...cached, address: enrichAddress(cached.address, cached.formattedAddress) };

  if (id.startsWith("pin:")) {
    const [, pin = "", idxRaw = "0"] = id.split(":");
    const idx = Math.max(0, Number(idxRaw) || 0);
    if (/^\d{6}$/.test(pin)) {
      const list = await autocompleteFallback(pin);
      const hit = list[idx] ?? list[0];
      if (hit) {
        const fromCache = cacheGet<PlaceDetails>(`pd:${hit.placeId}`);
        if (fromCache) return { ...fromCache, address: enrichAddress(fromCache.address, fromCache.formattedAddress) };
      }
    }
  }

  if (fallbackText && fallbackText.trim().length >= 3) {
    const list = await autocompleteFallback(fallbackText.trim());
    const hit = list[0];
    if (hit) {
      const fromCache = cacheGet<PlaceDetails>(`pd:${hit.placeId}`);
      if (fromCache) return { ...fromCache, address: enrichAddress(fromCache.address, fromCache.formattedAddress) };
    }
    const parsed = enrichAddress({ ...emptyAddress(), placeId: id }, fallbackText);
    return {
      placeId: id,
      formattedAddress: fallbackText.trim(),
      latitude: null,
      longitude: null,
      address: parsed,
    };
  }

  return null;
}

/** Resolves a selected place into structured address fields. */
export async function placeDetails(placeId: string, sessionToken?: unknown, fallbackText?: string): Promise<PlaceDetails> {
  const id = (placeId ?? "").trim();
  const cacheKey = `pd:${id}`;
  const cached = cacheGet<PlaceDetails>(cacheKey);
  if (cached) return { ...cached, address: enrichAddress(cached.address, cached.formattedAddress) };

  if (id.startsWith("pin:") || id.startsWith("osm:") || !placesConfigured()) {
    const fb = await placeDetailsFallback(id, fallbackText);
    if (fb) return fb;
    throw new PlacesError("Address details could not be resolved. Please enter fields manually.", "not_configured", 503);
  }
  if (!/^[A-Za-z0-9_:-]{5,300}$/.test(id)) {
    throw new PlacesError("Invalid place id", "invalid_request", 400);
  }

  const token = sanitizeSessionToken(sessionToken);

  const url = new URL(`${PLACES_BASE}/places/${encodeURIComponent(id)}`);
  url.searchParams.set("languageCode", "en");
  if (token) url.searchParams.set("sessionToken", token);

  let payload: {
    id?: string;
    formattedAddress?: string;
    addressComponents?: GoogleComponent[];
    location?: { latitude?: number; longitude?: number };
  };
  try {
    const response = await placesFetch(url.toString(), {
      method: "GET",
      headers: {
        "X-Goog-Api-Key": API_KEY(),
        "X-Goog-FieldMask": "id,formattedAddress,addressComponents,location",
      },
    });
    payload = (await response.json().catch(() => ({}))) as typeof payload;
  } catch (err) {
    const fb = await placeDetailsFallback(id, fallbackText);
    if (fb) return fb;
    throw err;
  }

  const formatted = payload.formattedAddress ?? fallbackText ?? "";
  const details: PlaceDetails = {
    placeId: payload.id ?? id,
    formattedAddress: formatted,
    latitude: payload.location?.latitude ?? null,
    longitude: payload.location?.longitude ?? null,
    address: mapAddressComponents(payload.addressComponents ?? [], payload.location, payload.id ?? id, formatted),
  };

  cacheSet(cacheKey, details);
  return details;
}

/**
 * Fallback address autocomplete using:
 * 1. India Post PIN Code API (https://api.postalpincode.in/pincode/{pin}) for 6-digit PINs
 * 2. OpenStreetMap Nominatim (India-restricted) for text/locality/street/city queries
 */
export async function autocompleteFallback(input: string): Promise<PlaceSuggestion[]> {
  const q = input.trim();
  if (q.length < 3) return [];

  const cacheKey = `fb:${q.toLowerCase()}`;
  const cached = cacheGet<PlaceSuggestion[]>(cacheKey);
  if (cached) return cached;

  const suggestions: PlaceSuggestion[] = [];

  // 1. If input is a 6-digit Indian PIN code, query India Post API
  if (/^\d{6}$/.test(q)) {
    try {
      const res = await fetch(`https://api.postalpincode.in/pincode/${q}`, {
        signal: AbortSignal.timeout(5000),
      });
      const data = (await res.json()) as Array<{
        Status?: string;
        PostOffice?: Array<{
          Name: string;
          Block?: string;
          District?: string;
          State?: string;
          Country?: string;
          Pincode?: string;
        }>;
      }>;
      const offices = data?.[0]?.Status === "Success" ? data[0].PostOffice ?? [] : [];
      for (let i = 0; i < Math.min(8, offices.length); i++) {
        const po = offices[i];
        const placeId = `pin:${q}:${i}`;
        const city = po.Block && po.Block !== "NA" ? po.Block : po.District ?? "";
        const district = po.District ?? "";
        const state = po.State ?? "";
        const addr: AddressData = {
          ...emptyAddress(),
          area: po.Name,
          village: po.Name,
          city,
          district,
          state,
          pincode: po.Pincode ?? q,
          country: normalizedCountry(po.Country ?? "India"),
          placeId,
        };
        const formatted = [po.Name, city, district, state, q, "India"].filter(Boolean).join(", ");
        cacheSet(`pd:${placeId}`, {
          placeId,
          formattedAddress: formatted,
          latitude: null,
          longitude: null,
          address: addr,
        } satisfies PlaceDetails);
        suggestions.push({
          placeId,
          main: `${po.Name} (${q})`,
          secondary: [city, district, state].filter(Boolean).join(", "),
          description: formatted,
        });
      }
    } catch {
      // ignore and fall through to Nominatim
    }
  }

  // 2. Query OpenStreetMap Nominatim (India) if no PIN suggestions yet
  if (suggestions.length === 0) {
    try {
      const url = new URL("https://nominatim.openstreetmap.org/search");
      url.searchParams.set("q", q);
      url.searchParams.set("countrycodes", "in");
      url.searchParams.set("format", "json");
      url.searchParams.set("addressdetails", "1");
      url.searchParams.set("limit", "6");

      const res = await fetch(url.toString(), {
        headers: { "User-Agent": "BSC-Textiles-HRMS/1.0" },
        signal: AbortSignal.timeout(6000),
      });
      const items = (await res.json()) as Array<{
        place_id: number;
        display_name: string;
        lat?: string;
        lon?: string;
        address?: {
          house_number?: string;
          road?: string;
          suburb?: string;
          neighbourhood?: string;
          village?: string;
          town?: string;
          city?: string;
          state_district?: string;
          district?: string;
          state?: string;
          postcode?: string;
          country?: string;
        };
      }>;

      for (const item of items ?? []) {
        const a = item.address ?? {};
        const placeId = `osm:${item.place_id}`;
        const area = a.suburb || a.neighbourhood || "";
        const village = a.village || a.town || "";
        const city = a.city || a.town || a.village || a.state_district || "";
        const district = (a.state_district || a.district || city).replace(/\s+District$/i, "");
        const state = a.state || "";
        const pincode = a.postcode || "";

        const addr: AddressData = {
          ...emptyAddress(),
          house: a.house_number || "",
          street: a.road || "",
          area,
          village,
          city,
          district,
          state,
          pincode,
          country: normalizedCountry(a.country || "India"),
          latitude: item.lat ?? "",
          longitude: item.lon ?? "",
          placeId,
        };

        cacheSet(`pd:${placeId}`, {
          placeId,
          formattedAddress: item.display_name,
          latitude: item.lat ? Number(item.lat) : null,
          longitude: item.lon ? Number(item.lon) : null,
          address: addr,
        } satisfies PlaceDetails);

        const main = [a.road || area || village || city, pincode].filter(Boolean).join(" ") || item.display_name.split(",")[0];
        const secondary = [area, city, district, state].filter(Boolean).join(", ");
        suggestions.push({
          placeId,
          main,
          secondary,
          description: item.display_name,
        });
      }
    } catch {
      // return empty suggestions gracefully
    }
  }

  cacheSet(cacheKey, suggestions);
  return suggestions;
}
