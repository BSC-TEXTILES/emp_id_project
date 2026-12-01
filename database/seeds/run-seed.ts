/**
 * Compatibility helper for scripts that import the seed runner.
 * Prefer `npm run db:seed` (database/seeds/seed.ts) for command-line use.
 */
import { seedDatabase } from "./seed-database";
import { MysqlClient } from "../../backend/database/mysql-client";

const db = new MysqlClient();

async function run() {
  await seedDatabase();
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
