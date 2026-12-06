# BSC Textiles — HRMS, Loan Management & Employee ID Card System

A production-ready enterprise HRMS application for **BSC Textiles**, built with **Next.js 16 (App Router, TypeScript)**, **MySQL 8** (`mysql2/promise`, parameterized SQL, no ORM), **Tailwind CSS**, AES-256-GCM field encryption, Argon2id authentication, and automated QR identity cards.

---

## 1. Quick Start (Local Setup)

### Prerequisites
- **Node.js 22+** and **npm 10+**
- **MySQL 8.0+** running locally or remotely

### Step-by-Step Setup
1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Configure `.env`** in the repository root (`e:\emp_id_card\.env`):
   ```env
   DB_HOST=localhost
   DB_PORT=3306
   DB_NAME=bsc_hrms
   DB_USER=root
   DB_PASSWORD=your_mysql_password
   DB_CONNECTION_LIMIT=10

   JWT_SECRET=your_long_random_jwt_secret
   ENCRYPTION_KEY=your_32_byte_hex_or_base64_key
   APP_URL=http://localhost:3000

   SEED_ADMIN_EMAIL=admin@bsctextiles.com
   SEED_ADMIN_PASSWORD=YourStrongAdminPassword123
   SEED_HR_EMAIL=hr@bsctextiles.com
   SEED_HR_PASSWORD=YourStrongHrPassword123
   ```
3. **Initialize MySQL database & seed base data**
   ```bash
   npm run db:setup
   ```
4. **Start the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

### Production Build & Start
```bash
npm run build
npm start
```

---

## 2. Default Login Credentials

| Role | Email Variable | Password Variable | Dev Fallback (`NODE_ENV !== production`) |
| --- | --- | --- | --- |
| **Super Admin** | `SEED_ADMIN_EMAIL` | `SEED_ADMIN_PASSWORD` | `admin@bsctextiles.com` / `Admin@12345` |
| **HR Admin** | `SEED_HR_EMAIL` | `SEED_HR_PASSWORD` | `hr@bsctextiles.com` / `HrAdmin@12345` |

> In production, `SEED_ADMIN_PASSWORD` and `SEED_HR_PASSWORD` are required and must be at least 12 characters. The login screen accepts either the full email or the username part (`admin` / `hr`).

---

## 3. Key Modules & Features

| Module | Route | Highlights |
| --- | --- | --- |
| **Employee Directory & ID Cards** | `/dashboard/employees` | Full employee profiles, Father/Husband relation, BSC front/back ID cards, QR verification |
| **Loan Management & 29-Col Master Register** | `/dashboard/loans`, `/dashboard/loans/import` | Exact 29-column BSC Excel format (`MONTHS`..`REMARKS`), multi-file `.xlsx`/`.xls`/`.csv` upload, column-mapping fallback, import history, EMI statements (`/dashboard/employee-loan-statements`) |
| **Salary Documentation & Google Sheets** | `/dashboard/salary-documentation` | Employee-wise salary structures & revisions, monthly salary register, Google Sheets API sync (Service Account / API Key), custom nested folders, multi-file upload with auto-employee ID matching, document versioning & ZIP download |
| **Statutory & Bank Records** | `/dashboard/pf-esi`, `/dashboard/bank-details` | PF/ESI tracking and AES-256-GCM encrypted bank account storage |
| **Documents & Reports** | `/dashboard/documents`, `/dashboard/reports` | Versioned document library and Master CSV/Excel (with embedded photos & QR)/PDF/ZIP exports |
| **Access Control & Security** | `/dashboard/users`, `/dashboard/roles`, `/dashboard/access` | Role, team, and location-scoped RBAC with IDOR protection (`404` on out-of-scope IDs) and audit logs |
| **Public Self-Registration** | `/register` | Locked for public submissions (*"Given time is over. Connect to the admin."*). Internal HR registration remains available at `/dashboard/registrations/new`. |

---

## 4. Project Folder Structure

```text
emp_id_card/
├── backend/
│   ├── config/               # Environment & MySQL pool config
│   ├── database/             # mysql2 pool, typed query client, SQL migrations (001..014)
│   ├── lib/                  # Auth, RBAC, scope/IDOR, crypto, loans, salary-docs, exports
│   ├── routes/               # Next.js API route handlers
│   ├── storage/              # Uploaded photos, salary docs, loan import archives
│   └── tests/                # Vitest unit & integration suites
├── frontend/
│   ├── src/app/              # Next.js App Router pages & API adapters
│   ├── src/components/       # UI components (loans, salary-docs, employees, layout, ui)
│   ├── src/lib/              # i18n dictionary (EN/KN) & client helpers
│   └── next.config.mjs       # Production standalone & webpack externals config
└── database/
    ├── seeds/                # Roles, permissions, document categories, base seeders
    └── scripts/              # Cross-platform backup & restore scripts
```

---

## 5. Useful Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle and validate `.next/standalone` output |
| `npm start` | Run the production standalone server (`node .next/standalone/server.js`) |
| `npm run typecheck` | Run TypeScript checks across backend and frontend |
| `npm test` | Run Vitest unit & integration test suites |
| `npm run db:migrate` | Apply pending SQL migrations from `backend/database/migrations/` |
| `npm run db:bundle` | Regenerate `backend/database/migrations.generated.json` after editing SQL migrations |
| `npm run db:seed` | Seed roles, permissions, and admin accounts |

---

## 6. Production / Hostinger Deployment

1. Ensure **Node.js 22** and **MySQL 8** are configured in your hosting environment.
2. Set all required environment variables (`.env`), including `DB_*`, `JWT_SECRET`, `ENCRYPTION_KEY`, `APP_URL`, and `SEED_*_PASSWORD`.
3. Build command: `npm run build` (uses `next build --webpack` and validates standalone output).
4. Startup schema sync (`ensureDbSynced()`) automatically applies any missing tables or columns safely on first boot without deleting existing data.
