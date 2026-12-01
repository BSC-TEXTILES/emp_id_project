/**
 * Bundles the SQL migration files into `migrations.generated.json`.
 *
 * The standalone/server output is not guaranteed to contain the source
 * `backend/database/migrations/` directory (Hostinger deploys only the Next.js
 * app), so the migration runner falls back to this embedded copy at runtime.
 *
 * Run `npm run db:bundle` after adding or changing a migration, and commit the
 * regenerated JSON.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, "migrations");
const target = path.join(here, "migrations.generated.json");

const files = fs
  .readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort();

const migrations = files.map((filename) => ({
  filename,
  sql: fs.readFileSync(path.join(migrationsDir, filename), "utf8"),
}));

fs.writeFileSync(target, `${JSON.stringify(migrations, null, 2)}\n`);
console.log(
  `[db:bundle] Embedded ${migrations.length} migrations into ${path.relative(process.cwd(), target)}`,
);
