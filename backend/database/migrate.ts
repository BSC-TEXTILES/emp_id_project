import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { execute, query, withTransaction } from "./connection";
import embeddedMigrations from "./migrations.generated.json";

type SqlMigration = { filename: string; sql: string };

/**
 * MySQL errors that mean a statement from an additive migration is already
 * applied (for example a table created by an earlier, partially recorded run).
 * They are skipped so a half-applied schema can heal itself without dropping data.
 */
const ALREADY_APPLIED_CODES = new Set([
  "ER_TABLE_EXISTS_ERROR",
  "ER_DUP_FIELDNAME",
  "ER_DUP_KEYNAME",
  "ER_DUP_KEY",
  "ER_FK_DUP_NAME",
  "ER_CANT_DROP_FIELD_OR_KEY",
  "ER_CHECK_CONSTRAINT_DUP_NAME",
]);

/** Tables the application and the base seed need. If any is missing, migrations are replayed. */
const REQUIRED_TABLES = [
  "users",
  "roles",
  "permissions",
  "role_permissions",
  "sessions",
  "refresh_tokens",
  "login_activities",
  "audit_logs",
  "employees",
  "employee_registrations",
  "departments",
  "employee_sections",
  "subsections",
  "floors",
  "designations",
  "locations",
  "employment_types",
  "reporting_managers",
  "document_categories",
  "system_settings",
  "translations",
  "id_sequences",
];

function resolveMigrationsDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), "backend", "database", "migrations"),
    path.resolve(process.cwd(), "..", "backend", "database", "migrations"),
    path.resolve(__dirname, "migrations"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

/**
 * Prefers the SQL files on disk (development, `npm run db:migrate`) and falls
 * back to the copy bundled at build time. Hosting platforms often deploy only
 * the Next.js output, so the source directory may not exist at runtime.
 */
function loadMigrations(): { migrations: SqlMigration[]; embedded: boolean } {
  const dir = resolveMigrationsDir();
  if (dir) {
    const files = fs
      .readdirSync(dir)
      .filter((file) => file.endsWith(".sql"))
      .sort();
    if (files.length > 0) {
      return {
        migrations: files.map((filename) => ({
          filename,
          sql: fs.readFileSync(path.join(dir, filename), "utf8"),
        })),
        embedded: false,
      };
    }
  }
  return { migrations: embeddedMigrations, embedded: true };
}

/**
 * Ensures the schema_migrations tracking table exists and applies any
 * unexecuted numbered SQL migrations in order.
 * Safe for existing production databases: never drops or resets tables.
 */
export async function runSqlMigrations(): Promise<{ applied: string[]; skipped: string[] }> {
  await execute(`
    CREATE TABLE IF NOT EXISTS \`schema_migrations\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`filename\` VARCHAR(255) NOT NULL,
      \`appliedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`schema_migrations_filename_key\` (\`filename\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  const { migrations, embedded } = loadMigrations();
  if (migrations.length === 0) {
    console.error("[migrate] no SQL migrations found on disk or embedded");
    return { applied: [], skipped: [] };
  }
  if (embedded) {
    console.log(`[migrate] SQL directory unavailable; using ${migrations.length} embedded migrations`);
  }

  let existing = await query<{ filename: string }[]>("SELECT `filename` FROM `schema_migrations`");

  // Self-heal: an earlier version of this runner discarded every statement that
  // was preceded by a "-- comment" line, so migrations could be recorded as
  // applied without creating the tables. If any required table is missing, no
  // reliable schema exists: forget the stale records and replay every migration.
  // Replayed statements that are already applied are skipped individually below.
  if (existing.length > 0) {
    const found = await query<{ table_name: string }[]>(
      "SELECT LOWER(`table_name`) AS table_name FROM information_schema.tables WHERE table_schema = DATABASE()",
    );
    const present = new Set(found.map((row) => row.table_name));
    const missing = REQUIRED_TABLES.filter((table) => !present.has(table));
    if (missing.length > 0) {
      console.warn(
        `[migrate] migrations recorded but ${missing.length} required table(s) missing (${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", …" : ""}); replaying migrations`,
      );
      await execute("DELETE FROM `schema_migrations`");
      existing = [];
    }
  }

  const appliedSet = new Set(existing.map((row) => row.filename));

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const migration of migrations) {
    if (appliedSet.has(migration.filename)) {
      skipped.push(migration.filename);
      continue;
    }

    // Strip "-- comment" lines from each statement instead of dropping the whole
    // statement, since most statements are preceded by a comment line.
    const statements = migration.sql
      .split(/;\s*(?:\r?\n|$)/)
      .map((statement) =>
        statement
          .split(/\r?\n/)
          .filter((line) => !line.trim().startsWith("--"))
          .join("\n")
          .trim(),
      )
      .filter((statement) => statement.length > 0);

    try {
      await withTransaction(async (conn) => {
        for (const statement of statements) {
          try {
            await execute(statement, [], conn);
          } catch (error) {
            const code = (error as { code?: string }).code;
            if (code && ALREADY_APPLIED_CODES.has(code)) {
              console.warn(`[migrate] ${migration.filename}: already applied (${code})`);
              continue;
            }
            throw error;
          }
        }
        await execute("INSERT INTO `schema_migrations` (`filename`) VALUES (?)", [migration.filename], conn);
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`[migrate] ${migration.filename} failed: ${message}`);
    }

    applied.push(migration.filename);
  }

  if (applied.length > 0) {
    console.log(`[migrate] applied ${applied.length} migration(s): ${applied.join(", ")}`);
  }

  return { applied, skipped };
}
