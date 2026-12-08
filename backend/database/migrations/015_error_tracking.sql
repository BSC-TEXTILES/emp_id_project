-- 015: Centralized Error Tracking, Deduplication & Performance Monitoring
-- Additive and idempotent: never drops or modifies existing HRMS tables.

CREATE TABLE IF NOT EXISTS `system_errors` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `errorCode` VARCHAR(40) NOT NULL,
    `fingerprint` VARCHAR(64) NOT NULL,
    `title` VARCHAR(220) NOT NULL,
    `description` TEXT NULL,
    `message` TEXT NOT NULL,
    `category` VARCHAR(40) NOT NULL DEFAULT 'API',
    `severity` VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    `moduleName` VARCHAR(80) NOT NULL DEFAULT 'general',
    `routePath` VARCHAR(255) NULL,
    `apiEndpoint` VARCHAR(255) NULL,
    `fileName` VARCHAR(255) NULL,
    `lineNumber` INTEGER NULL,
    `userId` INTEGER NULL,
    `locationId` INTEGER NULL,
    `locationName` VARCHAR(100) NULL,
    `browserInfo` VARCHAR(255) NULL,
    `correlationId` VARCHAR(80) NULL,
    `stackTrace` TEXT NULL,
    `occurrences` INTEGER NOT NULL DEFAULT 1,
    `affectedUsersCount` INTEGER NOT NULL DEFAULT 1,
    `firstOccurrenceAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastOccurrenceAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `status` VARCHAR(30) NOT NULL DEFAULT 'NEW',
    `assignedToId` INTEGER NULL,
    `assignedToName` VARCHAR(120) NULL,
    `investigationNotes` TEXT NULL,
    `resolutionDetails` TEXT NULL,
    `resolvedAt` DATETIME(3) NULL,
    `verifiedAt` DATETIME(3) NULL,
    `aiSuggestion` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `system_errors_fingerprint_key`(`fingerprint`),
    UNIQUE INDEX `system_errors_errorCode_key`(`errorCode`),
    INDEX `system_errors_severity_status_idx`(`severity`, `status`),
    INDEX `system_errors_category_module_idx`(`category`, `moduleName`),
    INDEX `system_errors_lastOccurrenceAt_idx`(`lastOccurrenceAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `system_error_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `errorId` INTEGER NOT NULL,
    `actorId` INTEGER NULL,
    `actorName` VARCHAR(120) NULL,
    `action` VARCHAR(60) NOT NULL,
    `fromStatus` VARCHAR(30) NULL,
    `toStatus` VARCHAR(30) NULL,
    `note` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `system_error_events_errorId_createdAt_idx`(`errorId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `performance_metrics` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `metricType` VARCHAR(30) NOT NULL,
    `moduleName` VARCHAR(80) NOT NULL,
    `routeOrEndpoint` VARCHAR(255) NOT NULL,
    `durationMs` INTEGER NOT NULL,
    `statusCode` INTEGER NULL,
    `locationId` INTEGER NULL,
    `recordedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `performance_metrics_type_recordedAt_idx`(`metricType`, `recordedAt`),
    INDEX `performance_metrics_module_recordedAt_idx`(`moduleName`, `recordedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
