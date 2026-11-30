# API Reference

All endpoints are JSON unless noted, return `Cache-Control: no-store`, and are wrapped by a common handler that:

- rejects cross-origin state-changing requests (CSRF) unless a same-origin `Origin` is present or the `x-requested-with: bsc-hrms` header is sent;
- requires an authenticated session (`bsc_session` cookie) and the stated permission;
- maps validation errors to HTTP 422 with a `fieldErrors` object.

Error shape:

```json
{ "error": "Please correct the highlighted fields", "fieldErrors": { "presentPincode": "PIN code must be 6 digits" } }
```

## Authentication

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | public | `{ email, password }`; rate limited 8/15 min per IP+email; sets session + locale cookies |
| POST | `/api/auth/logout` | session | Revokes the database session |
| POST | `/api/auth/change-password` | session | Current + new password |
| PATCH | `/api/preferences/language` | optional | `{ locale: "en" \| "kn" }`; always sets the cookie, updates `users.language` when signed in |

## Public

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/public/registration-options` | public | Active stores, floors, departments, sections, subsections, designations, employment types, managers |
| POST | `/api/registrations` | public | `multipart/form-data`; creates a pending registration; rate limited 10/hour per IP |
| POST | `/api/places/autocomplete` | public | `{ input, sessionToken? }`; 120/min per IP; returns `{ configured, suggestions }` |
| POST | `/api/places/details` | public | `{ placeId, sessionToken? }`; returns structured address |

### `POST /api/registrations`

Form fields include the original registration fields plus:

```
presentHouse, presentStreet, presentArea, presentVillage, presentCity,
presentDistrict, presentState, presentPincode, presentCountry,
presentLatitude, presentLongitude, presentPlaceId,
permanentHouse, … permanentPlaceId,
sameAsPermanent=true|false,
locationId, floorId, departmentId, sectionId, subsectionId,
photo (required file)
```

`currentAddress` is still required; the form composes it from the present address. The server validates the organisation hierarchy, copies permanent→present when `sameAsPermanent` is true, encrypts Aadhaar/PAN/account number, and returns:

```json
{ "id": 12, "referenceNo": "REG-20261130-AB12CD", "status": "PENDING", "message": "…" }
```

HTTP 409 for an existing employee/registration with the same mobile number; 422 for invalid fields or invalid/inactive organisation assignment.

### `POST /api/places/autocomplete`

```json
{ "input": "MG Road Bengaluru", "sessionToken": "b1e2…" }
```

Response when configured:

```json
{
  "configured": true,
  "suggestions": [
    { "placeId": "ChIJ…", "main": "MG Road", "secondary": "Bengaluru, Karnataka, India", "description": "MG Road, Bengaluru, …" }
  ]
}
```

When no key is configured: HTTP 200 `{ "configured": false, "suggestions": [], "message": "Address lookup is not configured…" }`.
Quota → 429; invalid request → 400; upstream failure/timeout → 502/504 with `error` and `code`.

### `POST /api/places/details`

```json
{ "placeId": "ChIJ…", "sessionToken": "b1e2…" }
```

```json
{ "configured": true, "place": { "placeId": "…", "formattedAddress": "…", "latitude": 12.97, "longitude": 77.59,
  "address": { "house": "42", "street": "MG Road", "area": "Shivajinagar", "village": "", "city": "Bengaluru",
               "district": "Bengaluru Urban", "state": "Karnataka", "pincode": "560001", "country": "India",
               "latitude": "12.9716", "longitude": "77.5946", "placeId": "ChIJ…" } } }
```

## Organisation

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/api/org/hierarchy?includeInactive=1` | `masters.manage` | Full store/floor/department/section/subsection tree with employee counts |
| GET | `/api/org/{departments\|sections\|subsections\|floors}` | `masters.manage` | Flat list with counts |
| POST | `/api/org/{entity}` | `masters.manage` | Create |
| PATCH | `/api/org/{entity}` | `masters.manage` | Update; body includes `id` |
| DELETE | `/api/org/{entity}?id=` | `masters.manage` | Refused with 409 when the record is referenced |

Department body: `{ name, nameKn?, code?, storeId?, floorId?, isActive, sortOrder }`.
Section: `{ name, nameKn?, departmentId, isActive, sortOrder }`.
Subsection: `{ name, nameKn?, sectionId, isActive, sortOrder }`.
Floor: `{ name, locationId, isActive, sortOrder }`.

