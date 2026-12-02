import "../config/env";
import { MysqlClient } from "../database/mysql-client";
export { query, queryOne, execute, withTransaction, checkDatabaseHealth, closePool } from "../database/connection";

const globalForDb = globalThis as unknown as { mysqlDb?: MysqlClient; syncFailureCount?: number };

export const db = globalForDb.mysqlDb ?? new MysqlClient();

if (process.env.NODE_ENV !== "production") globalForDb.mysqlDb = db;

let syncPromise: Promise<void> | null = null;

async function columnExists(table: string, column: string): Promise<boolean> {
  const rows = await db.$queryRawUnsafe<{ n: bigint }[]>(
    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
    table,
    column,
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

async function addColumn(table: string, column: string, definition: string) {
  if (!(await columnExists(table, column))) {
    await db.$executeRawUnsafe(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  }
}

const CHARSET = "DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci";

/**
 * Safety net for deployments where the SQL migrations could not run
 * during the build: adds missing columns and tables (never drops anything).
 * The migrations in database/migrations remain the source of truth.
 *
 * Concurrent callers share one run, so the first request waits for the schema
 * instead of querying tables that are still being created.
 */
export function ensureDbSynced(): Promise<void> {
  // The production build prerenders pages in a sandbox without database access,
  // so connecting there only produced `connect EPERM 127.0.0.1:3306` for every
  // generation worker. Schema sync belongs to the running server, not the build.
  const building = process.env.NEXT_PHASE === "phase-production-build";
  if (building || process.env.SKIP_DB_SETUP === "true") {
    if (!building) {
      console.log("[db] SKIP_DB_SETUP=true; skipping the startup schema sync and seed.");
    }
    syncPromise = Promise.resolve();
    return syncPromise;
  }
  if (!syncPromise) {
    syncPromise = syncDatabase().catch((error) => {
      // Allow a later request to retry after a transient database failure.
      syncPromise = null;
      throw error;
    });
  }
  return syncPromise;
}

async function syncDatabase(): Promise<void> {
  try {
    // Always run the migration runner: it is a no-op on an up-to-date schema and
    // replays migrations when the ledger says applied but required tables are missing.
    const { runSqlMigrations } = await import("../database/migrate");
    const migrations = await runSqlMigrations();
    if (migrations.applied.length > 0) {
      console.log(`[db] applied migrations: ${migrations.applied.join(", ")}`);
    }

    // Ensure auth/login columns exist even on older pre-migration schemas.
    await addColumn("users", "employeeId", "INTEGER NULL");
    await addColumn("users", "dataScope", "ENUM('ALL', 'DEPARTMENTS', 'SELECTED', 'OWN') NOT NULL DEFAULT 'ALL'");
    await addColumn("users", "failedLoginCount", "INTEGER NOT NULL DEFAULT 0");
    await addColumn("users", "lockedUntil", "DATETIME(3) NULL");
    await addColumn("users", "passwordChangedAt", "DATETIME(3) NULL");
    await addColumn("users", "createdById", "INTEGER NULL");

    // Official BSC Store Location Addresses & Contact Details
    await db.$executeRawUnsafe(`
      UPDATE \`locations\` SET \`address\` = 'BSC Textiles, 1st Gate Road, Tilakwadi, Belagavi – 590006, Karnataka, India.', \`phone\` = '+91 90715 55508', \`email\` = 'bscdvgtechteam@gmail.com' WHERE \`code\` = 'BEL' OR \`name\` LIKE '%Belagavi%';
    `).catch(() => undefined);
    await db.$executeRawUnsafe(`
      UPDATE \`locations\` SET \`address\` = 'BSC Textiles, Medical College Road, MCC B Block, Kuvempu Nagar, Davangere – 577004, Karnataka, India.', \`phone\` = '+91 90715 55508', \`email\` = 'bscdvgtechteam@gmail.com' WHERE \`code\` = 'DAV' OR \`name\` LIKE '%Davangere%' OR \`name\` LIKE '%Davanagere%';
    `).catch(() => undefined);
    await db.$executeRawUnsafe(`
      UPDATE \`locations\` SET \`address\` = 'BSC Textiles, Parekh Vinayak Mall, BH Road, Shivamogga, Karnataka, India.', \`phone\` = '+91 90715 55508', \`email\` = 'bscdvgtechteam@gmail.com' WHERE \`code\` = 'SHI' OR \`name\` LIKE '%Shivamogga%' OR \`name\` LIKE '%Shimoga%';
    `).catch(() => undefined);

    for (const table of ["employees", "employee_registrations"]) {
      await addColumn(table, "guardianRelation", "ENUM('FATHER', 'HUSBAND') NOT NULL DEFAULT 'FATHER'");
      await addColumn(table, "certifications", "TEXT NULL");
      await addColumn(table, "otherInformation", "TEXT NULL");
    }

    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`registration_documents\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`registrationId\` INTEGER NOT NULL,
        \`categoryCode\` VARCHAR(50) NOT NULL,
        \`title\` VARCHAR(160) NOT NULL,
        \`fileName\` VARCHAR(255) NOT NULL,
        \`filePath\` VARCHAR(255) NOT NULL,
        \`mimeType\` VARCHAR(80) NOT NULL,
        \`size\` INTEGER NOT NULL,
        \`uploadedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`registration_documents_registrationId_idx\`(\`registrationId\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    // Loan enhancements tables
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_categories\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`code\` VARCHAR(40) NOT NULL,
        \`name\` VARCHAR(80) NOT NULL,
        \`nameKn\` VARCHAR(120) NULL,
        \`description\` VARCHAR(255) NULL,
        \`defaultInterestRate\` DECIMAL(5,2) NULL DEFAULT 0.00,
        \`defaultInterestMethod\` VARCHAR(20) NULL DEFAULT 'ZERO_INTEREST',
        \`maxTenure\` INTEGER NULL DEFAULT 600,
        \`maxAmount\` BIGINT NULL DEFAULT 100000000000,
        \`isActive\` BOOLEAN NOT NULL DEFAULT true,
        \`sortOrder\` INTEGER NOT NULL DEFAULT 0,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`loan_categories_code_key\`(\`code\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_settings\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`key\` VARCHAR(80) NOT NULL,
        \`value\` TEXT NULL,
        \`description\` VARCHAR(255) NULL,
        \`dataType\` VARCHAR(20) NOT NULL DEFAULT 'string',
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`loan_settings_key_key\`(\`key\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_import_batches\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`batchName\` VARCHAR(100) NOT NULL,
        \`fileName\` VARCHAR(255) NOT NULL,
        \`fileSize\` INTEGER NOT NULL,
        \`importType\` VARCHAR(40) NOT NULL,
        \`status\` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        \`totalRows\` INTEGER NOT NULL DEFAULT 0,
        \`validRows\` INTEGER NOT NULL DEFAULT 0,
        \`invalidRows\` INTEGER NOT NULL DEFAULT 0,
        \`duplicateRows\` INTEGER NOT NULL DEFAULT 0,
        \`cycleYear\` INTEGER NULL,
        \`uploadedById\` INTEGER NOT NULL,
        \`uploadedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`completedAt\` DATETIME(3) NULL,
        \`errorSummary\` TEXT NULL,
        INDEX \`loan_import_batches_uploadedAt_idx\`(\`uploadedAt\`),
        INDEX \`loan_import_batches_status_idx\`(\`status\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_import_rows\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`batchId\` INTEGER NOT NULL,
        \`rowNumber\` INTEGER NOT NULL,
        \`employeeCode\` VARCHAR(30) NULL,
        \`employeeName\` VARCHAR(120) NULL,
        \`loanReference\` VARCHAR(40) NULL,
        \`loanAmount\` BIGINT NULL,
        \`isValid\` BOOLEAN NOT NULL DEFAULT FALSE,
        \`isDuplicate\` BOOLEAN NOT NULL DEFAULT FALSE,
        \`errorMessage\` TEXT NULL,
        \`savedLoanId\` INTEGER NULL,
        \`savedRepaymentId\` INTEGER NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`loan_import_rows_batchId_idx\`(\`batchId\`),
        INDEX \`loan_import_rows_employeeCode_idx\`(\`employeeCode\`),
        UNIQUE INDEX \`loan_import_rows_batchId_rowNumber_key\`(\`batchId\`, \`rowNumber\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    // Role, team and individual module access (migration 20261202000000).
    await addColumn("roles", "isSystem", "BOOLEAN NOT NULL DEFAULT false");
    await addColumn("users", "teamId", "INTEGER NULL");
    await addColumn("users", "departmentId", "INTEGER NULL");
    await addColumn("users", "reportingManagerId", "INTEGER NULL");
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`teams\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`name\` VARCHAR(80) NOT NULL,
        \`description\` VARCHAR(255) NULL,
        \`managerId\` INTEGER NULL,
        \`isActive\` BOOLEAN NOT NULL DEFAULT true,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`teams_name_key\`(\`name\`),
        INDEX \`teams_managerId_idx\`(\`managerId\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`role_module_access\` (
        \`roleId\` INTEGER NOT NULL,
        \`grant\` VARCHAR(60) NOT NULL,
        PRIMARY KEY (\`roleId\`, \`grant\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`team_module_access\` (
        \`teamId\` INTEGER NOT NULL,
        \`grant\` VARCHAR(60) NOT NULL,
        PRIMARY KEY (\`teamId\`, \`grant\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`user_module_access\` (
        \`userId\` INTEGER NOT NULL,
        \`grant\` VARCHAR(60) NOT NULL,
        \`effect\` ENUM('GRANT', 'DENY') NOT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`userId\`, \`grant\`)
      ) ${CHARSET}`);

    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`birthday_notifications\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`employeeId\` INTEGER NOT NULL,
        \`employeeCode\` VARCHAR(30) NOT NULL,
        \`employeeName\` VARCHAR(120) NOT NULL,
        \`locationId\` INTEGER NULL,
        \`locationName\` VARCHAR(80) NULL,
        \`departmentName\` VARCHAR(80) NULL,
        \`notificationDate\` DATE NOT NULL,
        \`notifiedUserIds\` JSON NOT NULL,
        \`type\` VARCHAR(30) NOT NULL DEFAULT 'BIRTHDAY_TODAY',
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`sentAt\` DATETIME(3) NULL,
        UNIQUE INDEX \`birthday_notifications_unique_idx\`(\`employeeId\`, \`notificationDate\`, \`type\`),
        INDEX \`birthday_notifications_employeeId_idx\`(\`employeeId\`),
        INDEX \`birthday_notifications_date_idx\`(\`notificationDate\`),
        INDEX \`birthday_notifications_locationId_idx\`(\`locationId\`),
        INDEX \`birthday_notifications_type_idx\`(\`type\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`birthday_wishes\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`employeeId\` INTEGER NOT NULL,
        \`senderId\` INTEGER NOT NULL,
        \`senderName\` VARCHAR(120) NOT NULL,
        \`message\` TEXT NOT NULL,
        \`isPredefined\` BOOLEAN NOT NULL DEFAULT false,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`birthday_wishes_employeeId_idx\`(\`employeeId\`),
        INDEX \`birthday_wishes_senderId_idx\`(\`senderId\`),
        INDEX \`birthday_wishes_createdAt_idx\`(\`createdAt\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`notification_settings\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`userId\` INTEGER NOT NULL,
        \`birthdayEnabled\` BOOLEAN NOT NULL DEFAULT true,
        \`upcomingEnabled\` BOOLEAN NOT NULL DEFAULT true,
        \`upcomingDays\` INTEGER NOT NULL DEFAULT 7,
        \`reminderTime\` VARCHAR(10) NOT NULL DEFAULT '09:00',
        \`notifyOwnLocationOnly\` BOOLEAN NOT NULL DEFAULT true,
        \`notifyFloorManagers\` BOOLEAN NOT NULL DEFAULT true,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`notification_settings_userId_key\`(\`userId\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_import_batches\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`batchCode\` VARCHAR(60) NOT NULL,
        \`fileName\` VARCHAR(255) NOT NULL,
        \`storedPath\` VARCHAR(500) NULL,
        \`fileSize\` INTEGER NOT NULL DEFAULT 0,
        \`mimeType\` VARCHAR(120) NULL,
        \`sheetName\` VARCHAR(120) NULL,
        \`cycleStartYear\` INTEGER NULL,
        \`totalRows\` INTEGER NOT NULL DEFAULT 0,
        \`validRows\` INTEGER NOT NULL DEFAULT 0,
        \`importedRows\` INTEGER NOT NULL DEFAULT 0,
        \`updatedRows\` INTEGER NOT NULL DEFAULT 0,
        \`rejectedRows\` INTEGER NOT NULL DEFAULT 0,
        \`status\` VARCHAR(30) NOT NULL DEFAULT 'PREVIEWED',
        \`errorSummary\` TEXT NULL,
        \`resultsJson\` JSON NULL,
        \`uploadedById\` INTEGER NOT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`loan_import_batches_batchCode_key\`(\`batchCode\`),
        INDEX \`loan_import_batches_uploadedById_createdAt_idx\`(\`uploadedById\`, \`createdAt\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_import_errors\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`batchId\` INTEGER NOT NULL,
        \`rowNumber\` INTEGER NOT NULL,
        \`employeeCode\` VARCHAR(40) NULL,
        \`employeeName\` VARCHAR(160) NULL,
        \`errorMessage\` TEXT NOT NULL,
        \`rawRowJson\` JSON NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`loan_import_errors_batchId_idx\`(\`batchId\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    // If roles have never been given module access (seed did not run), carry
    // over their previous permissions so nobody loses access.
    if ((await db.roleModuleAccess.count()) === 0) {
      const { permissionKeysToGrants, ALL_GRANTS } = await import("./modules");
      const roles = await db.role.findMany({
        select: { id: true, code: true, permissions: { select: { permission: { select: { key: true } } } } },
      });
      for (const role of roles) {
        const grants =
          role.code === "SUPER_ADMIN" ? ALL_GRANTS : permissionKeysToGrants(role.permissions.map((p: any) => p.permission.key));
        if (grants.length) {
          await db.roleModuleAccess.createMany({ data: grants.map((grant) => ({ roleId: role.id, grant })), skipDuplicates: true });
        }
      }
    }

    // A deployment whose migrations ran but whose seed never completed has an
    // empty `users` table, so every login fails with 401. Seed once on startup.
    // SEED_RESET_PASSWORDS=true also runs the seed on every restart so the two
    // admin accounts can be reset to known passwords without a shell.
    const users = await db.user.count();
    const resetRequested = process.env.SEED_RESET_PASSWORDS === "true";
    const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@bsctextiles.com";
    const unactivatedSeedAdmin =
      Boolean(process.env.SEED_ADMIN_PASSWORD) &&
      Boolean(await db.user.findFirst({ where: { email: adminEmail, lastLoginAt: null }, select: { id: true } }));
    if ((users === 0 || resetRequested || unactivatedSeedAdmin) && process.env.SKIP_DB_SETUP !== "true") {
      console.log(
        users === 0
          ? "[db] No user accounts found; seeding base data..."
          : "[db] SEED_RESET_PASSWORDS=true; resetting the seeded accounts...",
      );
      try {
        const { seedDatabase } = await import("../../database/seeds/seed-database");
        await seedDatabase();
        console.log("[db] Base data seeded.");
      } catch (seedError) {
        const message = seedError instanceof Error ? seedError.message : String(seedError);
        console.error(`[db] Auto-seed failed: ${message}`);
        console.error(
          "[db] Set SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_HR_EMAIL and SEED_HR_PASSWORD (12+ characters in production), then restart the app.",
        );
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // The sync is retried by every request while the database is unreachable, so
    // the first failure is logged in full and the rest are counted, not spammed.
    const failures = (globalForDb.syncFailureCount = (globalForDb.syncFailureCount ?? 0) + 1);
    if (failures === 1 || failures % 25 === 0) {
      console.error(`[db] startup schema sync failed (attempt ${failures}): ${message}`);
    }
    if (failures === 1 && process.env.NODE_ENV !== "production" && error instanceof Error && error.stack) {
      console.error(error.stack);
    }
    throw error;
  }
}

// Auto-trigger on first server module load
if (typeof window === "undefined") {
  ensureDbSynced().catch(() => undefined);
}
