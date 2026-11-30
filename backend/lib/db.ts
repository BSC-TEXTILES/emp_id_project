import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

let syncStarted = false;

/**
 * Self-healing schema sync: automatically applies new columns and tables to the
 * live MySQL database if migrations were skipped during build. Safe and idempotent.
 */
export async function ensureDbSynced(): Promise<void> {
  if (syncStarted) return;
  syncStarted = true;

  try {
    // 1. Ensure new columns on employees table
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `employees` ADD COLUMN `certifications` TEXT NULL"
    ).catch(() => undefined);
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `employees` ADD COLUMN `otherInformation` TEXT NULL"
    ).catch(() => undefined);

    // 2. Ensure new columns on employee_registrations table
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `employee_registrations` ADD COLUMN `certifications` TEXT NULL"
    ).catch(() => undefined);
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `employee_registrations` ADD COLUMN `otherInformation` TEXT NULL"
    ).catch(() => undefined);

    // 3. Ensure registration_documents table exists
    await prisma.$executeRawUnsafe(`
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
      ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    `).catch(() => undefined);
  } catch {
    // Ignore errors during build or when database is unreachable
  }
}

// Auto-trigger on first server module load
if (typeof window === "undefined") {
  ensureDbSynced().catch(() => undefined);
}