Duplicate names return 409. Deleting a department with employees, registrations, sections, assignments or history returns 409. All changes are audited.

### `POST /api/employees/:id/transfer`

Permission: `employees.edit`. Body (at least one assignment field):

```json
{ "storeId": 1, "floorId": 2, "departmentId": 5, "sectionId": 9, "subsectionId": 14,
  "designationId": 3, "reportingManagerId": 2, "reason": "Floor realignment" }
```

Validates the hierarchy, updates the employee and assignment snapshot in one transaction, writes `department_assignment_history`, an activity entry and an audit entry, and notifies HR. Response:

```json
{ "employeeId": 4, "employeeCode": "BSC0004", "historyId": 7,
  "fromPath": "Sarees › Saree Collection › Silk", "toPath": "Men's Wear › Formal Wear › Shirts" }
```

`GET /api/employees/:id/transfer` returns the history (permission `employees.view`).

## Employees

| Method | Path | Permission |
| --- | --- | --- |
| GET | `/api/employees` | `employees.view` (paginated, filterable) |
| POST | `/api/employees` | `employees.create` |
| GET | `/api/employees/:id` | `employees.view` (masked identifiers, assignment + history) |
| PATCH | `/api/employees/:id` | `employees.edit` |
| DELETE | `/api/employees/:id` | `employees.delete` |
| GET | `/api/employees/:id/photo` | `employees.view` |
| POST | `/api/employees/:id/photo` | `employees.edit` |
| PATCH | `/api/employees/:id/status` | `employees.status` |
| GET | `/api/employees/:id/sensitive` | `employees.edit` (audited reveal) |
| GET/POST | `/api/employees/:id/documents` | `documents.view` / `documents.upload` |
| GET | `/api/employees/:id/qr` | `qr.view` |
| POST | `/api/employees/:id/qr` | `qr.manage` (regenerate/revoke) |
| GET | `/api/employees/:id/qr-card` | `qr.view` (PDF) |

`PATCH /api/employees/:id` accepts the same structured address and organisation fields as registration. Omitted fields are left unchanged; when a parent assignment changes without a new child, the stale child is cleared. An invalid or inactive new assignment returns 422.

## Registrations (HR)

| Method | Path | Permission |
| --- | --- | --- |
| GET | `/api/registrations` | `registrations.view` |
| GET | `/api/registrations/:id` | `registrations.view` (masked identifiers) |
| PATCH | `/api/registrations/:id` | `registrations.review` — `{ action: APPROVE \| REJECT \| CORRECTION, remarks?, employeeCode?, locationId?, departmentId?, sectionId?, subsectionId?, floorId? }` |
| GET | `/api/registrations/:id/photo` | `registrations.view` |

Approval runs in a transaction with row locks, creates the employee, assignment snapshot, photo record, QR token, activity/audit entries and notifications.

## Documents, QR, exports, masters

| Method | Path | Permission |
| --- | --- | --- |
| GET/POST | `/api/documents` | `documents.view` / `documents.upload` |
| GET/PATCH/DELETE | `/api/documents/:id` | `documents.view` / `documents.verify` / `documents.delete` |
| GET | `/api/documents/:id/file` | `documents.view` |
| POST | `/api/scan/resolve` | `scan.use` |
| GET | `/api/exports?report=…&format=csv\|xlsx\|pdf` | `exports.view` |
| GET/POST/PATCH/DELETE | `/api/masters/:type` | `masters.manage` (legacy masters: departments, sections, designations, locations, …) |
| GET/PATCH | `/api/notifications` | `notifications.view` |
| GET/POST/PATCH | `/api/users`, `/api/users/:id`, `/api/users/:id/password` | `users.manage` |
| GET/PATCH | `/api/settings` | `settings.manage` |

## Translations

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/api/translations?locale=kn` | `settings.manage` | Stored rows, missing keys and total key count |
| POST | `/api/translations` | `settings.manage` | `{ locale, key, value, reviewed }` upsert (manual override) |
| POST | `/api/translations/generate` | `settings.manage` | `{ locale: "kn", overwrite?: boolean }`; uses Google Translation, caches rows as unreviewed; 503 when not configured |

## Security behaviour

- Unauthenticated API access → 401; missing permission → 403.
- Missing CSRF signal → 403.
- Location managers are scoped to their store for employee/document access.
- Rate limits: login 8/15 min, public registration 10/hour, Places 120/min per IP.
