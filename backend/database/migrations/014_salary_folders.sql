-- 014: Custom Folder Creation & Versioned Salary Document Management
-- Additive and idempotent: never drops or modifies existing HRMS records.

CREATE TABLE IF NOT EXISTS `salary_folders` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(160) NOT NULL,
    `parentId` INTEGER NULL,
    `purpose` VARCHAR(40) NOT NULL DEFAULT 'CUSTOM',
    `salaryMonth` VARCHAR(7) NULL,
    `financialYear` VARCHAR(9) NULL,
    `locationCode` VARCHAR(20) NULL,
    `employeeId` INTEGER NULL,
    `description` TEXT NULL,
    `isArchived` BOOLEAN NOT NULL DEFAULT false,
    `archivedAt` DATETIME(3) NULL,
    `createdById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX `salary_folders_parentId_idx`(`parentId`),
    INDEX `salary_folders_salaryMonth_idx`(`salaryMonth`),
    INDEX `salary_folders_financialYear_idx`(`financialYear`),
    INDEX `salary_folders_employeeId_idx`(`employeeId`),
    INDEX `salary_folders_isArchived_idx`(`isArchived`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

SET @sd_folder := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'salary_documents' AND COLUMN_NAME = 'folderId');
SET @sql_sd_folder := IF(@sd_folder = 0, 'ALTER TABLE `salary_documents` ADD COLUMN `folderId` INTEGER NULL, ADD COLUMN `versionGroupId` VARCHAR(40) NULL, ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1, ADD COLUMN `isCurrent` BOOLEAN NOT NULL DEFAULT true, ADD COLUMN `isArchived` BOOLEAN NOT NULL DEFAULT false, ADD COLUMN `archivedAt` DATETIME(3) NULL, ADD COLUMN `description` TEXT NULL', 'DO 0');
PREPARE stmt_sd_folder FROM @sql_sd_folder;
EXECUTE stmt_sd_folder;
DEALLOCATE PREPARE stmt_sd_folder;
