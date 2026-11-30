# Product Requirements — BSC Textiles HRMS (Enhancement Release)

## 1. Purpose

Extend the existing employee management system for a textile and retail business so that:

- employees can register with accurate, structured addresses found through Google Maps;
- the business can model its real **Store → Floor → Department → Section → Subsection** organisation;
- HR can manage that organisation, transfer employees safely and keep history;
- the interface works in **English and Kannada**;
- all existing security, document, QR and reporting functionality keeps working.

## 2. Users

| Actor | Needs |
| --- | --- |
| Prospective employee (public) | Register without credentials, find an address quickly, correct mistakes before submitting |
| HR Executive | Register/edit employees, assign departments, upload documents, scan QR |
| HR Admin | Review/approve registrations, manage organisation, transfer employees, export reports |
| Super Admin | Manage users, settings, audit logs, translations |
| Location Manager | Read-only access scoped to an assigned store |

## 3. Functional requirements and status

### 3.1 Google Address Autocomplete — implemented

| Requirement | Status |
| --- | --- |
| Suggest genuine locations while typing | Implemented via server-side Google Places (New) proxy; live verification blocked by missing API key |
| Searchable dropdown with keyboard navigation | Implemented (↑/↓/Enter/Esc, ARIA combobox/listbox) |
| Populate house, street, area, village, city, district, state, PIN, country, latitude, longitude, Place ID | Implemented and unit-tested for component mapping |
| Prioritise India without restricting elsewhere | `regionCode: "in"` bias only; no `includedRegionCodes` restriction |
| Debouncing, cancellation, loading, errors | 350 ms debounce, `AbortController`, loading indicator, inline warnings |
| Quota management | 10-minute in-memory cache, per-IP rate limit (120/min), clear quota error |
| Manual entry fallback | All fields editable; explicit notice when Google is unavailable/not configured |
| No dummy/mock production data | Suggestions come only from Google; no hardcoded places |

### 3.2 Permanent and present addresses — implemented

- Two separate structured address sections with all fields.
- “Same as permanent address” copies values, disables present inputs, keeps them synchronised, and allows independent editing when unchecked.
- Server-side enforcement of the flag; stored values survive unrelated edits.
- Works in public registration, HR registration and employee editing.
- Both legacy single-line address columns are kept in sync for reports/PDFs.

### 3.3 Textile department catalogue — implemented

- 29 catalogue rows in the specification collapse to 23 unique departments, 49 sections and 96 subsections; seeded idempotently into MySQL with English and Kannada names.
- No hardcoded department lists in frontend components; all dropdowns read from the database.
- Duplicate prevention by database unique constraints and seed checks.

### 3.4 Dynamic dependent selection — implemented

Store → Floor → Department → Section → Subsection, with dependent resets, searchable dropdowns, server-side validation of every parent/child relationship, and rejection of inactive records for new assignments.

### 3.5 Department management module — implemented

Create/rename/activate/deactivate departments, sections, subsections and floors; assign stores/floors; employee counts; search and store filter; safe deletion (in-use records return HTTP 409); employee transfer with assignment history; audit logging.

### 3.6 Multilingual support — implemented for core surfaces

- EN/KN dictionary (248 keys, all with Kannada values), language switcher on login, registration and dashboard shell, cookie + profile persistence, instant switching.
- Kannada names for master data.
- Google Translation generation endpoint with caching and review flag.
- Coverage gap: module-specific tables/reports/settings labels remain English (documented in README and docs/TESTING.md).

### 3.7 Database and performance — implemented

New tables and columns with foreign keys, unique constraints and indexes; server-side pagination retained; transactional approval and transfer; no N+1 queries in the hierarchy loader (four queries); translation cache in the database; Places cache in memory.

### 3.8 Security — implemented

Server-side authorization on every new endpoint, hierarchy validation on the server, CSRF protection, input validation, rate limiting, encrypted sensitive fields, server-only Google credentials, audit history.

### 3.9 UI/UX — implemented

Professional nine-section registration form, consistent spacing, accessible controls, inline validation, loading states, unsaved-change warning, duplicate-submission prevention, responsive layout for mobile/tablet/desktop.

## 4. Non-functional requirements

| Requirement | Status |
| --- | --- |
| Production build succeeds | Verified (`npm run build`) |
| TypeScript strict compile | Verified (`npx tsc --noEmit`) |
| Existing functionality preserved | Existing 49 tests still pass; existing API paths unchanged |
| Existing data preserved | Additive migration only; no destructive statements |
| Automated tests | 78 tests passing |
| Performance measured | Done on the production build (see docs/PERFORMANCE.md); no pre-change baseline existed |
| Accessibility | Semantic labels, ARIA combobox/listbox, keyboard support, colour-contrast maintained |
| Documentation | README, PRD, DESIGN, MEMORY, API, schema, Google guides, user guides, testing/security/performance reports |

## 5. Explicitly out of scope

- Payroll processing, attendance capture and leave workflows (navigation placeholders exist only in the catalogue, not as modules).
- Real email/SMS delivery.
- Browser automation/E2E tests and camera-based QR scanning in CI.
- Deployment to a public host in this delivery.
