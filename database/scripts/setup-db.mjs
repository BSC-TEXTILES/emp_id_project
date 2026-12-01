// Creates/updates the database tables and loads the base data (roles,
// permissions, translations, settings, admin logins). Runs during `npm run build`
// so a fresh Hostinger database is ready before the app starts.
//
// Safe to run repeatedly: `migrate deploy` only applies new migrations and the
// seed uses upserts (existing users and their passwords are never changed).
//
// Set SKIP_DB_SETUP=true to skip it (e.g. a local build with no database).
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.env.SKIP_DB_SETUP === "true") {
  console.log("[setup-db] SKIP_DB_SETUP=true, skipping migrations and seed");
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const run = (cmd) => execSync(cmd, { cwd: root, stdio: "inherit", env: process.env });
const runCapture = (cmd) =>
  execSync(cmd, { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: process.env }).toString();
const SCHEMA = "--schema database/schema.prisma";

function migrate() {
  try {
    process.stdout.write(runCapture(`npx prisma migrate deploy ${SCHEMA}`));
    return;
  } catch (err) {
    const out = `${err.stdout ?? ""}${err.stderr ?? ""}`;
    // P3005: database already has tables but no migration history (created
    // before migrations were baselined). Sync the schema without data loss,
    // then record every migration as applied so future deploys work normally.
    if (!out.includes("P3005")) throw new Error(out || err.message);
    console.log("[setup-db] Existing database without migration history: syncing schema and baselining...");
    run(`npx prisma db push --skip-generate ${SCHEMA}`);
    const dir = path.join(root, "database", "migrations");
    for (const name of fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory()).sort()) {
      run(`npx prisma migrate resolve --applied ${name} ${SCHEMA}`);
    }
  }
}

try {
  console.log("[setup-db] Applying database migrations...");
  migrate();
  console.log("[setup-db] Seeding base data...");
  run("npx tsx database/seeds/seed.ts");
  console.log("[setup-db] Database ready");
} catch (err) {
  console.warn(`[setup-db] Notice: Database setup failed during build (${err.message}).`);
  console.error("[setup-db] Deployment stopped: database setup must succeed before publishing. For an explicitly offline build, set SKIP_DB_SETUP=true.");
  process.exitCode = 1;
}
