import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { execute, query, withTransaction } from "./connection";

function resolveMigrationsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "backend", "database", "migrations"),
    path.resolve(process.cwd(), "..", "backend", "database", "migrations"),
    path.resolve(__dirname, "migrations"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0];
}

/**
 * Ensures the schema_migrations tracking table exists and applies any
 * unexecuted numbered SQL migration files in order.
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

  const migrationsDir = resolveMigrationsDir();
  if (!fs.existsSync(migrationsDir)) {
    return { applied: [], skipped: [] };
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  let existing = await query<{ filename: string }[]>("SELECT `filename` FROM `schema_migrations`");

  // Self-heal: an earlier version of this runner discarded every statement that
  // was preceded by a "-- comment" line, so migrations could be recorded as
  // applied without creating any tables. If migrations are recorded but the core
  // `users` table is missing, no application data can exist yet: forget the
  // stale records so the full schema is applied again.
  if (existing.length > 0) {
    const usersTable = await query<{ n: number }[]>(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'users'",
    );
    if (Number(usersTable[0]?.n ?? 0) === 0) {
      console.warn("[migrate] Migrations recorded but schema missing; re-applying all migrations");
      await execute("DELETE FROM `schema_migrations`");
      existing = [];
    }
  }

  const appliedSet = new Set(existing.map((r) => r.filename));

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) {
      skipped.push(file);
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    // Strip "-- comment" lines from each statement instead of dropping the whole
    // statement, since most statements are preceded by a comment line.
    const statements = sql
      .split(/;\s*(?:\r?\n|$)/)
      .map((s) =>
        s
          .split(/\r?\n/)
          .filter((line) => !line.trim().startsWith("--"))
          .join("\n")
          .trim(),
      )
      .filter((s) => s.length > 0);

    await withTransaction(async (conn) => {
      for (const stmt of statements) {
        await execute(stmt, [], conn);
      }
      await execute("INSERT INTO `schema_migrations` (`filename`) VALUES (?)", [file], conn);
    });

    applied.push(file);
  }

  return { applied, skipped };
}
