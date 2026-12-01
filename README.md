# BSC Textiles — Advanced HRMS & Digital Employee Records System

A complete, production-ready enterprise HRMS application for a textile/retail business, structured with strictly **three main directories** (`backend/`, `frontend/`, `database/`), built with **Next.js 15 (App Router, TypeScript)**, **MySQL 8**, **mysql2 (native SQL, no ORM)**, **Tailwind CSS**, AES-256-GCM encryption, Argon2id authentication, and automated QR identity tokens.

---

## 1. Project Folder Structure

The project strictly adheres to the standard three-folder architecture:

```text
PROJECT/
│
├── backend/
│   ├── lib/                  # Business logic, services, encryption (AES-256-GCM), auth, scope, db
│   ├── routes/               # API route implementations & controllers
│   ├── database/             # mysql2 pool, typed query client, numbered SQL migrations
│   ├── tests/                # Automated unit and integration test suites
│   ├── scripts/              # Server management and utility scripts
│   ├── storage/              # Uploaded documents, passbooks, and employee photos
│   ├── docs/                 # Backend and API technical documentation
│   └── tsconfig.json         # Backend TypeScript configuration
│
├── frontend/
│   ├── src/app/              # Next.js 15 App Router pages, dashboards & API route adapters
│   │   ├── (auth)/login      # Authentication entry point
│   │   ├── apply/            # Public candidate job application portal
│   │   ├── employee/portal/  # Employee self-service document & passbook portal
│   │   └── dashboard/        # HR & management dashboards (Documents, PF/ESI, Bank, Candidates, QR, etc.)
│   ├── src/components/       # UI components (documents, statutory, bank, recruitment, portal, layout)
│   ├── src/lib/              # Frontend utilities, i18n dictionary (EN/KN), client helpers
│   ├── public/               # Static assets & public icons
│   ├── next.config.ts        # Production Next.js config with module resolution & caching controls
│   └── tsconfig.json         # Frontend TypeScript configuration
│
└── database/
    ├── sql/schema.sql        # Full MySQL DDL schema dump
    ├── seeds/                # Database seeders (roles, permissions, 54 document categories, test records)
    ├── scripts/              # Cross-platform backup & restore scripts (backup.ps1, restore.ps1, .sh)
    └── docs/                 # Database schema and backup documentation

SQL migrations live in `backend/database/migrations/` and are applied by `backend/database/migrate.ts`.
```

---

## 2. Default Login Credentials

The seed creates two accounts. Their email addresses and passwords come from environment variables, so the values on a live deployment are the ones configured there:

| Role | Email variable | Password variable | Fallback (development only) |
| --- | --- | --- | --- |
| **Super Admin** | `SEED_ADMIN_EMAIL` | `SEED_ADMIN_PASSWORD` | `admin@bsctextiles.com` / `Admin@12345` |
| **HR Admin** | `SEED_HR_EMAIL` | `SEED_HR_PASSWORD` | `hr@bsctextiles.com` / `HrAdmin@12345` |

In production the two `SEED_*_PASSWORD` variables are required and must be at least 12 characters; seeding refuses the fallback passwords. If logins fail with 401 on a fresh deployment, set these variables, redeploy, and sign in with the configured values.

*Note: The login screen accepts either the full email address or the username part (`admin` / `hr`).*

---

## 3. Core Modules & Production Capabilities

1. **Employee Document Management** (`/dashboard/documents`):
   - Categorized repository across 6 primary groups: Personal, Education, Employment, PF & ESI, Bank, and HR & Company (54 total categories seeded).
   - Document upload, file preview, PDF/image download, and version replacement (v1 -> v2).
   - HR verification workflow: mark as `VERIFIED`, `PENDING`, or `REJECTED` with audit remarks.
   - Dynamic category creation from the UI without code changes.

