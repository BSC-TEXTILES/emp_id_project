# Security Audit Fixes — BSC Textiles HRMS

**Date:** 2026-12-11
**Scope:** all 23 findings (SEC-01 … SEC-23) from the "Security Audit Report — BSC Textiles HRMS".
**Result:** all 23 are fixed in the working tree. Nothing is committed yet.

The fixes are small and targeted. Existing HRMS workflows still work: QR-card verification, the employee portal, salary documents, loans, users and teams, and exports.

---

## Status of every finding

| ID | Sev | Finding | Status | Fix (files) |
|----|-----|---------|--------|-------------|
| SEC-01 | Critical | Cross-location employee overwrite via CSV/ZIP import | Fixed | Employee lookup during import is limited by `employeeWhereFor(user)`. A location-scoped user moving a record to a location outside their scope gets 403. `routes/employees/import.ts` |
| SEC-02 | High | Unauthenticated employee photo / identity leak | Fixed | Needs a signed-in user or a valid, active, unrevoked QR token (`?token=`, used by the public verify page). Staff need a staff permission plus data scope; otherwise they get a neutral placeholder. Unknown IDs return a generic placeholder. `routes/employees/id/photo.ts` |
| SEC-03 | High | Unauthenticated SSE event stream | Fixed | `/api/events` returns `401` JSON without a session. Events are filtered by the user's location scope. `routes/events.ts` |
| SEC-04 | High | Employee Portal fell back to an arbitrary employee | Fixed | The "first employee" fallback is removed. The portal resolves only the user's linked employee (by ID, then linked record, then email), otherwise 404. PF/ESI, bank (masked only) and QR token are the user's own. `routes/employee-portal/dashboard.ts` |
| SEC-05 | High | Bank verification without scope / section guard | Fixed | Adds `requireSection(user,"salary","edit")`, employee ID validation and `assertEmployeeIdInScope`. The encrypted account number is stripped from the response. `routes/bank/employeeId/verify.ts` |
| SEC-06 | High | Registrations export bypassed data scope | Fixed | `narrow(where, registrationWhereFor(user))`. `routes/exports.ts` |
| SEC-07 | High | Salary document replacement IDOR; GET without permission checks | Fixed | Replacement checks `assertEmployeeIdInScope` on the document being replaced. History and ZIP GETs need `salary_docs.view` or `employees.view`; single-document GET keeps `canAccessDoc` plus scope. `routes/salary-docs/documents.ts` |
| SEC-08 | High | User/team management: cross-location and role-tier escalation | Fixed | `assertCanManageUser` now (1) protects Super Admin accounts, (2) blocks location-scoped admins from users outside their locations, (3) **new:** blocks managing any user whose role has access the actor lacks (so no resetting a higher admin's password). All 6 call sites pass the target location and `await` it. Create/update checks the assigned location; team membership checks member locations. `lib/access.ts`, `routes/users.ts`, `routes/users/id.ts`, `routes/users/id/password.ts`, `routes/users/id/access.ts`, `routes/users/id/data-scope.ts`, `routes/teams.ts` |
| SEC-09 | High | SSRF via `token_uri` in a Service Account JSON | Fixed | `token_uri` must be a Google OAuth2 endpoint (`https://oauth2.googleapis.com/token` or `https://accounts.google.com/o/oauth2/token`). This is checked on save (422) and again before every token fetch. `routes/salary-docs/sheets.ts`, `lib/salary-docs/google-sheets.ts` |
| SEC-10 | High | Employee ID enumeration with name/reference leak | Fixed | Limited to 30 requests per minute per IP. Anonymous callers get only "assigned"/"reserved", never the name or reference number. `routes/employees/check-id.ts` |
| SEC-11 | Medium | `accountNumberEncrypted` in bank API responses | Fixed | Stripped from GET, PUT and verify responses. `routes/bank/employeeId.ts`, `routes/bank/employeeId/verify.ts` |
| SEC-12 | Medium | Excel formula injection in the EMI register | Fixed | Employee number, name and remarks go through `sanitizeFormulaInjection` (`=`, `+`, `-`, `@`, tab, CR are prefixed with `'`). `lib/loans/emi-register.ts` |
| SEC-13 | Medium | Salary upload: no magic-byte/malware check; no `nosniff`/CSP | Fixed | Uploads go through `saveUploadedFile` (magic-byte check, active-content rejection, malware heuristics, 15 MB cap, `0600` files). The **detected** MIME type and size are stored, not the client's claim. Downloads send `X-Content-Type-Options: nosniff` and a restrictive CSP. `routes/salary-docs/documents.ts` |
| SEC-14 | Medium | Salary folder modify/delete IDOR | Fixed | PATCH and DELETE check employee scope and the folder's location code against the user's locations. `routes/salary-docs/folders.ts` |
| SEC-15 | Medium | Loan import batch source and error report leak | Fixed | Restricted users see and download only batches they uploaded (history, source file, error report). `routes/loans/excel.ts` |
| SEC-16 | Medium | Universal Images API without employee scope | Fixed | `assertEmployeeIdInScope` on GET, list, POST, PATCH and DELETE for the `employees` module. `routes/images/index.ts` |
| SEC-17 | Medium | Unauthenticated, unthrottled error reporting; weak redaction | Fixed | 40 requests per minute per IP (the global limiter also applies); every field is length-capped and numbers are checked. Redaction now also covers DB URIs, session cookies, Aadhaar-like and PAN-like values. `routes/error-tracking/report.ts`, `lib/error-tracker.ts` |
| SEC-18 | Medium | `adaptiveRateLimiter` unused; `X-Forwarded-For` spoofing | Fixed | Middleware now runs the limiter on every request. **New:** `lib/security/client-ip.ts` takes the XFF entry added by our own proxy (right-most, or `TRUST_PROXY_HOPS` from the right) instead of the client-controlled left-most one. It is used by `clientIp`, the limiter, session metadata and loan-recovery audit. Login is also limited per account (20 per 15 min) as well as per IP and account. `frontend/src/middleware.ts`, `lib/http.ts`, `lib/security/rate-limiter.ts`, `lib/auth.ts`, `routes/auth/login.ts`, `routes/loan-recovery/_shared.ts` |
| SEC-19 | Low | Birthday wishes without scope check | Fixed | `assertEmployeeIdInScope` on GET and POST. `routes/employees/id/wishes.ts`, `routes/birthdays/wishes.ts` |
| SEC-20 | Low | Regex SVG sanitizer bypassable | Fixed (defence in depth) | Checks run on the raw text and on an entity-decoded copy, and now also block `animate`, `set`, `handler` and `listener`, self-closing tags and `attributeName` URIs. Stored SVGs are always served with `Content-Security-Policy: …; sandbox` and `nosniff`, so a bypass cannot run script. `lib/images/universal-image.ts`, `routes/images/index.ts` |
| SEC-21 | Low | `assertSameOrigin` trusted `x-forwarded-host`; refresh cookie `sameSite` | Fixed | `x-forwarded-host` is used only when `TRUST_PROXY=true`. The refresh cookie is `sameSite: "strict"`. `lib/http.ts`, `lib/auth.ts` |
| SEC-22 | Low | Hardcoded demo passwords; plaintext fallback in `decryptSecret` | Fixed | The login page has no built-in passwords (demo cards appear only with `SHOW_DEMO_LOGIN=true` and env-provided passwords). **New:** `decryptSecret` returns `null` for anything not in `v1:iv:tag:data` form. The main DB was checked first: there are 0 legacy plaintext values in any encrypted column. `frontend/src/app/login/page.tsx`, `lib/crypto.ts` |
| SEC-23 | Low | Public tracking exposes HR/selection remarks | Fixed | `remarks` is always `null` on the public endpoint, and the employee tracking ID no longer exposes the registration reference. `routes/public/track.ts` |

Paths without a prefix are under `backend/`.

## Other change made during verification

- **Export rate limit raised from 5 to 20 per minute.** At 5 per minute a normal HR user downloading a few reports in a row was blocked (the API test suite hit the same 429). Exports keep their own counter, separate from report *views*. `backend/lib/security/rate-limiter.ts`

## Deployment settings

| Variable | Default | Set it when |
|----------|---------|-------------|
| `TRUST_PROXY` | off | The app sits behind a reverse proxy that sets `X-Forwarded-Host` (otherwise the `Host` header is used for the same-origin check). |
| `TRUST_PROXY_HOPS` | `1` | More than one trusted proxy appends to `X-Forwarded-For`. |
| `SHOW_DEMO_LOGIN` | off | Only on demo systems; needs `SEED_ADMIN_PASSWORD` / `SEED_HR_PASSWORD`. |

## Verification (2026-12-11)

| Check | Result |
|-------|--------|
| `npm run typecheck` (backend + frontend) | 0 errors |
| `npm run lint` | 0 errors (109 warnings, all already there: unused vars, `<img>` usage) |
| Vitest, unit and DB suites (shadow DB) | 24 files, 177 tests passed, including the new `backend/tests/security-audit.unit.test.ts` (7 tests: client IP, `decryptSecret`, formula injection, redaction) |
| HTTP integration suites (server and tests both on `bsc_hrms_shadow`) | 69 / 70 passed. The 1 failure is test data: the test logs in as `hr@bsctextiles.com` with a fixed password that the shadow DB's HR account does not use. Not a code fault. |
| Loan Management HTTP smoke test | 46 / 46 passed |
| `npm run build` | Succeeded |
| Live probes | `/api/events` returns 401 without a session. `/api/employees/{id}/photo` returns 401 without a session or token, and 401 with a wrong token. `check-id` shows no name anonymously. Flooding error reports returns 429 after the limit. |
| Main database `bsc_hrms` | Not touched by any test (36 employees, 2 users before and after) |
