/**
 * CLI entry point for `npm run db:seed`, the build's database setup step, and
 * manual seeding.
 *
 * The seed logic itself lives in `seed-database.ts` so the application can also
 * call it at startup when it detects an empty database.
 */
import { seedDatabase } from "./seed-database";
import { MysqlClient } from "../../backend/database/mysql-client";

const db = new MysqlClient();

seedDatabase()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