2. **Automatic Employee QR Code Generation** (`/dashboard/qr-cards`):
   - Every employee registration automatically provisions a unique, non-colliding QR identity token.
   - Scan-to-view employee profile with role-based access control (confidential details hidden unless authenticated).
   - Bulk QR code generation and printable digital ID cards.
   - Token revocation and regeneration support.

3. **PF and ESI Management** (`/dashboard/pf-esi`):
   - UAN and PF Member ID tracking with nominee details.
   - ESIC insurance number and eligibility management.
   - Live statutory contribution calculator (PF 12%+12%, ESI 0.75%+3.25%).
   - Export statutory rosters to Excel and PDF.

4. **Bank Passbook & Account Details** (`/dashboard/bank-details`):
   - Strict AES-256-GCM encryption for bank account numbers (`accountNumberEncrypted`).
   - Masked account number display (`••••••••1234` / `XXXXXXXX9012`) with permission-gated unmasking.
   - Bank passbook and cancelled cheque proof upload and HR verification.

5. **Recruitment & Job Application Pipeline** (`/dashboard/job-applications`, public `/apply`):
   - Public candidate application portal with CV/resume upload.
   - 8-stage recruitment pipeline: New, Under Review, Shortlisted, Interview Scheduled, Selected, Rejected, On Hold, Joined.
   - One-click candidate conversion into active employee record with automatic sequential Employee ID and QR code generation.

6. **Employee Self-Service Document Portal** (`/employee/portal`):
   - Dedicated portal for employees to review their verification status, view PF/ESI details, upload passbook proofs, and download their digital ID card.

---

## 4. Environment & Startup

### Environment Variables (`.env`)
```ini
DATABASE_URL="mysql://bsc_app:BscApp2026SqlPass@127.0.0.1:3306/bsc_hrms"
DB_HOST="127.0.0.1"
DB_PORT="3306"
DB_USER="bsc_app"
DB_PASSWORD="BscApp2026SqlPass"
DB_NAME="bsc_hrms"
APP_SECRET="your-32-character-secret-key-for-aes-256-gcm"
APP_URL="http://localhost:3000"
SHOW_DEMO_LOGIN="true"
SEED_ADMIN_EMAIL="admin@example.com"
SEED_ADMIN_PASSWORD="change-me-strong-password"
SEED_HR_EMAIL="hr@example.com"
SEED_HR_PASSWORD="change-me-strong-password"
```

### Build & Verification Commands

```bash
# 1. Apply SQL migrations and seed base data
npm run db:setup

# 2. Seed document categories & permissions
npx tsx database/seeds/seed_advanced_documents_qr.ts

# 3. Workspace typecheck (Zero TypeScript errors)
npm run typecheck

# 4. Production build (Builds all 80+ routes & pages)
npm run build

# 5. Start production server
npm start

# 6. Start development server
npm run dev
```

### Migrations, schema and seed

```bash
npm run db:migrate   # apply pending SQL migrations
npm run db:seed      # roles, permissions, master data, admin accounts, textile catalogue, Kannada translations
npm run db:setup     # both of the above (also runs automatically during `npm run build`)
```

The application also seeds itself on startup when the `users` table is empty, so a deploy that could not reach MySQL during the build still gets working logins. Set `SKIP_DB_SETUP=true` to disable this. In production, `SEED_ADMIN_PASSWORD` and `SEED_HR_PASSWORD` must be set (12+ characters) or seeding refuses the well-known defaults and logs an error.

To recover a deployment whose seeded passwords are unknown (or whose accounts are locked), set `SEED_RESET_PASSWORDS=true` for one restart, sign in with the `SEED_*` credentials, then set it back to `false`.

`npm run db:catalog` can be run separately at any time to add the textile catalogue. It is idempotent: it never duplicates an existing department, section or subsection, and never changes existing IDs.

Seed creates two accounts (change the passwords immediately):

| Role | Email | Password |
| --- | --- | --- |
| Super Admin | `admin@bsctextiles.com` | `Admin@12345` |
| HR Admin | `hr@bsctextiles.com` | `HrAdmin@12345` |

