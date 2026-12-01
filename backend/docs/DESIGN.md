# Design Notes

## 1. Architectural principles

1. **The database is the source of truth.** Departments, sections, subsections, floors, stores, translations and catalogue data live in MySQL. Frontend components never contain departmental lists.
2. **Server-side enforcement.** Dependent dropdowns are a convenience; every write re-validates the hierarchy, activity status and permissions on the server.
3. **Additive evolution.** The enhancement migration only adds tables/columns and indexes. Existing columns (`currentAddress`, `permanentAddress`, `state`, `district`, `pincode`, `departmentId`, `sectionId`) remain, so older exports, reports and API clients keep working.
4. **Graceful degradation.** Google Places and Cloud Translation are optional. Without keys, address fields stay fully usable manually and the curated Kannada dictionary is used.
5. **Least privilege for secrets.** Both Google keys are read only on the server; the browser talks to `/api/places/*` and `/api/translations/*` proxies.

## 2. Data model

### Addresses

Each employee and registration stores **two** structured address blocks:

```
presentHouse … presentPlaceId, presentLatitude, presentLongitude
permanentHouse … permanentPlaceId, permanentLatitude, permanentLongitude
sameAsPermanent
```

The legacy single-line columns are composed (`house, street, area, village, city, district, state, pincode, country`) whenever structured data is supplied. This keeps the profile PDF, exports and directory unchanged while adding precise data.

`resolveAddressPayload()` centralises the rules:

- if `sameAsPermanent`, the permanent block is authoritative;
- on edit, stored permanent data is reused when the flag is set but permanent fields were not submitted;
- when a structured block was submitted, blank fields clear the column (explicit null) rather than silently retaining old values.

### Organisation

```
Location (store)
  └─ Floor
Department (optional store + floor)
  └─ EmployeeSection
      └─ Subsection
Employee → departmentId, sectionId, subsectionId, floorId, locationId
```

`EmployeeDepartmentAssignment` stores the current assignment snapshot (one row per employee). `DepartmentAssignmentHistory` stores each change with a human-readable `fromPath`/`toPath`, the acting user and a reason. History labels are denormalised so renaming or deactivating a department does not rewrite history.

### Validation

`resolveOrgAssignment()` is the single arbiter:

- loads the subsection → section → department chain and infers missing parents;
- rejects a subsection that belongs to a different section/department;
- rejects inactive records for **new** assignments, while allowing an existing inactive value to remain during unrelated edits (`existing` argument);
- enforces department ↔ store/floor consistency;
- rejects a floor that belongs to a different store.

Changing a parent (store/department/section) clears the stale child unless a new child is provided, preventing impossible combinations.

### Translations

`Translation (locale, key, value, source, reviewed)` is unique on `(locale, key)`. Reading a locale merges the typed code dictionary with database rows, so an administrator can override any string without a deployment. Google-generated values are stored with `source = google` and `reviewed = false`.

## 3. Interface design

### Registration form

- Nine sections in a persistent side rail (compact step grid on mobile).
- Clear section header, progress bar and percentage.
- Two-column field grid on desktop, single column on phones.
- Every address block starts with a search field; the structured fields remain visible so users can always type the address.
- Hidden coordinates/Place ID details are available for verification without cluttering the form.
- Errors are announced inline, the first invalid field is scrolled into view, and server field errors map back to the owning section.
- Unsaved-change warning via `beforeunload`; drafts restore text only (never photographs).

### Organisation manager

- Left: searchable department list with counts and store filter.
- Right: selected department with sections, subsections, counts and actions.
- Separate floor management card and transfer card.
- Destructive actions use confirmation dialogs; in-use records are refused by the API with an explanatory message.
- All actions refresh from the server; no optimistic fake state.

### Language

- Switcher available on login, registration and the dashboard top bar.
- Locale is written to `bsc_locale` (first-party cookie), applied immediately through React context, and persisted to `users.language` for signed-in staff.
- `<html lang>` is updated and the Kannada font stack is applied; longer Kannada labels wrap rather than clip.

## 4. Performance choices

- Four parallel database queries build the full hierarchy with employee counts; no per-department queries.
- Places autocomplete/details responses cached for 10 minutes (bounded to 500 entries) and requests debounced client-side.
- Translation dictionaries resolved once per request (`React.cache`) and merged with a single query.
- List endpoints retain server-side pagination.
- Approval and transfer use transactions with row locks; the employee update and transfer both write history atomically.

## 5. Security choices

- Google keys server-side only; the browser never receives them.
- Translation UI strings only — no employee personal data is sent to Google.
- New write endpoints inherit the shared `handler()` wrapper (CSRF/origin check, no-store responses, error mapping) and `requireApiUser(permission)` checks.
- Organisation changes and transfers are audited with actor, entity and details.
- Addresses are treated as personal data: only visible to authenticated HR users within their location scope; QR payloads still contain only a random token.

## 6. Known design trade-offs

- Structured address columns duplicate the legacy line. This is deliberate for backward compatibility; a later migration could drop the legacy columns after all consumers are updated.
- Assignment history stores path labels to remain readable after renames. Department IDs are also kept for reporting.
- The i18n dictionary is code-based with database overrides, not a runtime translation service. This guarantees offline correctness and avoids sending UI text on every request.
- In-memory caches/rate limits are per-process; a multi-instance deployment needs Redis (documented).
