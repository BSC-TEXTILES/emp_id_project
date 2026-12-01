# Project Memory

Operational notes for maintainers and future agent sessions. This file records **decisions and verified facts**, not requirements.

## Environment (this workspace)

- Windows 11, project at `E:\emp_id_card`, Git Bash shell.
- MySQL 8 at `127.0.0.1:3306`, databases `bsc_hrms` and `bsc_hrms_shadow`.
- MySQL binaries: `/c/Program Files/MySQL/MySQL Server 8.0/bin/`.
- App database user: `bsc_app` (password in `.env`; never commit it).
- Production server used for testing: `npm start` on `127.0.0.1:3000` (Next.js standalone process). `npm run dev` also uses port 3000.
- The database layer is plain `mysql2/promise` (`backend/database/connection.ts` and `mysql-client.ts`); there is no schema code-generation step.

## Commands

```bash
npm run dev / build / start
npm run db:migrate                       # apply pending SQL migrations
npm run db:seed                          # idempotent; also seeds catalogue + translations
npm run db:catalog                       # catalogue only
npm run db:setup                         # migrations + seed (also runs automatically during build)
npm test                                 # requires a running server on 127.0.0.1:3000
npm run lint                             # ESLint 9 flat config (eslint.config.mjs)
npx tsc --noEmit
```

Migrations are plain `.sql` files in `backend/database/migrations/`, applied in filename order by `backend/database/migrate.ts`. Applied filenames are recorded in the `schema_migrations` table. To change the schema, add the next numbered file (for example `010_<name>.sql`); never edit or rename a migration that has already been applied.

## Migrations

| Migration | Contents |
| --- | --- |
| `001_baseline.sql` | Initial schema: roles, users, sessions, employees, registrations, documents, QR, audits, masters, settings |
| `002_loans.sql` | Loans, installments, loan audit events and loan documents |
| `003_birthday_management.sql` | Birthday notifications and wishes |
| `004_registration_documents_additional_info.sql` | Registration documents plus additional registration/profile fields |
| `005_rbac_teams_module_access.sql` | Teams and role/team/user module access |
| `006_deletion_management.sql` | Deletion audit fields and delete grants |
| `007_user_data_scope.sql` | Per-user record-level data scopes |
| `008_profile_sections_download_print.sql` | Section-level profile access and download/print grants |
| `009_refresh_tokens.sql` | Persistent refresh-token rotation |

## Schema facts

- 30 application tables; applied migrations are tracked in `schema_migrations`.
- `Employee.registrationId` exists but remains unused/null; the profile displays `registration.referenceNo`.
- Legacy address columns (`currentAddress`, `permanentAddress`, `state`, `district`, `pincode`) are composed from structured addresses by `resolveAddressPayload()`.
- Department assignments are snapshots in `employee_department_assignments` (unique `employeeId`) plus `department_assignment_history` (denormalised `fromPath`/`toPath`).
- Unique constraints: department name, section `(name, departmentId)`, subsection `(name, sectionId)`, floor `(locationId, name)`, translation `(locale, key)`.
- Employee has extra indexes on `sectionId` and `subsectionId`.

## Application conventions

- Every API route uses `handler()` from `src/lib/http.ts` (CSRF/origin, error mapping, no-store) and `requireApiUser(permission)`.
- Permission keys are seeded in `database/seeds/seed-database.ts` (CLI wrapper: `database/seeds/seed.ts`); roles: `SUPER_ADMIN`, `HR_ADMIN`, `HR_EXECUTIVE`, `LOCATION_MANAGER`.
- Master-data permission is `masters.manage`; the organisation module and its API use it.
- Employee transfers use `POST /api/employees/:id/transfer` and require `employees.edit`.
- Places proxy endpoints are public but rate limited (registration is public).
- i18n: `getI18n()` on the server, `useI18n()` in client components, `I18nProvider` in the root layout. Dictionary lives in `src/lib/i18n/dictionary.ts`; DB overrides in `translations`.
- Locale cookie: `bsc_locale`; session cookie: `bsc_session`.
- Registration form uses a **9-step** layout; the draft key is `bsc-registration-draft-v2` (text only).

## Testing notes