Override with `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_HR_EMAIL`, `SEED_HR_PASSWORD` before running the seed.

The login page shows a collapsible **Demo logins by role** panel with these two accounts (role, email, password, one-click fill). Set `SHOW_DEMO_LOGIN=false` to hide it after real credentials are issued. HR Executive and Location Manager accounts can be created in **User Management**.

### Run

```bash
npm run dev      # development on http://localhost:3000
npm run build    # production build (runs db:setup + next build)
npm start        # production server
```

The app opens directly on `/login` — there is no landing or marketing page.

---

## 3. Feature overview

### Registration (nine sections)

1. Personal Information
2. Contact Information
3. Permanent Address
4. Present Address (with **Same as permanent address** synchronisation)
5. Employment Information
6. Department & Section Assignment
7. Documents & Verification (Aadhaar, PAN, bank, declaration)
8. Additional Information (education, experience, skills)
9. Review & Submit

Key behaviour:

- Google Places autocomplete on both address sections: debounced (350 ms), cancellable requests, keyboard navigation, loading and error states, and fully editable manual fields when Google is unavailable or not configured.
- Selecting a suggestion fills house/building, street, area, village/town, city, district, state, PIN code, country, latitude, longitude and Google Place ID.
- The twin addresses are stored in separate encrypted-at-rest database columns; the legacy single-line address columns are kept in sync so existing reports and PDFs continue to work.
- “Same as permanent address” copies the permanent address, disables the present-address inputs while selected, keeps them synchronised, and re-enables independent editing when unchecked. The server enforces the same rule.
- Dependent dropdowns: Store filters floors and departments; Department filters sections; Section filters subsections. Changing a parent resets its children.
- The same form logic is used in HR registration and employee editing.
- Draft autosave, duplicate-mobile prevention, unsaved-change warning, duplicate-submission prevention and server-side validation.
- Registration reference numbers (`REG-YYYYMMDD-XXXXXX`); HR approves, rejects or requests corrections.

### Organisation management

- Hierarchy: **Store (location) → Floor → Department → Section → Subsection → Employee**.
- Department management module at `/dashboard/departments`: create, rename, activate/deactivate, safe delete, assign stores/floors, employee counts, search/filter, add sections/subsections, floor management.
- Employee transfer between departments/sections with a reason; every change writes an assignment-history row, an employee activity entry and an audit entry.
- Assignments never grant system permissions; access remains role-based.
- Initial textile catalogue: 23 unique departments (29 catalogue rows in the specification, with repeated departments merged), 49 sections and 96 subsections across Sarees, Men’s/Women’s/Kids’ wear, cosmetics, accessories, footwear, home furnishing, fabrics, billing, inventory, HR, payroll, accounts, security and more — all stored in MySQL with English and Kannada names.

### Multilingual interface (EN / KN)

- Language switcher in the dashboard top bar, login page and registration page.
- Instant switching without logout; preference stored in a first-party cookie **and** on the signed-in user’s profile (`users.language`), so it survives refreshes and follows the user to another device.
- Static interface strings come from a typed dictionary; database `translations` rows can override or extend any string.
- Kannada names for departments, sections and subsections are stored in the database and used in the registration/transfer dropdowns.
- Kannada-aware font stack, UTF-8 rendering and layout adjustments for longer labels.
- Employee names, passwords, IDs, email addresses, identification numbers and financial data are never translated or sent to external services.

### Employees, documents, QR and exports

- Dashboard statistics, directory (table/card views), filters by location, department, status and date.
- Profile tabs: Overview, Personal, Employment (including assignment history), Education, Bank Details, Documents, QR Identity Card, Activity History.
- Document repository with the 10 required categories, version history, verification and authenticated download.
- Aadhaar, PAN and bank account numbers encrypted with AES-256-GCM, masked by default, revealable only with `employees.edit` and audited.
- QR payload contains only a random revocable token; `/employee/verify/<token>` requires HR authentication.
- CSV, XLSX and PDF exports; current filters apply; bulk exports never contain Aadhaar/PAN/account numbers.

