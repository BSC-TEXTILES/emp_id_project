# Security Report & Controls

## 1. Authentication and sessions

- Passwords: Argon2id (`@node-rs/argon2`, 19 MB memory, time cost 2, parallelism 1). Seeded accounts must be changed immediately.
- Sessions: 256-bit random token, only its SHA-256 hash is stored. Cookie `bsc_session` is `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production.
- Absolute lifetime 12 hours; idle timeout 30 minutes (configurable via `SESSION_IDLE_MINUTES`). The session row is deleted on expiry and on logout; a new login first destroys any stale session.
- Login attempts are limited to 8 per 15 minutes per IP+email. Successful and failed attempts are recorded.
- Inactive/suspended users are rejected at login and on every request.

## 2. Authorization

- Every page uses `requirePageUser(permission)`; every API route uses `requireApiUser(permission)`.
- Permissions are stored in `roles`/`permissions`/`role_permissions` and checked on the server — hiding a button is never the only defence.
- Location managers are additionally scoped by their `locationId` for employee and document access.
- New organisation endpoints require `masters.manage`; transfers require `employees.edit`; translations require `settings.manage`.
- Department assignment does not grant any permission.

## 3. Input validation and injection

- All request bodies are validated with Zod (types, lengths, formats, enums, numeric ranges). Validation errors return 422 with field-level messages.
- Parameterised MySQL queries through `mysql2`; raw SQL is limited to `SELECT … FOR UPDATE` locks with bound parameters.
- Organisation parent/child relationships, record existence and active status are re-validated server-side (`resolveOrgAssignment`).
- Address latitude/longitude ranges, PIN code, Aadhaar (12 digits), PAN, IFSC and account number formats are validated.
- File uploads are validated by magic bytes, extension allow-list, size limit and stored with random names outside the web root.

## 4. CSRF and cross-origin

- All state-changing requests must carry a same-origin `Origin` or the explicit `x-requested-with: bsc-hrms` header.
- API responses are `Cache-Control: no-store`.
- Cookies are `SameSite=Lax`, limiting cross-site submission.
- Verified by integration tests: missing signal → 403.

## 5. XSS and browser hardening

- React escapes all rendered values; user content is never injected with `dangerouslySetInnerHTML` in application code.
- Google suggestions are rendered as text, never HTML.
- Response headers (added in `next.config.ts`, verified on the running production server with `curl -I /login`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera limited to self for QR scanning), HSTS in production.
- External translation/mapping responses are decoded and treated as text.
- A strict Content-Security-Policy is **not** enabled because Next.js injects inline bootstrap scripts; deploy one only after configuring nonces. Documented as a remaining hardening step.

## 6. Sensitive data

- Aadhaar, PAN and bank account numbers encrypted with AES-256-GCM using `APP_SECRET`.
- Masked in lists, profiles and exports; full reveal requires `employees.edit`, is rate-limited by role and written to the audit log.
- Bulk exports never include Aadhaar/PAN/account numbers.
- QR payload contains only a random token; the verify page requires an authenticated HR session.
- Addresses are personal data: API access requires `employees.view` and is location-scoped; QR never exposes them.

## 7. Google credentials

- Both Google keys are read from server environment variables only.
- The browser calls `/api/places/*` and `/api/translations/*`; keys never appear in HTML, JS bundles or responses.
- No `NEXT_PUBLIC_*` Google key exists.
- Recommended restrictions (server IP + specific API) are documented in the Google guides.
- Translation requests contain only UI strings, never employee records.

## 8. Logging and audit

- `audit_logs`: logins, approvals/rejections, employee edits/deletes, transfers, organisation CRUD, document actions, QR changes, sensitive reveals, master changes.
- `employee_activity_logs`: employee timeline including department changes.
- Errors are logged server-side without request bodies or secrets; API responses are generic 500 messages.
- Personal data is not written to application logs by the new code paths.

## 9. Transport and deployment

- Run behind TLS (Nginx/Caddy). Session cookies are marked `Secure` when `NODE_ENV=production`.
- Trust `X-Forwarded-For` only from the reverse proxy (the app uses it for rate limits/audit).
- Keep `APP_SECRET` and database credentials in the server's environment file with restricted permissions; never commit `.env`.
- Rotate Google keys independently; restrict them by IP/API.

## 9a. Login page demo credentials

The login page can show a collapsible **Demo logins by role** panel containing the seeded Super Admin and HR Admin credentials for initial setup and demos. It is **off by default** and appears only when `SHOW_DEMO_LOGIN=true` (for example on a local demo machine). Before rendering, each candidate password is verified against the stored Argon2 hash, so the panel can never advertise a password that fails with `401` (such as one left over after a production seed generated its own password). The panel never contains employee data, and credentials are rendered only for the two seeded staff accounts.

## 10. Verified security tests

| Control | Result |
| --- | --- |
| Unauthenticated API access | 401 |
| Missing permission | 403 |
| CSRF missing signal | 403 |
| Invalid organisation assignment | 422, no write |
| Inactive organisation record | 422, no write |
| Duplicate / double approval | 409 |
| Masked sensitive identifiers | Passed |
| Rate limit | 429 observed |
| Translation management without permission | 401/403 |
| Deleting in-use organisation records | 409 |

## 11. Residual risks and recommendations

1. **Rate limiting is in-process.** Use Redis (or an edge limiter) when running more than one instance.
2. **CSP not enabled.** Add a nonce-based CSP after testing Next.js inline scripts.
3. **No MFA.** Consider TOTP for Super Admin accounts.
4. **Files on local disk.** Use encrypted, backed-up storage; add malware scanning if untrusted users can upload.
5. **`APP_SECRET` rotation** requires re-encrypting sensitive columns first.
6. **No session device management UI**; administrators can revoke all sessions by deleting rows or changing the password (future enhancement).
7. **Google keys were not exercised**, so their restriction/quotas should be validated in the target project.
8. Penetration testing and an accessibility audit are still recommended before public production use.
