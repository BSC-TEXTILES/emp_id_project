// Creates/updates the MySQL tables using numbered SQL migrations and loads
// base data (roles, permissions, translations, settings, admin logins).
// Safe to run repeatedly: applied migrations are tracked in `schema_migrations`
// and seed uses upserts. Set SKIP_DB_SETUP=true to skip during offline builds.
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.env.SKIP_DB_SETUP === "true") {
  console.log("[setup-db] SKIP_DB_SETUP=true, skipping migrations and seed");
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const run = (cmd) => execSync(cmd, { cwd: root, stdio: "inherit", env: process.env });

try {
  console.log("[setup-db] Bundling SQL migrations for standalone runtime...");
  run("node backend/database/generate-migrations-json.mjs");
  console.log("[setup-db] Applying MySQL SQL migrations...");
  run("npx tsx -e \"import { runSqlMigrations } from './backend/database/migrate'; runSqlMigrations().then(r => { console.log('[setup-db] Migrations:', r); process.exit(0); }).catch(e => { console.error(e); process.exit(1); });\"");
  console.log("[setup-db] Seeding base data...");
  run("npx tsx database/seeds/seed.ts");
  console.log("[setup-db] Database ready");
} catch (err) {
  console.error(`[setup-db] Database setup failed: ${err.message}`);
  console.error("[setup-db] Failing the build so a site with a missing or broken schema is not deployed.");
  console.error("[setup-db] Set SKIP_DB_SETUP=true to build without a database (e.g. offline builds).");
  process.exit(1);
}
