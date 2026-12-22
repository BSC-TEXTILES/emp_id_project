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

    // Audit ledger: database-level append-only guards (best effort; hosts that
    // deny CREATE TRIGGER still have the hash chain to detect tampering).
    const { ensureAuditGuards } = await import("./audit-trail/guards");
    await ensureAuditGuards();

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
      UPDATE \`locations\` SET \`address\` = 'Dental College Rd, MCC B Block, Kuvempu Nagar, Davangere, Karnataka 577004', \`phone\` = '+91 90715 55508', \`email\` = 'bscdvgtechteam@gmail.com' WHERE \`code\` = 'DAV' OR \`name\` LIKE '%Davangere%' OR \`name\` LIKE '%Davanagere%';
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
    await addColumn("loan_import_batches", "batchCode", "VARCHAR(60) NULL");
    await addColumn("loan_import_batches", "fileName", "VARCHAR(255) NULL");
    await addColumn("loan_import_batches", "storedPath", "VARCHAR(500) NULL");
    await addColumn("loan_import_batches", "fileSize", "INTEGER NOT NULL DEFAULT 0");
    await addColumn("loan_import_batches", "mimeType", "VARCHAR(120) NULL");
    await addColumn("loan_import_batches", "sheetName", "VARCHAR(120) NULL");
    await addColumn("loan_import_batches", "cycleStartYear", "INTEGER NULL");
    await addColumn("loan_import_batches", "totalRows", "INTEGER NOT NULL DEFAULT 0");
    await addColumn("loan_import_batches", "validRows", "INTEGER NOT NULL DEFAULT 0");
    await addColumn("loan_import_batches", "importedRows", "INTEGER NOT NULL DEFAULT 0");
    await addColumn("loan_import_batches", "updatedRows", "INTEGER NOT NULL DEFAULT 0");
    await addColumn("loan_import_batches", "rejectedRows", "INTEGER NOT NULL DEFAULT 0");
    await addColumn("loan_import_batches", "status", "VARCHAR(30) NOT NULL DEFAULT 'PREVIEWED'");
    await addColumn("loan_import_batches", "errorSummary", "TEXT NULL");
    await addColumn("loan_import_batches", "resultsJson", "JSON NULL");
    await addColumn("loan_import_batches", "uploadedById", "INTEGER NULL");
    await addColumn("loan_import_batches", "createdAt", "DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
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
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`salary_sheet_configs\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`name\` VARCHAR(160) NOT NULL,
        \`spreadsheetId\` VARCHAR(160) NOT NULL,
        \`spreadsheetUrl\` VARCHAR(500) NULL,
        \`sheetName\` VARCHAR(120) NOT NULL DEFAULT 'Sheet1',
        \`authMode\` VARCHAR(30) NOT NULL DEFAULT 'SERVICE_ACCOUNT',
        \`serviceAccountEmail\` VARCHAR(200) NULL,
        \`encryptedCredentials\` TEXT NULL,
        \`encryptedApiKey\` TEXT NULL,
        \`syncDirection\` VARCHAR(30) NOT NULL DEFAULT 'SHEET_TO_HRMS',
        \`syncSchedule\` VARCHAR(30) NOT NULL DEFAULT 'MANUAL',
        \`autoSyncEnabled\` BOOLEAN NOT NULL DEFAULT false,
        \`lastSyncAt\` DATETIME(3) NULL,
        \`lastSyncStatus\` VARCHAR(30) NOT NULL DEFAULT 'NEVER',
        \`lastSyncMessage\` TEXT NULL,
        \`isActive\` BOOLEAN NOT NULL DEFAULT true,
        \`createdById\` INTEGER NOT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX \`salary_sheet_configs_isActive_idx\`(\`isActive\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`employee_salary_structures\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`employeeId\` INTEGER NOT NULL,
        \`effectiveFrom\` DATE NOT NULL,
        \`basicPay\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`hra\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`da\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`specialAllowance\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`otherAllowances\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`allowancesJson\` JSON NULL,
        \`pfDeduction\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`esiDeduction\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`ptDeduction\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`tdsDeduction\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`loanDeduction\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`otherDeductions\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`deductionsJson\` JSON NULL,
        \`grossSalary\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`totalDeductions\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`netSalary\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`revisionReason\` VARCHAR(255) NULL,
        \`isCurrent\` BOOLEAN NOT NULL DEFAULT true,
        \`createdById\` INTEGER NOT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`employee_salary_structures_emp_eff_key\`(\`employeeId\`, \`effectiveFrom\`),
        INDEX \`employee_salary_structures_employeeId_isCurrent_idx\`(\`employeeId\`, \`isCurrent\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`salary_records\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`employeeId\` INTEGER NOT NULL,
        \`employeeCode\` VARCHAR(40) NOT NULL,
        \`salaryMonth\` VARCHAR(7) NOT NULL,
        \`financialYear\` VARCHAR(9) NOT NULL,
        \`basicPay\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`allowances\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`grossSalary\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`deductions\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`netSalary\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        \`allowancesJson\` JSON NULL,
        \`deductionsJson\` JSON NULL,
        \`paymentStatus\` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        \`paymentDate\` DATE NULL,
        \`paymentReference\` VARCHAR(120) NULL,
        \`documentationStatus\` VARCHAR(20) NOT NULL DEFAULT 'INCOMPLETE',
        \`syncStatus\` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        \`syncSource\` VARCHAR(30) NOT NULL DEFAULT 'HRMS',
        \`sheetRowNumber\` INTEGER NULL,
        \`sheetUpdatedAt\` DATETIME(3) NULL,
        \`hrmsUpdatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`remarks\` TEXT NULL,
        \`version\` INTEGER NOT NULL DEFAULT 1,
        \`updatedById\` INTEGER NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`salary_records_emp_month_key\`(\`employeeId\`, \`salaryMonth\`),
        INDEX \`salary_records_employeeCode_idx\`(\`employeeCode\`),
        INDEX \`salary_records_salaryMonth_idx\`(\`salaryMonth\`),
        INDEX \`salary_records_financialYear_idx\`(\`financialYear\`),
        INDEX \`salary_records_documentationStatus_idx\`(\`documentationStatus\`),
        INDEX \`salary_records_syncStatus_idx\`(\`syncStatus\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`salary_documents\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`employeeId\` INTEGER NOT NULL,
        \`salaryRecordId\` INTEGER NULL,
        \`financialYear\` VARCHAR(9) NOT NULL,
        \`salaryMonth\` VARCHAR(7) NULL,
        \`docType\` VARCHAR(40) NOT NULL DEFAULT 'SUPPORTING_DOC',
        \`title\` VARCHAR(200) NOT NULL,
        \`fileName\` VARCHAR(255) NOT NULL,
        \`filePath\` VARCHAR(500) NOT NULL,
        \`mimeType\` VARCHAR(120) NOT NULL,
        \`fileSize\` INTEGER NOT NULL DEFAULT 0,
        \`notes\` TEXT NULL,
        \`uploadedById\` INTEGER NOT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX \`salary_documents_employeeId_fy_idx\`(\`employeeId\`, \`financialYear\`),
        INDEX \`salary_documents_salaryRecordId_idx\`(\`salaryRecordId\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`salary_sync_logs\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`configId\` INTEGER NULL,
        \`direction\` VARCHAR(30) NOT NULL,
        \`triggerType\` VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
        \`status\` VARCHAR(20) NOT NULL DEFAULT 'RUNNING',
        \`totalRows\` INTEGER NOT NULL DEFAULT 0,
        \`createdCount\` INTEGER NOT NULL DEFAULT 0,
        \`updatedCount\` INTEGER NOT NULL DEFAULT 0,
        \`skippedCount\` INTEGER NOT NULL DEFAULT 0,
        \`conflictCount\` INTEGER NOT NULL DEFAULT 0,
        \`failedCount\` INTEGER NOT NULL DEFAULT 0,
        \`conflictsJson\` JSON NULL,
        \`errorsJson\` JSON NULL,
        \`backupSnapshotJson\` JSON NULL,
        \`triggeredById\` INTEGER NOT NULL,
        \`startedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`completedAt\` DATETIME(3) NULL,
        INDEX \`salary_sync_logs_configId_startedAt_idx\`(\`configId\`, \`startedAt\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`salary_folders\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`name\` VARCHAR(160) NOT NULL,
        \`parentId\` INTEGER NULL,
        \`purpose\` VARCHAR(40) NOT NULL DEFAULT 'CUSTOM',
        \`salaryMonth\` VARCHAR(7) NULL,
        \`financialYear\` VARCHAR(9) NULL,
        \`locationCode\` VARCHAR(20) NULL,
        \`employeeId\` INTEGER NULL,
        \`description\` TEXT NULL,
        \`isArchived\` BOOLEAN NOT NULL DEFAULT false,
        \`archivedAt\` DATETIME(3) NULL,
        \`createdById\` INTEGER NOT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX \`salary_folders_parentId_idx\`(\`parentId\`),
        INDEX \`salary_folders_salaryMonth_idx\`(\`salaryMonth\`),
        INDEX \`salary_folders_financialYear_idx\`(\`financialYear\`),
        INDEX \`salary_folders_employeeId_idx\`(\`employeeId\`),
        INDEX \`salary_folders_isArchived_idx\`(\`isArchived\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await addColumn("salary_documents", "folderId", "INTEGER NULL");
    await addColumn("salary_documents", "versionGroupId", "VARCHAR(40) NULL");
    await addColumn("salary_documents", "version", "INTEGER NOT NULL DEFAULT 1");
    await addColumn("salary_documents", "isCurrent", "BOOLEAN NOT NULL DEFAULT true");
    await addColumn("salary_documents", "isArchived", "BOOLEAN NOT NULL DEFAULT false");
    await addColumn("salary_documents", "archivedAt", "DATETIME(3) NULL");
    await addColumn("salary_documents", "description", "TEXT NULL");
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`system_errors\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`errorCode\` VARCHAR(40) NOT NULL,
        \`fingerprint\` VARCHAR(64) NOT NULL,
        \`title\` VARCHAR(220) NOT NULL,
        \`description\` TEXT NULL,
        \`message\` TEXT NOT NULL,
        \`category\` VARCHAR(40) NOT NULL DEFAULT 'API',
        \`severity\` VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
        \`moduleName\` VARCHAR(80) NOT NULL DEFAULT 'general',
        \`routePath\` VARCHAR(255) NULL,
        \`apiEndpoint\` VARCHAR(255) NULL,
        \`fileName\` VARCHAR(255) NULL,
        \`lineNumber\` INTEGER NULL,
        \`userId\` INTEGER NULL,
        \`locationId\` INTEGER NULL,
        \`locationName\` VARCHAR(100) NULL,
        \`browserInfo\` VARCHAR(255) NULL,
        \`correlationId\` VARCHAR(80) NULL,
        \`stackTrace\` TEXT NULL,
        \`occurrences\` INTEGER NOT NULL DEFAULT 1,
        \`affectedUsersCount\` INTEGER NOT NULL DEFAULT 1,
        \`firstOccurrenceAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`lastOccurrenceAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`status\` VARCHAR(30) NOT NULL DEFAULT 'NEW',
        \`assignedToId\` INTEGER NULL,
        \`assignedToName\` VARCHAR(120) NULL,
        \`investigationNotes\` TEXT NULL,
        \`resolutionDetails\` TEXT NULL,
        \`resolvedAt\` DATETIME(3) NULL,
        \`verifiedAt\` DATETIME(3) NULL,
        \`aiSuggestion\` TEXT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`system_errors_fingerprint_key\`(\`fingerprint\`),
        UNIQUE INDEX \`system_errors_errorCode_key\`(\`errorCode\`),
        INDEX \`system_errors_severity_status_idx\`(\`severity\`, \`status\`),
        INDEX \`system_errors_category_module_idx\`(\`category\`, \`moduleName\`),
        INDEX \`system_errors_lastOccurrenceAt_idx\`(\`lastOccurrenceAt\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`system_error_events\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`errorId\` INTEGER NOT NULL,
        \`actorId\` INTEGER NULL,
        \`actorName\` VARCHAR(120) NULL,
        \`action\` VARCHAR(60) NOT NULL,
        \`fromStatus\` VARCHAR(30) NULL,
        \`toStatus\` VARCHAR(30) NULL,
        \`note\` TEXT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`system_error_events_errorId_createdAt_idx\`(\`errorId\`, \`createdAt\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`performance_metrics\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`metricType\` VARCHAR(30) NOT NULL,
        \`moduleName\` VARCHAR(80) NOT NULL,
        \`routeOrEndpoint\` VARCHAR(255) NOT NULL,
        \`durationMs\` INTEGER NOT NULL,
        \`statusCode\` INTEGER NULL,
        \`locationId\` INTEGER NULL,
        \`recordedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`performance_metrics_type_recordedAt_idx\`(\`metricType\`, \`recordedAt\`),
        INDEX \`performance_metrics_module_recordedAt_idx\`(\`moduleName\`, \`recordedAt\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`dynamic_masters\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`category\` VARCHAR(60) NOT NULL,
        \`name\` VARCHAR(140) NOT NULL,
        \`normalizedName\` VARCHAR(140) NOT NULL,
        \`code\` VARCHAR(50) NULL,
        \`description\` VARCHAR(500) NULL,
        \`locationId\` INTEGER NULL,
        \`scopeKey\` VARCHAR(40) NOT NULL DEFAULT 'GLOBAL',
        \`isActive\` BOOLEAN NOT NULL DEFAULT true,
        \`businessDate\` DATE NOT NULL,
        \`dateMode\` ENUM('AUTO', 'MANUAL') NOT NULL DEFAULT 'AUTO',
        \`createdById\` INTEGER NULL,
        \`updatedById\` INTEGER NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`dynamic_masters_cat_norm_scope_key\`(\`category\`, \`normalizedName\`, \`scopeKey\`),
        INDEX \`dynamic_masters_category_active_idx\`(\`category\`, \`isActive\`, \`name\`),
        INDEX \`dynamic_masters_location_idx\`(\`locationId\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`org_master_imports\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`importCode\` VARCHAR(40) NOT NULL,
        \`fileName\` VARCHAR(255) NOT NULL,
        \`fileType\` VARCHAR(20) NOT NULL,
        \`category\` VARCHAR(60) NOT NULL,
        \`status\` VARCHAR(20) NOT NULL DEFAULT 'COMMITTED',
        \`totalRows\` INTEGER NOT NULL DEFAULT 0,
        \`createdCount\` INTEGER NOT NULL DEFAULT 0,
        \`updatedCount\` INTEGER NOT NULL DEFAULT 0,
        \`skippedCount\` INTEGER NOT NULL DEFAULT 0,
        \`failedCount\` INTEGER NOT NULL DEFAULT 0,
        \`errorsJson\` TEXT NULL,
        \`uploadedById\` INTEGER NULL,
        \`uploadedByName\` VARCHAR(120) NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`org_master_imports_createdAt_idx\`(\`createdAt\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`universal_images\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`imageCode\` VARCHAR(64) NOT NULL,
        \`moduleName\` VARCHAR(64) NOT NULL,
        \`recordId\` VARCHAR(128) NOT NULL,
        \`versionGroupId\` VARCHAR(64) NOT NULL,
        \`version\` INTEGER NOT NULL DEFAULT 1,
        \`isCurrent\` TINYINT(1) NOT NULL DEFAULT 1,
        \`title\` VARCHAR(255) NULL,
        \`altText\` VARCHAR(255) NULL,
        \`originalFileName\` VARCHAR(255) NOT NULL,
        \`format\` VARCHAR(32) NOT NULL,
        \`mimeType\` VARCHAR(128) NOT NULL,
        \`width\` INTEGER NULL,
        \`height\` INTEGER NULL,
        \`fileSize\` INTEGER NOT NULL,
        \`isAnimated\` TINYINT(1) NOT NULL DEFAULT 0,
        \`originalPath\` VARCHAR(512) NOT NULL,
        \`thumbnailPath\` VARCHAR(512) NULL,
        \`webpPath\` VARCHAR(512) NULL,
        \`uploadedById\` INTEGER NULL,
        \`isArchived\` TINYINT(1) NOT NULL DEFAULT 0,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`universal_images_imageCode_key\`(\`imageCode\`),
        INDEX \`universal_images_module_record_idx\`(\`moduleName\`, \`recordId\`, \`isCurrent\`, \`isArchived\`),
        INDEX \`universal_images_versionGroup_idx\`(\`versionGroupId\`, \`version\`),
        INDEX \`universal_images_uploadedById_idx\`(\`uploadedById\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);

    if (!(await columnExists("loans", "actualCompletionDate"))) {
      await db.$executeRawUnsafe("ALTER TABLE `loans` ADD COLUMN `actualCompletionDate` DATE NULL").catch(() => undefined);
    }
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_excel_imports\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`importCode\` VARCHAR(40) NOT NULL,
        \`fileName\` VARCHAR(255) NOT NULL,
        \`fileHash\` CHAR(64) NOT NULL,
        \`fileSize\` INTEGER NOT NULL DEFAULT 0,
        \`fileFormat\` VARCHAR(10) NOT NULL,
        \`sheetName\` VARCHAR(120) NULL,
        \`layout\` VARCHAR(30) NOT NULL,
        \`periodYear\` INTEGER NOT NULL,
        \`periodMonth\` INTEGER NOT NULL,
        \`storedPath\` VARCHAR(500) NULL,
        \`status\` VARCHAR(20) NOT NULL DEFAULT 'PREVIEWED',
        \`totalRows\` INTEGER NOT NULL DEFAULT 0,
        \`validRows\` INTEGER NOT NULL DEFAULT 0,
        \`warningRows\` INTEGER NOT NULL DEFAULT 0,
        \`invalidRows\` INTEGER NOT NULL DEFAULT 0,
        \`duplicateRows\` INTEGER NOT NULL DEFAULT 0,
        \`appliedRows\` INTEGER NOT NULL DEFAULT 0,
        \`newLoans\` INTEGER NOT NULL DEFAULT 0,
        \`totalPrincipal\` BIGINT NOT NULL DEFAULT 0,
        \`totalInterest\` BIGINT NOT NULL DEFAULT 0,
        \`totalRecovered\` BIGINT NOT NULL DEFAULT 0,
        \`columnMapping\` JSON NULL,
        \`notices\` JSON NULL,
        \`uploadedById\` INTEGER NOT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`committedAt\` DATETIME(3) NULL,
        \`committedById\` INTEGER NULL,
        \`reversedAt\` DATETIME(3) NULL,
        \`reversedById\` INTEGER NULL,
        \`reversalReason\` TEXT NULL,
        \`committedHash\` CHAR(64) NULL,
        UNIQUE INDEX \`loan_excel_imports_importCode_key\`(\`importCode\`),
        UNIQUE INDEX \`loan_excel_imports_committedHash_key\`(\`committedHash\`),
        INDEX \`loan_excel_imports_period_idx\`(\`periodYear\`, \`periodMonth\`, \`status\`),
        INDEX \`loan_excel_imports_fileHash_idx\`(\`fileHash\`),
        INDEX \`loan_excel_imports_createdAt_idx\`(\`createdAt\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_excel_import_rows\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`importId\` INTEGER NOT NULL,
        \`rowNumber\` INTEGER NOT NULL,
        \`sheetRow\` INTEGER NOT NULL,
        \`employeeCode\` VARCHAR(40) NULL,
        \`employeeName\` VARCHAR(160) NULL,
        \`employeeId\` INTEGER NULL,
        \`loanId\` INTEGER NULL,
        \`loanReference\` VARCHAR(60) NULL,
        \`periodYear\` INTEGER NOT NULL,
        \`periodMonth\` INTEGER NOT NULL,
        \`loanAmount\` BIGINT NULL,
        \`emiAmount\` BIGINT NULL,
        \`principalAmount\` BIGINT NULL,
        \`interestAmount\` BIGINT NULL,
        \`totalAmount\` BIGINT NULL,
        \`sheetBalance\` BIGINT NULL,
        \`recoveryDate\` DATE NULL,
        \`allocation\` VARCHAR(20) NOT NULL DEFAULT 'SCHEDULE',
        \`action\` VARCHAR(30) NOT NULL DEFAULT 'NONE',
        \`status\` VARCHAR(20) NOT NULL DEFAULT 'INVALID',
        \`errors\` JSON NULL,
        \`warnings\` JSON NULL,
        \`rawData\` JSON NULL,
        \`plan\` JSON NULL,
        \`recoveryRecordId\` INTEGER NULL,
        \`createdLoanId\` INTEGER NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`loan_excel_import_rows_import_row_key\`(\`importId\`, \`rowNumber\`),
        INDEX \`loan_excel_import_rows_employeeCode_idx\`(\`employeeCode\`),
        INDEX \`loan_excel_import_rows_loanId_idx\`(\`loanId\`),
        INDEX \`loan_excel_import_rows_status_idx\`(\`importId\`, \`status\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_recovery_records\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`loanId\` INTEGER NOT NULL,
        \`employeeId\` INTEGER NOT NULL,
        \`periodYear\` INTEGER NOT NULL,
        \`periodMonth\` INTEGER NOT NULL,
        \`scheduledAmount\` BIGINT NOT NULL DEFAULT 0,
        \`arrearsBefore\` BIGINT NOT NULL DEFAULT 0,
        \`principalRecovered\` BIGINT NOT NULL DEFAULT 0,
        \`interestRecovered\` BIGINT NOT NULL DEFAULT 0,
        \`totalRecovered\` BIGINT NOT NULL DEFAULT 0,
        \`shortfall\` BIGINT NOT NULL DEFAULT 0,
        \`advanceAmount\` BIGINT NOT NULL DEFAULT 0,
        \`principalOutstandingAfter\` BIGINT NOT NULL DEFAULT 0,
        \`outstandingAfter\` BIGINT NOT NULL DEFAULT 0,
        \`status\` VARCHAR(20) NOT NULL,
        \`allocation\` VARCHAR(20) NOT NULL DEFAULT 'SCHEDULE',
        \`source\` VARCHAR(20) NOT NULL,
        \`importId\` INTEGER NULL,
        \`importRowId\` INTEGER NULL,
        \`repaymentId\` INTEGER NULL,
        \`recoveryDate\` DATE NOT NULL,
        \`remarks\` TEXT NULL,
        \`createdById\` INTEGER NOT NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`reversedAt\` DATETIME(3) NULL,
        \`reversedById\` INTEGER NULL,
        \`reversalReason\` TEXT NULL,
        \`importKey\` VARCHAR(40) NULL,
        UNIQUE INDEX \`loan_recovery_records_importKey_key\`(\`importKey\`),
        INDEX \`loan_recovery_records_loan_period_idx\`(\`loanId\`, \`periodYear\`, \`periodMonth\`),
        INDEX \`loan_recovery_records_employeeId_idx\`(\`employeeId\`),
        INDEX \`loan_recovery_records_period_idx\`(\`periodYear\`, \`periodMonth\`),
        INDEX \`loan_recovery_records_importId_idx\`(\`importId\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_notifications\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`recipientUserId\` INTEGER NOT NULL,
        \`type\` VARCHAR(40) NOT NULL,
        \`severity\` VARCHAR(10) NOT NULL DEFAULT 'INFO',
        \`title\` VARCHAR(200) NOT NULL,
        \`message\` TEXT NULL,
        \`employeeId\` INTEGER NULL,
        \`loanId\` INTEGER NULL,
        \`importId\` INTEGER NULL,
        \`employeeCode\` VARCHAR(40) NULL,
        \`employeeName\` VARCHAR(160) NULL,
        \`employeeMobile\` VARCHAR(20) NULL,
        \`locationName\` VARCHAR(80) NULL,
        \`amountDue\` BIGINT NULL,
        \`dueDate\` DATE NULL,
        \`outstandingBalance\` BIGINT NULL,
        \`paymentStatus\` VARCHAR(30) NULL,
        \`link\` VARCHAR(255) NULL,
        \`dedupeKey\` VARCHAR(160) NOT NULL,
        \`isRead\` BOOLEAN NOT NULL DEFAULT false,
        \`readAt\` DATETIME(3) NULL,
        \`acknowledgedAt\` DATETIME(3) NULL,
        \`acknowledgementNote\` VARCHAR(500) NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE INDEX \`loan_notifications_recipient_dedupe_key\`(\`recipientUserId\`, \`dedupeKey\`),
        INDEX \`loan_notifications_recipient_read_idx\`(\`recipientUserId\`, \`isRead\`, \`createdAt\`),
        INDEX \`loan_notifications_type_idx\`(\`type\`, \`createdAt\`),
        INDEX \`loan_notifications_employeeId_idx\`(\`employeeId\`),
        PRIMARY KEY (\`id\`)
      ) ${CHARSET}`);
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`loan_audit_logs\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`actorId\` INTEGER NULL,
        \`actorName\` VARCHAR(120) NULL,
        \`actorRole\` VARCHAR(40) NULL,
        \`action\` VARCHAR(60) NOT NULL,
        \`entityType\` VARCHAR(40) NOT NULL,
        \`entityId\` INTEGER NULL,
        \`loanId\` INTEGER NULL,
        \`employeeId\` INTEGER NULL,
        \`importId\` INTEGER NULL,
        \`details\` JSON NULL,
        \`ip\` VARCHAR(64) NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`loan_audit_logs_entity_idx\`(\`entityType\`, \`entityId\`),
        INDEX \`loan_audit_logs_loanId_idx\`(\`loanId\`),
        INDEX \`loan_audit_logs_importId_idx\`(\`importId\`),
        INDEX \`loan_audit_logs_createdAt_idx\`(\`createdAt\`),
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

    // ID card digital profile (migration 021 & 030): store map links, QR revocation
    // details, design versioning and official social media accounts.
    await addColumn("locations", "pincode", "VARCHAR(10) NULL");
    await addColumn("locations", "mapUrl", "VARCHAR(500) NULL");
    await addColumn("locations", "latitude", "DOUBLE NULL");
    await addColumn("locations", "longitude", "DOUBLE NULL");
    await addColumn("employee_qr_tokens", "revokedById", "INTEGER NULL");
    await addColumn("employee_qr_tokens", "revokeReason", "VARCHAR(255) NULL");
    await addColumn("employee_qr_tokens", "reactivatedAt", "DATETIME(3) NULL");
    await addColumn("employee_qr_tokens", "cardDesignVersion", "VARCHAR(40) NOT NULL DEFAULT 'v2-bsc-2026'");
    await addColumn("employee_qr_tokens", "replacedByTokenId", "INTEGER NULL");
    await addColumn("employee_qr_tokens", "migrationBatchId", "VARCHAR(64) NULL");
    await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`company_social_links\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`platform\` VARCHAR(30) NOT NULL,
        \`label\` VARCHAR(80) NOT NULL,
        \`handle\` VARCHAR(120) NULL,
        \`url\` VARCHAR(500) NOT NULL,
        \`isActive\` BOOLEAN NOT NULL DEFAULT true,
        \`sortOrder\` INTEGER NOT NULL DEFAULT 0,
        \`updatedById\` INTEGER NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        INDEX \`company_social_links_active_idx\` (\`isActive\`, \`sortOrder\`)
      ) ${CHARSET}
    `);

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

    // One-time system-wide migration of existing employee ID cards & legacy QR tokens
    // to the approved v2 design and unified QR token system (never deletes or alters
    // employee records; idempotent via system_settings marker).
    if (process.env.SKIP_DB_SETUP !== "true") {
      const migDone = (await db.systemSetting
        .findUnique({ where: { key: "id_card_v2_initial_migration_done" }, select: { value: true } })
        .catch(() => null)) as { value?: string | null } | null;
      if (migDone?.value !== "true") {
        const { migrateExistingIdCardsAndQrCodes } = await import("./id-card/migration");
        await migrateExistingIdCardsAndQrCodes({
          actor: { id: null, name: "System Startup Migration", roleCode: "SYSTEM" },
          mode: "migrate_legacy_or_missing",
          trigger: "AUTO_STARTUP_MIGRATION",
        }).catch((migErr) => {
          console.warn(
            "[db] Initial ID card & QR migration deferred:",
            migErr instanceof Error ? migErr.message : migErr,
          );
        });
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
