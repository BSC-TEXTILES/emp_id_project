// Creates/updates the database tables and loads the base data (roles,
// permissions, translations, settings, admin logins). Runs during `npm run build`
// so a fresh Hostinger database is ready before the app starts.
//
// Safe to run repeatedly: `migrate deploy` only applies new migrations and the
// seed uses upserts (existing users and their passwords are never changed).
//
// Set SKIP_DB_SETUP=true to skip it (e.g. a local build with no database).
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
  console.log("[setup-db] Applying database migrations...");
  run("npx prisma migrate deploy --schema database/schema.prisma");
  console.log("[setup-db] Seeding base data...");
  run("npx tsx database/seeds/seed.ts");
  console.log("[setup-db] Database ready");
} catch (err) {
  console.warn(`[setup-db] Notice: Could not connect to database during build (${err.message}).`);
  console.warn(`[setup-db] Build will continue. Run 'npm run db:setup' after deployment when database is reachable.`);
}
