import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { execute, query, withTransaction } from "./connection";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "backend", "database", "migrations");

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

  if (!fs.existsSync(MIGRATIONS_DIR)) {
    return { applied: [], skipped: [] };
  }

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const existing = await query<{ filename: string }[]>("SELECT `filename` FROM `schema_migrations`");
  const appliedSet = new Set(existing.map((r) => r.filename));

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) {
      skipped.push(file);
      continue;
    }
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    const statements = sql
      .split(/;\s*(?:\r?\n|$)/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith("--"));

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
