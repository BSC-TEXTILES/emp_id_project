# BSC Textiles HRMS — MySQL Database Architecture

This application uses **MySQL** exclusively via `mysql2/promise` with a centralized connection pool, parameterized SQL queries, and transaction support.

## Directory Structure

- `backend/config/database.ts` — Environment-based MySQL configuration (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_CONNECTION_LIMIT`, with `DATABASE_URL` fallback).
- `backend/database/connection.ts` — Singleton `mysql2/promise` pool, `query()`, `queryOne()`, `execute()`, `withTransaction()`, `checkDatabaseHealth()`, and `closePool()`.
- `backend/database/migrations/` — Numbered, version-controlled SQL migration files (`001_baseline.sql` .. `009_refresh_tokens.sql`).
- `backend/database/migrate.ts` — Idempotent SQL migration runner tracked via `schema_migrations`.

## Environment Variables

```env
DB_HOST=localhost
DB_PORT=3306
DB_NAME=your_database
DB_USER=your_database_user
DB_PASSWORD=your_secure_password
DB_CONNECTION_LIMIT=10
```