### Roles

| Role | Access |
| --- | --- |
| Super Admin | Everything: users, masters, audit logs, settings |
| HR Admin | Employees, registrations/approval, documents, QR, exports, masters |
| HR Executive | Register/edit employees, upload documents, scan QR, view records |
| Location Manager | Read-only access to employees and documents of their assigned location |

---

## 4. Architecture

```
backend/
  database/
    migrations/              numbered SQL migrations (source of truth)
    migrate.ts               migration runner (schema_migrations ledger)
    connection.ts            mysql2/promise pool and query helpers
    mysql-client.ts          typed model client used by routes and pages
  lib/
    address.ts               structured twin-address helpers
    org.ts                   hierarchy loading + assignment validation
    i18n/                    locale config, dictionary, server helpers
    google/places.ts         server-side Places proxy client
    google/translate.ts      server-side Translation client
    auth.ts http.ts crypto.ts storage.ts
    services/                registration approval, address payloads
    exports/                 CSV / XLSX / PDF builders
  routes/                    REST endpoint implementations
  tests/                     Vitest unit + API integration suites
  docs/                      API, schema, Google setup, guides, reports
  storage/                   uploaded photos/documents (git-ignored)
database/
  sql/schema.sql             full MySQL DDL dump
  seeds/seed.ts              roles, permissions, master data, admin accounts
  seeds/catalog-data.ts      textile catalogue (idempotent seed logic)
  seeds/catalog.ts           standalone catalogue CLI (npm run db:catalog)
  scripts/                   MySQL backup and restore scripts
frontend/
  src/app/                   public pages, dashboard, QR entry point, API adapters
  src/components/            UI kit, layout shell, i18n provider, module components
  src/lib/                   client helpers, i18n dictionary, services
```

More detail: [DESIGN.md](DESIGN.md) · [docs/API.md](docs/API.md) · [docs/SCHEMA.md](docs/SCHEMA.md).

---

## 5. Security model

- **Passwords:** Argon2id (`@node-rs/argon2`, memory 19 MB, time cost 2)
- **Sessions:** random 256-bit tokens; only SHA-256 hashes stored; HttpOnly + SameSite cookies; Secure in production; 30-minute idle / 12-hour absolute expiry
- **CSRF:** state-changing requests require a same-origin `Origin` or the explicit `x-requested-with` header
- **Authorization:** every API checks its permission key; location managers are additionally scoped by `locationId`
- **SQL injection:** parameterised MySQL queries via `mysql2`; raw SQL only for the sequence/employee row locks
- **Uploads:** magic-byte MIME validation, extension allow-list, size limit, random filenames, storage outside the web root, authenticated serving
- **Sensitive data:** AES-256-GCM at rest; masked in UI and exports; reveals audited
- **Rate limiting:** login, public registration and Google proxy endpoints (in-memory)
- **Google keys:** server-side only, never sent to the browser; proxy routes validate input and cache responses
- **Audit:** logins, approvals, employee edits, transfers, organisation changes, document actions, QR changes, sensitive reveals

The detailed threat/control matrix is in [docs/SECURITY.md](docs/SECURITY.md).

---

## 6. Testing

The automated suite currently contains **78 tests**:

| Suite | Tests | Scope |
| --- | --- | --- |
| `tests/unit.test.ts` | 8 | Crypto, formatting, employee-code and validation helpers |
| `tests/enhancement.unit.test.ts` | 12 | i18n dictionary completeness, address composition/synchronisation, Places component mapping, missing-key fallbacks |
| `tests/api.integration.test.ts` | 41 | Authentication, CSRF, registration, approval, QR, documents, exports, RBAC, page rendering |
| `tests/enhancement.integration.test.ts` | 17 | Catalogue API, hierarchy CRUD, invalid/inactive assignments, twin-address persistence through approval, same-as-permanent enforcement, transfer history, safe deletion, language preference, Kannada rendering, translation overrides, Places fallback |

