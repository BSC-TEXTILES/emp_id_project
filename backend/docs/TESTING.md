# Testing Report

Date: 30 November 2026 · Environment: Windows 11, Node.js, MySQL 8, production build (`npm run build` → `npm start`) on `http://127.0.0.1:3000`.

## 1. Automated checks

| Check | Command | Result |
| --- | --- | --- |
| TypeScript strict compile | `npx tsc --noEmit` | Passed, 0 errors |
| Production build | `npm run build` | Passed (all routes compiled, 40 routes) |
| Unit tests | `npx vitest run tests/unit.test.ts tests/enhancement.unit.test.ts` | 20/20 passed |
| API integration tests | `npx vitest run tests/api.integration.test.ts tests/enhancement.integration.test.ts` | 58/58 passed |
| Full suite | `npx vitest run` | **78/78 passed** |
| Migration | `npx prisma migrate deploy` | Applied `20261130120000_org_addresses_i18n` successfully |
| Catalogue seed | `npm run db:catalog` / `npm run db:seed` | 23 departments, 49 sections, 96 subsections; re-run created 0 duplicates |

Test data is created by the tests and cleaned up afterwards. Database after the final run: 0 employees, 0 registrations, 0 assignments, 0 history rows, 2 seeded users, 27 departments, 96 subsections, 207 translation rows.

## 2. Acceptance test matrix

| # | Test case | Result | Evidence / method |
| --- | --- | --- | --- |
| 1 | Google Address Autocomplete returns genuine suggestions | **Not verified live** — no Google key in this environment | Proxy returns `configured:false`; component mapping unit-tested; live checklist in `docs/GOOGLE_MAPS.md` |
| 2 | Address selection populates available fields | **Not verified live** (same reason) | `mapAddressComponents` unit test covers all mapped fields, coordinates and Place ID |
| 3 | Same as Permanent Address copies and synchronises | **Passed** | Unit test (`same-as-permanent` copy) + integration test (stored present values equal permanent values) |
| 4 | Unchecked → present address independently editable | **Passed** (logic) | Unit test stores distinct present/permanent values; UI enables inputs when unchecked (not browser-automated) |
| 5 | Department selection shows its sections | **Passed** (logic/API) | Client filters by `departmentId`; integration rejects cross-department section |
| 6 | Section selection shows its subsections | **Passed** (logic/API) | Client filters by `sectionId`; integration rejects mismatched subsection |
| 7 | Inactive department excluded from new assignments | **Passed** | Integration: deactivate → registration returns 422; hierarchy API also filters |
| 8 | Employee registration saves a valid record | **Passed** | Integration: submit → reference number → approval → employee with addresses/org |
| 9 | Employee editing updates information correctly | **Passed** | Integration: PATCH skills, addresses preserved, department retained |
| 10 | Kannada selection switches the interface | **Passed** (rendered HTML) | `/register` and `/dashboard` with `bsc_locale=kn` contain Kannada strings and `lang="kn"` |
| 11 | English selection switches back | **Passed** | Default rendering is English; preference API switches back |
| 12 | Page refresh retains language | **Passed** (mechanism) | Cookie is read by the server on every request; profile language re-applied at login |
| 13 | Google API failure → graceful fallback | **Passed** (unconfigured path) | Endpoint returns 200 with notice; all fields remain editable. Quota/timeout paths implemented and unit-typed but not triggered live |
| 14 | Invalid department assignment rejected by backend | **Passed** | 422 with field error for mismatched subsection/section/department |
| 15 | Unauthorized API access denied | **Passed** | 401 unauthenticated hierarchy/translations; 403 missing CSRF signal |
| 16 | Responsive layout across devices | **Passed for checked pages** | Headless Chromium at 390×844 and 1440×900: `/register` (English and Kannada) and `/dashboard/departments` had `scrollWidth` ≤ viewport and 0 off-viewport controls. Full device matrix not tested |
| 17 | Duplicate submission prevented | **Passed** | Submit button disabled while saving; server rejects duplicate mobile (409) |
| 18 | Database migration preserves existing data | **Passed with caveat** | Migration only adds tables/columns; existing users, roles, masters and settings survived. No employee rows existed at migration time |

