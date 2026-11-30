# Google Maps Places — configuration and verification

The registration form uses **Google Places API (New)** through a server-side proxy. The browser never receives the API key.

## 1. Enable the API

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select (or create) the project for BSC Textiles.
2. **APIs & Services → Library → Places API (New)** → **Enable**.
3. **Billing** must be enabled. Places Autocomplete and Place Details are billed per request; set budget alerts and quotas.
4. **APIs & Services → Credentials → Create credentials → API key**.

## 2. Restrict the key

Because the key is only used on the server:

- **Application restrictions:** choose *IP addresses* and add the production server's egress IP (and the office IP for staging). Do **not** choose *HTTP referrers* and do **not** leave it unrestricted.
- **API restrictions:** restrict to **Places API (New)** only.
- Keep a separate key for local development, restricted to `127.0.0.1`.
- Never put the key in `NEXT_PUBLIC_*`, client code, HTML, screenshots or logs.

## 3. Configure the application

```env
GOOGLE_MAPS_API_KEY="AIza…"
```

Restart the server after changing `.env`. Without the variable the application still works: every address field remains editable and the UI displays:

> Address lookup is not configured. Enter the address manually.

## 4. How the integration works

| Step | Endpoint | Details |
| --- | --- | --- |
| Typing | `POST /api/places/autocomplete` | 350 ms debounce, minimum 3 characters, `AbortController` cancellation, `regionCode: "in"` bias (India prioritised, other countries still allowed) |
| Selection | `POST /api/places/details` | Field mask `id,formattedAddress,addressComponents,location`; maps components to the structured fields |
| Caching | in-process | Autocomplete per query + session token, details per place ID; TTL 10 minutes, max 500 entries |
| Rate limiting | in-process | 120 requests/minute per client IP on both routes |
| Session token | client-generated UUID | Groups autocomplete + details into one billable session |

Mapped fields: house/building (premise, subpremise, street_number), street (route), area (neighborhood/sublocality), village/town (administrative area 3/4), city (locality/postal_town), district (administrative area 2), state (administrative area 1), PIN code, country, latitude, longitude, Place ID.

## 5. Error handling and fallback

| Condition | Behaviour |
| --- | --- |
| No key configured | HTTP 200, `configured: false`, manual entry notice |
| Quota exceeded (429) | Inline message “Address lookup quota exceeded. Please enter the address manually.” |
| Invalid request / bad place ID | 400/422 with a clear message |
| Upstream 5xx or timeout (7 s) | 502/504, inline warning, manual fields remain usable |
| Network failure in the browser | Inline warning, manual entry unaffected |

## 6. Verification checklist

With a valid key configured:

1. Open `/register`; type “MG Road Bengaluru”.
2. Confirm real suggestions appear (no hardcoded data) with keyboard navigation.
3. Select a suggestion; verify house, street, area, city, district, state, PIN, country, latitude, longitude and Place ID are populated.
4. Tick **Same as permanent address** and confirm the present values copy and lock.
5. Untick and edit the present city; confirm independent editing.
6. Submit and verify the values in the HR registration review screen.
7. Temporarily revoke the key; confirm the fallback message appears and manual submission still works.
8. Check Cloud Console quotas/usage for the requests you made.

## 7. Delivery status in this environment

No Google Maps key was configured in the delivery environment. Consequently **live suggestions were not exercised**. Verified instead:

- the proxy routes return `configured: false` with a clear message (no crash);
- address component mapping is covered by unit tests (`tests/enhancement.unit.test.ts`);
- the missing-key error path throws a typed `PlacesError` with `code = "not_configured"`;
- manual address entry, twin-address saving and approval were verified end to end.

## 8. Cost control

- Keep the debounce and 3-character minimum.
- Use the built-in cache; avoid adding autocomplete to non-address fields.
- Set a daily quota cap in Google Cloud (e.g. the expected registrations × 6 requests + headroom).
- Monitor billing alerts; the proxy returns a user-friendly message on 429 rather than retrying.