- `vitest.config.ts` maps `@` to `src` (needed because unit tests import modules that use path aliases).
- Integration tests talk to a running server; each test `Client` uses a random `x-forwarded-for` so the in-memory rate limiter does not block repeated runs. Without this, login (8/15 min) and public registration (10/hour) limits fail the suite.
- Test data is created by the tests and removed in `afterAll`; tests use unique mobile numbers/names.
- Current suite: 78 tests (8 + 12 unit, 41 + 17 integration). Last run: all passing.
- Google live calls are not covered because no API keys are configured in this environment.

## Startup self-healing

- `ensureDbSynced()` in `backend/lib/db.ts` runs on module load and adds any missing auth columns/tables without dropping data.
- If the `users` table is missing, it applies the numbered SQL migrations.
- If the `users` table is empty, it imports `database/seeds/seed-database.ts` and seeds roles, permissions, master data, catalogue and the two `SEED_*` accounts. `handler()` awaits the sync, so the first request waits for the schema and the seed instead of failing on missing tables.
- Production seeding never uses the built-in demo passwords. A `SEED_*_PASSWORD` with 12+ characters is used when set; when it is missing and the account does not exist yet, a strong password is generated and printed once in the server log (`[seed] ... generated password: ...`). Sign in with it and change it in Settings.
- An existing account's password is replaced in two cases only: `SEED_RESET_PASSWORDS=true` (an explicit reset on this restart), or a `SEED_*_PASSWORD` with 12+ characters is configured while the account has never signed in (`lastLoginAt` is null). The second rule is the recovery path for a deployment whose generated password was never recorded — set the variable and restart. It stops applying after the first sign-in, so a live password is never overwritten by a stale environment variable.
- A `SEED_*_PASSWORD` shorter than 12 characters is ignored and logged as `[seed] ... must be at least 12 characters`.
- `SEED_RESET_PASSWORDS=true` resets the two seeded accounts to the `SEED_*` passwords (and clears lockouts) on every startup, so a locked-out deployment can be recovered by setting the env vars and restarting — no shell needed. Leave it unset/false otherwise. `SKIP_DB_SETUP=true` disables migrations and the startup seed entirely.
- A stored hash that the verifier cannot read returns `503` with the reason in the server log, instead of a misleading `401 Invalid email or password`.
- The login page's demo-credentials panel is opt-in via `SHOW_DEMO_LOGIN=true` and only lists passwords that still verify against the stored hash, so it cannot cause a `401`.

## Database credentials

- `getDatabaseConfig()` (`backend/config/database.ts`) trims values and strips one layer of wrapping quotes, then builds `passwordCandidates` from `DB_PASSWORD` (raw and percent-decoded) and from `DATABASE_URL` (decoded and raw, which tolerates an unencoded `@`). The pool starts at candidate 1 and rotates through the rest on `ER_ACCESS_DENIED_ERROR`, so a stale copy in one of the two variables cannot lock the app out.
- `allowPublicKeyRetrieval` is enabled for loopback hosts: MySQL 8's `caching_sha2_password` needs the server RSA key on a non-TLS connection, and without it mysql2 fails before the password is even checked. Remote databases need `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` (or TLS).
- When every candidate is rejected, the log names the user, host, database, which credential keys are set (lengths only, never values) and what to change. Startup schema-sync failures are logged once and then every 25th attempt, because each request retries the sync.

## Build

- `npm run build` runs `scripts/build.mjs`, which sets `SKIP_DB_SETUP=true`, builds the frontend and publishes the standalone output. It has no devDependency requirements (hosting installs production packages only) and never needs database access; the runtime applies migrations and the seed.
- The root `.env` is the single source of truth. Next.js also auto-loads `frontend/.env*` at build/start time, which overrides the root file, so deployment settings must not be duplicated there (an old copy is kept as `frontend/.env.hostinger-backup`, which Next does not load).

## Known gaps / cautions

- Google Places and Translation keys are absent: live suggestions/generation were not verified. Fallbacks and error paths were verified.
- Full-app Kannada coverage is partial (core chrome, login, registration, dashboard title, organisation module).
- Rate limiting and Places cache are in-process.
- `APP_SECRET` rotation breaks existing encrypted Aadhaar/PAN/bank data.
- Never drop the database or delete rows from `schema_migrations` on a live system; take a backup first and add new additive migrations instead.
- The catalogue seed updates only missing Kannada names/sort orders; it does not rename existing departments.
