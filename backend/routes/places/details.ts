import { NextRequest } from "next/server";
import { z } from "zod";
import { handler, json, parseJson, clientIp, HttpError } from "../../lib/http";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";
import { placeDetails, PlacesError, placesConfigured } from "../../lib/google/places";

const schema = z.object({
  placeId: z.string().trim().min(5).max(300),
  sessionToken: z.string().trim().max(80).optional(),
});

export const POST = handler(async (req: NextRequest) => {
  const ip = clientIp(req);
  const limit = rateLimit(rateLimitKey("places-details", ip), 120, 60_000);
  if (!limit.ok) throw new HttpError(429, "Too many address lookups. Please wait a moment and try again.");

  const body = await parseJson(req);
  const { placeId, sessionToken } = schema.parse(body);

  if (!placesConfigured()) {
    return json({
      configured: false,
      place: null,
      message: "Address lookup is not configured. Enter the address manually.",
    });
  }

  try {
    const place = await placeDetails(placeId, sessionToken);
    return json({ configured: true, place });
  } catch (error) {
    if (error instanceof PlacesError) {
      return json({ configured: true, place: null, error: error.message, code: error.code }, { status: error.status });
    }
    throw error;
  }
});
