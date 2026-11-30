# Project Memory

Operational notes for maintainers and future agent sessions. This file records **decisions and verified facts**, not requirements.

## Environment (this workspace)

- Windows 11, project at `E:\emp_id_card`, Git Bash shell.
- MySQL 8 at `127.0.0.1:3306`, databases `bsc_hrms` and `bsc_hrms_shadow`.
- MySQL binaries: `/c/Program Files/MySQL/MySQL Server 8.0/bin/`.
- App database user: `bsc_app` (password in `.env`; never commit it).
- Production server used for testing: `npm start` on `127.0.0.1:3000` (Next.js standalone process). `npm run dev` also uses port 3000.
- Prisma client must be regenerated when the server is **not** running, because Windows locks `query_engine-windows.dll.node`.

## Commands

```bash
npm run dev / build / start
npx prisma migrate dev --name <name>     # interactive; requires a TTY
npx prisma migrate deploy                # applies migrations
npx prisma generate
npm run db:seed                          # idempotent; also seeds catalogue + translations
npm run db:catalog                       # catalogue only
npm test                                 # requires a running server on 127.0.0.1:3000
npm run lint                             # ESLint 9 flat config (eslint.config.mjs)
npx tsc --noEmit
```

Prisma CLI settings (schema path, migrations directory, seed command) live in `prisma.config.ts`, which imports `dotenv/config` so `.env` is loaded. Do not add a `prisma` key back to `package.json` (deprecated in Prisma 6, removed in Prisma 7).

When `prisma migrate dev` cannot run non-interactively, generate SQL with:

```bash
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script
```

then place it in `prisma/migrations/<timestamp>_<name>/migration.sql` and run `prisma migrate deploy`.

## Migrations

| Migration | Contents |
| --- | --- |
| `20261130014014_init` | Original 25-table schema |
| `20261130120000_org_addresses_i18n` | Floors, subsections, department store/floor/nameKn/code, structured twin addresses, `sameAsPermanent`, assignment snapshot + history, `users.language`, `translations` |

## Schema facts

- 30 application tables (31 including `_prisma_migrations`).
- `Employee.registrationId` exists but remains unused/null; the profile displays `registration.referenceNo`.
- Legacy address columns (`currentAddress`, `permanentAddress`, `state`, `district`, `pincode`) are composed from structured addresses by `resolveAddressPayload()`.
- Department assignments are snapshots in `employee_department_assignments` (unique `employeeId`) plus `department_assignment_history` (denormalised `fromPath`/`toPath`).
- Unique constraints: department name, section `(name, departmentId)`, subsection `(name, sectionId)`, floor `(locationId, name)`, translation `(locale, key)`.
- Employee has extra indexes on `sectionId` and `subsectionId`.

## Application conventions

- Every API route uses `handler()` from `src/lib/http.ts` (CSRF/origin, error mapping, no-store) and `requireApiUser(permission)`.
- Permission keys are seeded in `prisma/seed.ts`; roles: `SUPER_ADMIN`, `HR_ADMIN`, `HR_EXECUTIVE`, `LOCATION_MANAGER`.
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

## Known gaps / cautions

- Google Places and Translation keys are absent: live suggestions/generation were not verified. Fallbacks and error paths were verified.
- Full-app Kannada coverage is partial (core chrome, login, registration, dashboard title, organisation module).
- Rate limiting and Places cache are in-process.
- `APP_SECRET` rotation breaks existing encrypted Aadhaar/PAN/bank data.
- Do not run `prisma migrate reset` — it would delete real data.
- The catalogue seed updates only missing Kannada names/sort orders; it does not rename existing departments.
