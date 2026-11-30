# Google Cloud Translation — configuration and workflow

Kannada (`kn`) and English (`en`) are supported. The interface uses a typed, reviewed dictionary; Google Translation is used only to **generate candidate translations for interface strings**, which are then cached in MySQL and can be reviewed or corrected.

## 1. What is translated

Only static UI strings and business terminology:

- sidebar / navigation, buttons, labels, placeholders
- registration sections and validation messages
- login and registration pages
- department, section and subsection names (via `nameKn` columns)

**Never sent to Google:** employee names, addresses, mobile numbers, email addresses, Aadhaar/PAN, bank details, salaries, documents, or any other personal record.

## 2. Enable the API

1. Google Cloud Console → **APIs & Services → Library → Cloud Translation API** → Enable.
2. Enable billing (translation is billed per character).
3. Create an API key, restricted to **Cloud Translation API** and to the production server IP.
4. Set:

```env
GOOGLE_TRANSLATE_API_KEY="AIza…"
```

Restart the server. Without the key the interface still has full Kannada support from the curated dictionary and any database overrides; the generator returns:

```json
{ "error": "Google Cloud Translation is not configured. Set GOOGLE_TRANSLATE_API_KEY." }
```
with HTTP 503.

## 3. Generating translations

Requires the `settings.manage` permission (Super Admin).

```bash
curl -X POST http://localhost:3000/api/translations/generate \
  -H 'content-type: application/json' \
  -H 'x-requested-with: bsc-hrms' \
  -H 'cookie: bsc_session=…' \
  -d '{"locale":"kn","overwrite":false}'
```

- Translates only keys that have no database row (or all keys with `"overwrite": true`).
- Batches up to 50 strings per API call.
- Stores results with `source = "google"`, `reviewed = false`.
- Returns `{ translated, skipped, reviewRequired: true }`.
- Quota → HTTP 429; other upstream failures → HTTP 502/504 with a clear message.
- Requests time out after 15 seconds per batch.

## 4. Reviewing and overriding

List keys and gaps:

```http
GET /api/translations?locale=kn
```

Save a reviewed value:

```http
POST /api/translations
{ "locale": "kn", "key": "nav.dashboard", "value": "ಮುಖಪಟ್ಟಿ", "reviewed": true }
```

Database values override the code dictionary immediately (no restart) and are stored in `translations` with a unique `(locale, key)` constraint.

Code-level dictionary: `src/lib/i18n/dictionary.ts` (English source of truth, 248 keys, each with a curated Kannada value).

## 5. How users switch language

- Switcher in the dashboard header, login page and registration page.
- Preference stored in `bsc_locale` cookie and `users.language` for signed-in staff.
- Switching is instant (React context) and triggers a server refresh; no logout required.
- Staff sign-in applies their saved language automatically.
- `<html lang>` and a Kannada font stack (`Noto Sans Kannada`, `Nirmala UI`, `Tunga`) are applied; longer labels wrap.

## 6. Verification checklist

1. Set a valid key and run the generate endpoint as Super Admin; confirm rows in `translations` with `source = google`.
2. Open the site in Kannada; check navigation, login, all nine registration sections, address fields and validation messages.
3. Refresh: language persists. Sign out and back in: profile language is applied.
4. Edit one string with `reviewed: true`; confirm the UI uses it immediately.
5. Confirm no employee records are present in any translation request (inspect the server payload only — never log personal data).

## 7. Delivery status in this environment

No Google Translation key was configured, so live generation was **not** executed. Verified instead:

- the missing-key path returns a typed 503 and a clear message;
- the dictionary completeness test asserts every English key has a non-empty Kannada value;
- reviewed Kannada translations are seeded into the database (207 rows at last run);
- cookie/profile persistence, instant switching and Kannada page rendering are covered by integration tests;
- a manual override through `/api/translations` is applied to the rendered page (integration test).

## 8. Cost and privacy

- Cache aggressively — generation is only for missing keys and is a one-off per key.
- Keep the API disabled in normal runtime unless an administrator explicitly triggers generation.
- Use a server-side key restriction; never expose it as `NEXT_PUBLIC_*`.
- Review generated wording for business terminology; machine translation can be literal.
