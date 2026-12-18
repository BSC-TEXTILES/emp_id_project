-- 026: Lunch Amount Management.
--
-- Monthly lunch amount per employee (manual entry or Excel import), the import
-- staging area with row-level validation, a per-record change history and the
-- module settings. Employees, locations and departments come from the existing
-- masters: nothing here duplicates them.
--
-- Additive only: creates new tables and grants the new module to the existing
-- Admin and HR roles. No existing table, column or row is altered or removed.

-- ---------------------------------------------------------------------------
-- Import batches. The uploaded file is kept in private storage (storedPath);
-- clients download it only through the permission-checked API.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `lunch_imports` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `importCode` VARCHAR(40) NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `fileHash` CHAR(64) NOT NULL,
    `fileSize` INTEGER NOT NULL DEFAULT 0,
    `fileFormat` VARCHAR(10) NOT NULL,
    `sheetName` VARCHAR(120) NULL,
    `storedPath` VARCHAR(255) NULL,
    `status` ENUM('PREVIEWED', 'COMMITTED', 'DISCARDED', 'FAILED') NOT NULL DEFAULT 'PREVIEWED',
    `duplicateMode` ENUM('SKIP', 'UPDATE') NULL,
    `totalRows` INTEGER NOT NULL DEFAULT 0,
    `validRows` INTEGER NOT NULL DEFAULT 0,
    `invalidRows` INTEGER NOT NULL DEFAULT 0,
    `duplicateRows` INTEGER NOT NULL DEFAULT 0,
    `newRows` INTEGER NOT NULL DEFAULT 0,
    `existingRows` INTEGER NOT NULL DEFAULT 0,
    `insertedRows` INTEGER NOT NULL DEFAULT 0,
    `updatedRows` INTEGER NOT NULL DEFAULT 0,
    `skippedRows` INTEGER NOT NULL DEFAULT 0,
    `rejectedRows` INTEGER NOT NULL DEFAULT 0,
    `totalAmount` BIGINT NOT NULL DEFAULT 0,
    `columnMapping` JSON NULL,
    `headers` JSON NULL,
    `notices` JSON NULL,
    `errorMessage` VARCHAR(1000) NULL,
    `uploadedById` INTEGER NOT NULL,
    `uploadedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `committedById` INTEGER NULL,
    `committedAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `lunch_imports_importCode_key`(`importCode`),
    INDEX `lunch_imports_status_idx`(`status`, `uploadedAt`),
    INDEX `lunch_imports_fileHash_idx`(`fileHash`),
    INDEX `lunch_imports_uploadedById_idx`(`uploadedById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- One row per spreadsheet data row. `input` keeps the mapped cell text so a
-- corrected value or a new column mapping can be re-validated without
-- uploading the file again.
CREATE TABLE IF NOT EXISTS `lunch_import_rows` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `importId` INTEGER NOT NULL,
    `rowNumber` INTEGER NOT NULL,
    `input` JSON NOT NULL,
    `rawData` JSON NULL,
    `employeeCode` VARCHAR(40) NULL,
    `employeeName` VARCHAR(160) NULL,
    `employeeId` INTEGER NULL,
    `locationId` INTEGER NULL,
    `periodYear` SMALLINT NULL,
    `periodMonth` TINYINT NULL,
    `recordDate` DATE NULL,
    `lunchAmount` BIGINT NULL,
    `eligibleDays` SMALLINT NULL,
    `amountPaid` BIGINT NULL,
    `remarks` VARCHAR(500) NULL,
    `extraData` JSON NULL,
    `status` ENUM('VALID', 'INVALID', 'DUPLICATE', 'EXISTING') NOT NULL,
    `existingRecordId` INTEGER NULL,
    `unchanged` BOOLEAN NOT NULL DEFAULT false,
    `errors` JSON NULL,
    `warnings` JSON NULL,
    `edited` BOOLEAN NOT NULL DEFAULT false,
    `outcome` ENUM('INSERTED', 'UPDATED', 'SKIPPED', 'REJECTED') NULL,
    `recordId` INTEGER NULL,

    UNIQUE INDEX `lunch_import_rows_import_row_key`(`importId`, `rowNumber`),
    INDEX `lunch_import_rows_status_idx`(`importId`, `status`),
    INDEX `lunch_import_rows_employeeId_idx`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Lunch amount records. Amounts are stored in paise (like the loan ledger).
-- One live record per employee and month: `activeKey` is set while the record
-- is live and cleared when it is deleted, so a UNIQUE index enforces the rule
-- while deleted records stay in history.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `lunch_records` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `periodYear` SMALLINT NOT NULL,
    `periodMonth` TINYINT NOT NULL,
    `recordDate` DATE NOT NULL,
    `locationId` INTEGER NULL,
    `lunchAmount` BIGINT NOT NULL,
    `eligibleDays` SMALLINT NULL,
    `amountPaid` BIGINT NULL,
    `remarks` VARCHAR(500) NULL,
    `status` ENUM('PENDING', 'PARTIAL', 'PAID', 'ON_HOLD') NOT NULL DEFAULT 'PENDING',
    `extraData` JSON NULL,
    `source` ENUM('MANUAL', 'IMPORT') NOT NULL DEFAULT 'MANUAL',
    `importId` INTEGER NULL,
    `activeKey` VARCHAR(40) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedById` INTEGER NULL,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `deletedAt` DATETIME(3) NULL,
    `deletedById` INTEGER NULL,
    `deleteReason` VARCHAR(255) NULL,

    UNIQUE INDEX `lunch_records_activeKey_key`(`activeKey`),
    INDEX `lunch_records_period_idx`(`periodYear`, `periodMonth`),
    INDEX `lunch_records_employee_idx`(`employeeId`, `periodYear`, `periodMonth`),
    INDEX `lunch_records_location_idx`(`locationId`),
    INDEX `lunch_records_recordDate_idx`(`recordDate`),
    INDEX `lunch_records_importId_idx`(`importId`),
    INDEX `lunch_records_deletedAt_idx`(`deletedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Change history: one row per create / update / delete / restore, with the
-- values before and after. Written in the same transaction as the change.
CREATE TABLE IF NOT EXISTS `lunch_audit_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `recordId` INTEGER NULL,
    `importId` INTEGER NULL,
    `employeeId` INTEGER NULL,
    `action` VARCHAR(40) NOT NULL,
    `actorId` INTEGER NULL,
    `actorName` VARCHAR(120) NULL,
    `actorRole` VARCHAR(40) NULL,
    `beforeData` JSON NULL,
    `afterData` JSON NULL,
    `changedFields` JSON NULL,
    `reason` VARCHAR(255) NULL,
    `ip` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lunch_audit_logs_record_idx`(`recordId`, `createdAt`),
    INDEX `lunch_audit_logs_import_idx`(`importId`),
    INDEX `lunch_audit_logs_action_idx`(`action`, `createdAt`),
    INDEX `lunch_audit_logs_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lunch_settings` (
    `key` VARCHAR(60) NOT NULL,
    `value` TEXT NULL,
    `updatedById` INTEGER NULL,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `lunch_records` ADD CONSTRAINT `lunch_records_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lunch_records` ADD CONSTRAINT `lunch_records_importId_fkey` FOREIGN KEY (`importId`) REFERENCES `lunch_imports`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lunch_import_rows` ADD CONSTRAINT `lunch_import_rows_importId_fkey` FOREIGN KEY (`importId`) REFERENCES `lunch_imports`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

INSERT IGNORE INTO `lunch_settings` (`key`, `value`) VALUES
('max_lunch_amount', '100000'),
('max_eligible_days', '31'),
('import_max_rows', '5000'),
('require_eligible_days', 'false'),
('require_amount_paid', 'false'),
('require_location_match', 'false'),
('allow_future_periods', 'false'),
('daily_rate', '0'),
('custom_fields', '[]');

-- ---------------------------------------------------------------------------
-- Access: Admin gets the whole module; the HR roles get day-to-day work
-- (view, add, edit, import, export). Deleting records and changing settings
-- stay with Admin. INSERT IGNORE keeps re-runs harmless.
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT r.id, g.grant_key FROM `roles` r
JOIN (
  SELECT 'ADMIN' AS code, 'lunch_amount:view' AS grant_key UNION ALL
  SELECT 'ADMIN', 'lunch_amount:create' UNION ALL
  SELECT 'ADMIN', 'lunch_amount:edit' UNION ALL
  SELECT 'ADMIN', 'lunch_amount:upload' UNION ALL
  SELECT 'ADMIN', 'lunch_amount:export' UNION ALL
  SELECT 'ADMIN', 'lunch_amount:delete' UNION ALL
  SELECT 'ADMIN', 'lunch_amount:manage' UNION ALL
  SELECT 'HR_ADMIN', 'lunch_amount:view' UNION ALL
  SELECT 'HR_ADMIN', 'lunch_amount:create' UNION ALL
  SELECT 'HR_ADMIN', 'lunch_amount:edit' UNION ALL
  SELECT 'HR_ADMIN', 'lunch_amount:upload' UNION ALL
  SELECT 'HR_ADMIN', 'lunch_amount:export' UNION ALL
  SELECT 'HR_EXECUTIVE', 'lunch_amount:view' UNION ALL
  SELECT 'HR_EXECUTIVE', 'lunch_amount:create' UNION ALL
  SELECT 'HR_EXECUTIVE', 'lunch_amount:edit' UNION ALL
  SELECT 'HR_EXECUTIVE', 'lunch_amount:upload' UNION ALL
  SELECT 'HR_EXECUTIVE', 'lunch_amount:export'
) g ON g.code = r.code;
