import { AddressData, emptyAddress, normalizedCountry } from "@bsc/backend/lib/address";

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
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(7000), cache: "no-store" });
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
  { key: "area", types: ["neighborhood", "sublocality_level_2", "sublocality_level_1", "sublocality"] },
  { key: "village", types: ["administrative_area_level_4", "administrative_area_level_3"] },
  { key: "city", types: ["locality", "postal_town"] },
  { key: "district", types: ["administrative_area_level_2"] },
  { key: "state", types: ["administrative_area_level_1"] },
  { key: "pincode", types: ["postal_code"] },
  { key: "country", types: ["country"] },
];

export function mapAddressComponents(
  components: GoogleComponent[],
  location?: { latitude?: number; longitude?: number } | null,
  placeId?: string,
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
  address.country = normalizedCountry(address.country);
  return address;
}

/** Resolves a selected place into structured address fields. */
export async function placeDetails(placeId: string, sessionToken?: unknown): Promise<PlaceDetails> {
  if (!placesConfigured()) throw new PlacesError("Google Places is not configured", "not_configured", 503);
  const id = (placeId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{5,300}$/.test(id)) {
    throw new PlacesError("Invalid place id", "invalid_request", 400);
  }

  const token = sanitizeSessionToken(sessionToken);
  const cacheKey = `pd:${id}`;
  const cached = cacheGet<PlaceDetails>(cacheKey);
  if (cached) return cached;

  const url = new URL(`${PLACES_BASE}/places/${encodeURIComponent(id)}`);
  url.searchParams.set("languageCode", "en");
  if (token) url.searchParams.set("sessionToken", token);

  const response = await placesFetch(url.toString(), {
    method: "GET",
    headers: {
      "X-Goog-Api-Key": API_KEY(),
      "X-Goog-FieldMask": "id,formattedAddress,addressComponents,location",
    },
  });

  const payload = (await response.json().catch(() => ({}))) as {
    id?: string;
    formattedAddress?: string;
    addressComponents?: GoogleComponent[];
    location?: { latitude?: number; longitude?: number };
  };

  const details: PlaceDetails = {
    placeId: payload.id ?? id,
    formattedAddress: payload.formattedAddress ?? "",
    latitude: payload.location?.latitude ?? null,
    longitude: payload.location?.longitude ?? null,
    address: mapAddressComponents(payload.addressComponents ?? [], payload.location, payload.id ?? id),
  };

  cacheSet(cacheKey, details);
  return details;
}