## 3. Coverage highlights

### Unit (`tests/unit.test.ts`, `tests/enhancement.unit.test.ts`)

- Crypto round-trip, masking, hashing.
- Every English i18n key has a non-empty Kannada value; keys match exactly.
- Address read/write/compose, `sameAsPermanent`, independent twin addresses, stored-permanent fallback.
- Google address component mapping and country default.
- Missing Google Maps / Translation keys raise typed configuration errors.
- Existing validation/employee-code/format helpers.

### Integration (`tests/api.integration.test.ts`, `tests/enhancement.integration.test.ts`)

- Authentication, wrong password, CSRF, unauthenticated access, logout invalidation.
- Public registration with/without photo, duplicate prevention, approval, double approval, QR PNG/PDF, regeneration/revocation.
- Document upload, preview, type rejection, verification, versioning.
- CSV/XLSX/PDF exports, RBAC denials, location scoping, notifications, settings, page rendering.
- Organisation catalogue contents and absence of duplicates.
- Department/section/subsection creation, duplicate rejection, safe deletion refusal (409).
- Invalid/inactive assignment rejection.
- Twin-address persistence through approval, server-side same-as-permanent, preservation on unrelated edits.
- Transfer with history and audit.
- Language profile/cookie persistence, Kannada HTML, manual translation override applied to rendered page.
- Places proxy graceful response and invalid place ID validation.

## 4. Browser viewport checks (headless Chromium, 30 Nov 2026)

| Page | Viewport | Horizontal overflow | Off-viewport controls | Notes |
| --- | --- | --- | --- | --- |
| `/register` (EN) | 390×844 | No (`scrollWidth` 373) | 0 of 20 | 20 form controls rendered |
| `/register` (KN) | 390×844 | No (`scrollWidth` 373) | 0 of 20 | `lang="kn"`, Kannada heading, Noto Sans Kannada font active |
| `/register` (KN) | 1440×900 | No (`scrollWidth` 1423) | 0 | Submit button visible |
| `/dashboard/departments` | 390×844 | No (`scrollWidth` 373) | 0 | Department list and floor card present |
| `/dashboard/departments` | 1440×900 | No (`scrollWidth` 1423) | — | Department list and floor card present |
| `/login` | 390×844 | No (`scrollWidth` 373) | 0 | Language switcher no longer overlaps the brand; role credential panel expanded |

One-click login was exercised in the browser: clicking **Use** on the Super Admin card filled `admin@bsctextiles.com` and its password, focused the password field, and **Sign in to Dashboard** reached `/dashboard` with no console errors.

These checks detect layout overflow only; they do not replace a design review on physical devices.

## 5. Security testing

| Test | Result |
| --- | --- |
| CSRF: mutation without origin/requested-with | 403 |
| Unauthenticated API | 401 |
| Missing role permission | 403 (existing suite) |
| Location-scoped access | 403 (existing suite) |
| Rate limiting | Observed 429 on repeated login/registration during test development |
| Masked Aadhaar/PAN in list/detail APIs | Verified (existing suite) |
| Encrypted at rest | Verified by decrypt/mask tests |
| Google keys never exposed | Browser only calls `/api/places/*`; keys read server-side |

## 6. What was **not** tested (explicit limitations)

- **Live Google Places suggestions and live Cloud Translation generation** — no API keys were configured.
- Real browser interaction: clicking through the nine-step form, the language switcher control, the organisation manager dialogs, print dialogs, camera QR scanning.
- Physical devices and tablets; only two Chromium viewport widths were checked for horizontal overflow.
- Accessibility audit tooling (Lighthouse/axe); ARIA/keyboard behaviour was implemented but not tool-verified.
- Load testing / concurrency beyond two simultaneous requests; transaction locks are implemented but not stress-tested.
- Email/SMS notifications (not implemented).
- Complete Kannada coverage of every module table/report (core surfaces only).

## 7. Reproducing

```bash
npm run db:deploy
npm run db:seed
npm run build
npm start
# second terminal
npx tsc --noEmit
npx vitest run
```

The integration suite needs the server on `127.0.0.1:3000`; each client uses a random `x-forwarded-for` so the in-memory rate limiter does not block repeated runs.
