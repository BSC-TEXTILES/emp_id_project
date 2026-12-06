# BSC Textiles HRMS — MySQL Database Architecture

This application uses **MySQL** exclusively via `mysql2/promise` with a centralized connection pool, parameterized SQL queries, transient disconnect (`ECONNRESET`) retry, and transaction support.

## Directory Structure

- `backend/config/database.ts` — Environment-based MySQL configuration (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_CONNECTION_LIMIT`, with `DATABASE_URL` fallback).
- `backend/database/connection.ts` — Singleton `mysql2/promise` pool, `query()`, `queryOne()`, `execute()`, `withTransaction()`, `checkDatabaseHealth()`, and `closePool()`.
- `backend/database/migrations/` — Numbered, additive SQL migration files (`001_baseline.sql` through `014_salary_folders.sql`).
- `backend/database/migrate.ts` — Idempotent SQL migration runner tracked via `schema_migrations`.
- `backend/database/migrations.generated.json` — Bundled SQL migrations used in standalone production builds (regenerate with `npm run db:bundle`).
- `backend/lib/db.ts` — Typed MySQL client (`db`) and `ensureDbSynced()` startup schema safety net.

## Environment Variables

```env
DB_HOST=localhost
DB_PORT=3306
DB_NAME=your_database
DB_USER=your_database_user
DB_PASSWORD=your_secure_password
DB_CONNECTION_LIMIT=10
```

## Common Commands

```bash
npm run db:setup     # Create/initialize database and seed base data
npm run db:migrate   # Apply pending SQL migrations
npm run db:bundle    # Rebuild migrations.generated.json after adding a .sql migration
npm run db:seed      # Seed roles, permissions, and admin accounts
```