```bash
npm start          # or npm run dev, in one terminal
npm test           # in another terminal
```

Results and limitations: [docs/TESTING.md](docs/TESTING.md). Performance measurements: [docs/PERFORMANCE.md](docs/PERFORMANCE.md).

---

## 7. Production deployment

1. Provision MySQL 8, create the databases and app user (section 2).
2. On the server: `npm ci`, set the environment variables with the production `APP_URL` (HTTPS), a fresh `APP_SECRET` and the `SEED_*` credentials.
3. `npm run db:migrate` then `npm run db:seed` (first deploy only; adds catalogue and translations). The build also runs both automatically, and the app re-runs the seed on startup if the `users` table is empty.
4. `npm run build`.
5. Run `npm start` behind a reverse proxy (Nginx/Caddy) that terminates TLS.
   - Example systemd unit: `ExecStart=/usr/bin/npm start`, `WorkingDirectory=/srv/bsc-hrms`, `EnvironmentFile=/srv/bsc-hrms/.env`, `Restart=always`.
   - Or use PM2: `pm2 start npm --name bsc-hrms -- start`.
6. Ensure `STORAGE_ROOT` is a persistent volume and included in backups.
7. Change the seeded passwords immediately and create individual HR accounts under **User Management**.
8. Keep the server clock in sync; sessions and audit timestamps depend on it.
9. Restrict the Google keys to the server IP and their specific APIs.

Nginx essentials: proxy `X-Forwarded-For`/`X-Forwarded-Proto`, allow request bodies up to `MAX_UPLOAD_MB`, and serve over HTTPS so session cookies are marked `Secure`.

---

## 8. Backup and recovery

```bash
bash scripts/backup.sh
# ./backups/bsc_hrms-YYYYmmdd-HHMMSS.sql
# ./backups/bsc_storage-YYYYmmdd-HHMMSS.tar.gz
```

- Uses `mysqldump --single-transaction` so it is safe on a live database
- Archives the upload directory and prunes files older than `RETENTION_DAYS` (default 30)
- Set `MYSQLDUMP` / `MYSQL` if the MySQL binaries are not on `PATH`
- Schedule daily with cron/Task Scheduler and copy backups off the server

Restore:

```bash
bash scripts/restore.sh backups/bsc_hrms-YYYYmmdd-HHMMSS.sql backups/bsc_storage-YYYYmmdd-HHMMSS.tar.gz
npm run db:migrate   # only if the dump predates recent migrations
```

---

## 9. Known limitations

- Rate limiting is in-process. Run a single Node instance, or move the limiter to Redis when scaling horizontally.
- Files are stored on the local filesystem (`STORAGE_ROOT`); use a persistent/shared volume.
- Registration approval and document verification notify HR inside the app only — no email/SMS gateway is configured.
- **Google Places live results were not exercised in the delivery environment because no API key was configured.** The request/response handling, caching, validation and all fallback paths are implemented and tested; genuine suggestions require `GOOGLE_MAPS_API_KEY` and should be verified with the checklist in [docs/GOOGLE_MAPS.md](docs/GOOGLE_MAPS.md).
- **Google Cloud Translation generation was not exercised live** for the same reason. The curated Kannada dictionary and database overrides work without it; the generator is implemented and returns a clear configuration error.
- The interface dictionary covers navigation, login, registration, the dashboard heading and the organisation module. Many module-specific labels (reports, settings, users, audit tables) remain English and can be added to the dictionary/`translations` table incrementally.
- The Vitest suite covers the API and server-rendered HTML; it does not drive a real browser, camera QR scanning, print dialogs, or mobile/tablet visual layouts.
- `APP_SECRET` must never be rotated without re-encrypting stored sensitive fields first.
- Backups do not include the `translations` overrides separately — they are part of the database dump.
#   e m p _ i d _ p r o j e c t  
 