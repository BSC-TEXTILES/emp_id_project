-- 017: Employee loan recovery system (monthly Excel import, recovery records,
-- notifications, audit log, settings, access grants).
-- Additive and idempotent: never drops or rewrites existing loan data.
-- The ledger stays in loans / loan_installments / loan_repayments / loan_allocations;
-- employee_loans, employee_loan_installments and employee_loan_transactions are
-- read-only views over those tables, so no loan record is ever duplicated.

CREATE TABLE IF NOT EXISTS `loan_excel_imports` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `importCode` VARCHAR(40) NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `fileHash` CHAR(64) NOT NULL,
    `fileSize` INTEGER NOT NULL DEFAULT 0,
    `fileFormat` VARCHAR(10) NOT NULL,
    `sheetName` VARCHAR(120) NULL,
    `layout` VARCHAR(30) NOT NULL,
    `periodYear` INTEGER NOT NULL,
    `periodMonth` INTEGER NOT NULL,
    `storedPath` VARCHAR(500) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'PREVIEWED',
    `totalRows` INTEGER NOT NULL DEFAULT 0,
    `validRows` INTEGER NOT NULL DEFAULT 0,
    `warningRows` INTEGER NOT NULL DEFAULT 0,
    `invalidRows` INTEGER NOT NULL DEFAULT 0,
    `duplicateRows` INTEGER NOT NULL DEFAULT 0,
    `appliedRows` INTEGER NOT NULL DEFAULT 0,
    `newLoans` INTEGER NOT NULL DEFAULT 0,
    `totalPrincipal` BIGINT NOT NULL DEFAULT 0,
    `totalInterest` BIGINT NOT NULL DEFAULT 0,
    `totalRecovered` BIGINT NOT NULL DEFAULT 0,
    `columnMapping` JSON NULL,
    `notices` JSON NULL,
    `uploadedById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `committedAt` DATETIME(3) NULL,
    `committedById` INTEGER NULL,
    `reversedAt` DATETIME(3) NULL,
    `reversedById` INTEGER NULL,
    `reversalReason` TEXT NULL,
    `committedHash` CHAR(64) GENERATED ALWAYS AS (IF(`status` = 'COMMITTED', `fileHash`, NULL)) STORED,

    UNIQUE INDEX `loan_excel_imports_importCode_key`(`importCode`),
    UNIQUE INDEX `loan_excel_imports_committedHash_key`(`committedHash`),
    INDEX `loan_excel_imports_period_idx`(`periodYear`, `periodMonth`, `status`),
    INDEX `loan_excel_imports_fileHash_idx`(`fileHash`),
    INDEX `loan_excel_imports_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `loan_excel_import_rows` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `importId` INTEGER NOT NULL,
    `rowNumber` INTEGER NOT NULL,
    `sheetRow` INTEGER NOT NULL,
    `employeeCode` VARCHAR(40) NULL,
    `employeeName` VARCHAR(160) NULL,
    `employeeId` INTEGER NULL,
    `loanId` INTEGER NULL,
    `loanReference` VARCHAR(60) NULL,
    `periodYear` INTEGER NOT NULL,
    `periodMonth` INTEGER NOT NULL,
    `loanAmount` BIGINT NULL,
    `emiAmount` BIGINT NULL,
    `principalAmount` BIGINT NULL,
    `interestAmount` BIGINT NULL,
    `totalAmount` BIGINT NULL,
    `sheetBalance` BIGINT NULL,
    `recoveryDate` DATE NULL,
    `allocation` VARCHAR(20) NOT NULL DEFAULT 'SCHEDULE',
    `action` VARCHAR(30) NOT NULL DEFAULT 'NONE',
    `status` VARCHAR(20) NOT NULL DEFAULT 'INVALID',
    `errors` JSON NULL,
    `warnings` JSON NULL,
    `rawData` JSON NULL,
    `plan` JSON NULL,
    `recoveryRecordId` INTEGER NULL,
    `createdLoanId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `loan_excel_import_rows_import_row_key`(`importId`, `rowNumber`),
    INDEX `loan_excel_import_rows_employeeCode_idx`(`employeeCode`),
    INDEX `loan_excel_import_rows_loanId_idx`(`loanId`),
    INDEX `loan_excel_import_rows_status_idx`(`importId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `loan_recovery_records` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `loanId` INTEGER NOT NULL,
    `employeeId` INTEGER NOT NULL,
    `periodYear` INTEGER NOT NULL,
    `periodMonth` INTEGER NOT NULL,
    `scheduledAmount` BIGINT NOT NULL DEFAULT 0,
    `arrearsBefore` BIGINT NOT NULL DEFAULT 0,
    `principalRecovered` BIGINT NOT NULL DEFAULT 0,
    `interestRecovered` BIGINT NOT NULL DEFAULT 0,
    `totalRecovered` BIGINT NOT NULL DEFAULT 0,
    `shortfall` BIGINT NOT NULL DEFAULT 0,
    `advanceAmount` BIGINT NOT NULL DEFAULT 0,
    `principalOutstandingAfter` BIGINT NOT NULL DEFAULT 0,
    `outstandingAfter` BIGINT NOT NULL DEFAULT 0,
    `status` VARCHAR(20) NOT NULL,
    `allocation` VARCHAR(20) NOT NULL DEFAULT 'SCHEDULE',
    `source` VARCHAR(20) NOT NULL,
    `importId` INTEGER NULL,
    `importRowId` INTEGER NULL,
    `repaymentId` INTEGER NULL,
    `recoveryDate` DATE NOT NULL,
    `remarks` TEXT NULL,
    `createdById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `reversedAt` DATETIME(3) NULL,
    `reversedById` INTEGER NULL,
    `reversalReason` TEXT NULL,
    `importKey` VARCHAR(40) GENERATED ALWAYS AS (IF(`reversedAt` IS NULL AND `source` = 'EXCEL_IMPORT', CONCAT(`loanId`, '-', `periodYear`, '-', `periodMonth`), NULL)) STORED,

    UNIQUE INDEX `loan_recovery_records_importKey_key`(`importKey`),
    INDEX `loan_recovery_records_loan_period_idx`(`loanId`, `periodYear`, `periodMonth`),
    INDEX `loan_recovery_records_employeeId_idx`(`employeeId`),
    INDEX `loan_recovery_records_period_idx`(`periodYear`, `periodMonth`),
    INDEX `loan_recovery_records_importId_idx`(`importId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `loan_notifications` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `recipientUserId` INTEGER NOT NULL,
    `type` VARCHAR(40) NOT NULL,
    `severity` VARCHAR(10) NOT NULL DEFAULT 'INFO',
    `title` VARCHAR(200) NOT NULL,
    `message` TEXT NULL,
    `employeeId` INTEGER NULL,
    `loanId` INTEGER NULL,
    `importId` INTEGER NULL,
    `employeeCode` VARCHAR(40) NULL,
    `employeeName` VARCHAR(160) NULL,
    `employeeMobile` VARCHAR(20) NULL,
    `locationName` VARCHAR(80) NULL,
    `amountDue` BIGINT NULL,
    `dueDate` DATE NULL,
    `outstandingBalance` BIGINT NULL,
    `paymentStatus` VARCHAR(30) NULL,
    `link` VARCHAR(255) NULL,
    `dedupeKey` VARCHAR(160) NOT NULL,
    `isRead` BOOLEAN NOT NULL DEFAULT false,
    `readAt` DATETIME(3) NULL,
    `acknowledgedAt` DATETIME(3) NULL,
    `acknowledgementNote` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `loan_notifications_recipient_dedupe_key`(`recipientUserId`, `dedupeKey`),
    INDEX `loan_notifications_recipient_read_idx`(`recipientUserId`, `isRead`, `createdAt`),
    INDEX `loan_notifications_type_idx`(`type`, `createdAt`),
    INDEX `loan_notifications_employeeId_idx`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `loan_audit_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `actorId` INTEGER NULL,
    `actorName` VARCHAR(120) NULL,
    `actorRole` VARCHAR(40) NULL,
    `action` VARCHAR(60) NOT NULL,
    `entityType` VARCHAR(40) NOT NULL,
    `entityId` INTEGER NULL,
    `loanId` INTEGER NULL,
    `employeeId` INTEGER NULL,
    `importId` INTEGER NULL,
    `details` JSON NULL,
    `ip` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `loan_audit_logs_entity_idx`(`entityType`, `entityId`),
    INDEX `loan_audit_logs_loanId_idx`(`loanId`),
    INDEX `loan_audit_logs_importId_idx`(`importId`),
    INDEX `loan_audit_logs_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `loan_excel_imports` ADD CONSTRAINT `loan_excel_imports_uploadedById_fkey` FOREIGN KEY (`uploadedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `loan_excel_import_rows` ADD CONSTRAINT `loan_excel_import_rows_importId_fkey` FOREIGN KEY (`importId`) REFERENCES `loan_excel_imports`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `loan_excel_import_rows` ADD CONSTRAINT `loan_excel_import_rows_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `loan_excel_import_rows` ADD CONSTRAINT `loan_excel_import_rows_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `loan_recovery_records` ADD CONSTRAINT `loan_recovery_records_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `loan_recovery_records` ADD CONSTRAINT `loan_recovery_records_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `loan_recovery_records` ADD CONSTRAINT `loan_recovery_records_importId_fkey` FOREIGN KEY (`importId`) REFERENCES `loan_excel_imports`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `loan_recovery_records` ADD CONSTRAINT `loan_recovery_records_repaymentId_fkey` FOREIGN KEY (`repaymentId`) REFERENCES `loan_repayments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `loan_notifications` ADD CONSTRAINT `loan_notifications_recipientUserId_fkey` FOREIGN KEY (`recipientUserId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE OR REPLACE VIEW `employee_loans` AS
SELECT l.`id`, l.`reference`, l.`employeeId`, e.`employeeCode`, e.`fullName` AS `employeeName`, e.`mobile` AS `employeeMobile`,
       e.`locationId`, l.`category`, l.`purpose`, l.`principal`, l.`status`, l.`applicationDate`, l.`disbursementDate`,
       l.`firstRepaymentDate`, l.`tenure`, l.`monthlyInstallment`, l.`interestRate`, l.`interestMethod`, l.`totalInterest`,
       l.`totalRepayment`, l.`expectedCompletionDate`, l.`actualCompletionDate`, l.`createdAt`, l.`updatedAt`
FROM `loans` l JOIN `employees` e ON e.`id` = l.`employeeId`;

CREATE OR REPLACE VIEW `employee_loan_installments` AS
SELECT i.`id`, i.`loanId`, l.`employeeId`, i.`number`, i.`dueDate`, i.`principal`, i.`interest`,
       (i.`principal` + i.`interest`) AS `amountDue`,
       COALESCE((SELECT SUM(a.`principal` + a.`interest`) FROM `loan_allocations` a JOIN `loan_repayments` r ON r.`id` = a.`repaymentId`
                 WHERE a.`installmentId` = i.`id` AND r.`reversedAt` IS NULL), 0) AS `amountPaid`
FROM `loan_installments` i JOIN `loans` l ON l.`id` = i.`loanId`;

CREATE OR REPLACE VIEW `employee_loan_transactions` AS
SELECT r.`id`, r.`loanId`, l.`employeeId`, r.`amount`, r.`paymentDate`, r.`reference`, r.`paymentMode`, r.`remarks`,
       COALESCE((SELECT SUM(a.`principal`) FROM `loan_allocations` a WHERE a.`repaymentId` = r.`id`), 0) AS `principalAmount`,
       COALESCE((SELECT SUM(a.`interest`) FROM `loan_allocations` a WHERE a.`repaymentId` = r.`id`), 0) AS `interestAmount`,
       r.`createdById`, r.`createdAt`, r.`reversedAt`, r.`reversedById`, r.`reversalReason`
FROM `loan_repayments` r JOIN `loans` l ON l.`id` = r.`loanId`;

INSERT IGNORE INTO `loan_settings` (`key`, `value`, `description`, `dataType`, `updatedAt`) VALUES
('reminder_days_before', '5', 'Notify HR/Admin this many days before an installment falls due', 'integer', CURRENT_TIMESTAMP(3)),
('overdue_grace_days', '0', 'Days after the due date before an unpaid installment counts as overdue', 'integer', CURRENT_TIMESTAMP(3)),
('monthly_upload_due_day', '10', 'Day of the month by which the previous month''s recovery sheet must be imported', 'integer', CURRENT_TIMESTAMP(3)),
('allow_new_loans_from_import', 'true', 'Create a disbursed loan when an imported row has no matching active loan and gives LOAN AMOUNT and EMI', 'boolean', CURRENT_TIMESTAMP(3)),
('allow_emi_update_from_import', 'true', 'Reschedule the unpaid installments of an interest-free loan when the imported EMI differs', 'boolean', CURRENT_TIMESTAMP(3)),
('import_max_rows', '5000', 'Maximum data rows accepted in one Excel import', 'integer', CURRENT_TIMESTAMP(3));

INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT r.`id`, g.`grant` FROM `roles` r
JOIN (
  SELECT 'ADMIN' AS `code`, 'loan_recovery:view' AS `grant` UNION ALL
  SELECT 'ADMIN', 'loan_recovery:upload' UNION ALL
  SELECT 'ADMIN', 'loan_recovery:edit' UNION ALL
  SELECT 'ADMIN', 'loan_recovery:approve' UNION ALL
  SELECT 'ADMIN', 'loan_recovery:export' UNION ALL
  SELECT 'ADMIN', 'loan_notifications:view' UNION ALL
  SELECT 'HR_ADMIN', 'loans:view' UNION ALL
  SELECT 'HR_ADMIN', 'loan_recovery:view' UNION ALL
  SELECT 'HR_ADMIN', 'loan_recovery:upload' UNION ALL
  SELECT 'HR_ADMIN', 'loan_recovery:export' UNION ALL
  SELECT 'HR_ADMIN', 'loan_notifications:view' UNION ALL
  SELECT 'HR_EXECUTIVE', 'loans:view' UNION ALL
  SELECT 'HR_EXECUTIVE', 'loan_recovery:view' UNION ALL
  SELECT 'HR_EXECUTIVE', 'loan_notifications:view'
) g ON g.`code` = r.`code`;
