import { NextRequest } from "next/server";
import { z } from "zod";
import { handler, json, parseJson, clientIp, HttpError } from "../../lib/http";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";
import { autocompletePlaces, PlacesError, placesConfigured } from "../../lib/google/places";

const schema = z.object({
  input: z.string().trim().max(160).default(""),
  sessionToken: z.string().trim().max(80).optional(),
});

/**
 * Public proxy for Google Places Autocomplete.
 *
 * The registration form is public, so this endpoint is public too, but it is
 * rate limited, validates input and never exposes the API key.
 */
export const POST = handler(async (req: NextRequest) => {
  const ip = clientIp(req);
  const limit = rateLimit(rateLimitKey("places-autocomplete", ip), 120, 60_000);
  if (!limit.ok) throw new HttpError(429, "Too many address lookups. Please wait a moment and try again.");

  const body = await parseJson(req);
  const { input, sessionToken } = schema.parse(body);

  if (!placesConfigured()) {
    return json({
      configured: false,
      suggestions: [],
      message: "Address lookup is not configured. Enter the address manually.",
    });
  }

  if (input.trim().length < 3) {
    return json({ configured: true, suggestions: [] });
  }

  try {
    const suggestions = await autocompletePlaces(input, sessionToken);
    return json({ configured: true, suggestions });
  } catch (error) {
    if (error instanceof PlacesError) {
      return json(
        { configured: true, suggestions: [], error: error.message, code: error.code },
        { status: error.status },
      );
    }
    throw error;
  }
});
