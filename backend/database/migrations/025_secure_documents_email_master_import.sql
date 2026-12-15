-- 025: Secure employee document sharing, email outbox, employee master-data
-- import with rollback, and the remaining default roles of the role hierarchy.
--
-- Additive only: creates new tables and inserts roles that do not exist yet.
-- No existing table, column or row is altered or removed.

-- ---------------------------------------------------------------------------
-- Email outbox: every notification is queued here first, sent by the
-- background worker, retried with back-off and kept as delivery history.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `email_outbox` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `template` VARCHAR(60) NOT NULL,
    `toEmail` VARCHAR(190) NOT NULL,
    `toName` VARCHAR(160) NULL,
    `subject` VARCHAR(255) NOT NULL,
    `htmlBody` MEDIUMTEXT NOT NULL,
    `textBody` MEDIUMTEXT NOT NULL,
    `status` ENUM('QUEUED', 'SENDING', 'SENT', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'QUEUED',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `maxAttempts` INTEGER NOT NULL DEFAULT 5,
    `nextAttemptAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastError` VARCHAR(1000) NULL,
    `providerMessageId` VARCHAR(255) NULL,
    `lockedBy` VARCHAR(40) NULL,
    `lockedAt` DATETIME(3) NULL,
    `relatedEntity` VARCHAR(40) NULL,
    `relatedId` VARCHAR(64) NULL,
    `recipientUserId` INTEGER NULL,
    `recipientEmployeeId` INTEGER NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `sentAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX `email_outbox_status_next_idx`(`status`, `nextAttemptAt`),
    INDEX `email_outbox_employee_idx`(`recipientEmployeeId`),
    INDEX `email_outbox_related_idx`(`relatedEntity`, `relatedId`),
    INDEX `email_outbox_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Secure documents. Files live in private storage; clients only ever see the
-- opaque `uid`, never the storage path or the numeric id.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `secure_documents` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uid` CHAR(32) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `category` VARCHAR(40) NOT NULL DEFAULT 'OTHER',
    `periodLabel` VARCHAR(40) NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `filePath` VARCHAR(255) NOT NULL,
    `mimeType` VARCHAR(120) NOT NULL,
    `kind` ENUM('PDF', 'SHEET', 'IMAGE') NOT NULL,
    `size` INTEGER NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `locationId` INTEGER NULL,
    `uploadedById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `archivedAt` DATETIME(3) NULL,
    `archivedById` INTEGER NULL,

    UNIQUE INDEX `secure_documents_uid_key`(`uid`),
    INDEX `secure_documents_category_idx`(`category`),
    INDEX `secure_documents_createdAt_idx`(`createdAt`),
    INDEX `secure_documents_uploadedBy_idx`(`uploadedById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `secure_document_shares` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uid` CHAR(32) NOT NULL,
    `documentId` INTEGER NOT NULL,
    `recipientEmployeeId` INTEGER NULL,
    `recipientUserId` INTEGER NULL,
    `accessLevel` ENUM('VIEW_ONLY', 'VIEW_DOWNLOAD', 'VIEW_DOWNLOAD_PRINT') NOT NULL DEFAULT 'VIEW_ONLY',
    `message` VARCHAR(1000) NULL,
    `expiresAt` DATETIME(3) NULL,
    `revokedAt` DATETIME(3) NULL,
    `revokedById` INTEGER NULL,
    `revokeReason` VARCHAR(255) NULL,
    `notifyEmail` BOOLEAN NOT NULL DEFAULT true,
    `emailId` INTEGER NULL,
    `viewCount` INTEGER NOT NULL DEFAULT 0,
    `totalViewSeconds` INTEGER NOT NULL DEFAULT 0,
    `firstViewedAt` DATETIME(3) NULL,
    `lastViewedAt` DATETIME(3) NULL,
    `sharedById` INTEGER NOT NULL,
    `sharedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `secure_document_shares_uid_key`(`uid`),
    INDEX `secure_document_shares_document_idx`(`documentId`),
    INDEX `secure_document_shares_employee_idx`(`recipientEmployeeId`, `revokedAt`),
    INDEX `secure_document_shares_user_idx`(`recipientUserId`, `revokedAt`),
    INDEX `secure_document_shares_sharedAt_idx`(`sharedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- One row per opened viewer. The raw token is returned to the browser once;
-- only its SHA-256 is stored. Tokens are short-lived and bound to the user.
CREATE TABLE IF NOT EXISTS `secure_document_view_sessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `tokenHash` CHAR(64) NOT NULL,
    `documentId` INTEGER NOT NULL,
    `shareId` INTEGER NULL,
    `userId` INTEGER NOT NULL,
    `employeeId` INTEGER NULL,
    `canDownload` BOOLEAN NOT NULL DEFAULT false,
    `canPrint` BOOLEAN NOT NULL DEFAULT false,
    `expiresAt` DATETIME(3) NOT NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `endedAt` DATETIME(3) NULL,
    `seconds` INTEGER NOT NULL DEFAULT 0,
    `ip` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,

    UNIQUE INDEX `secure_document_view_sessions_token_key`(`tokenHash`),
    INDEX `secure_document_view_sessions_document_idx`(`documentId`),
    INDEX `secure_document_view_sessions_user_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `secure_document_access_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `documentId` INTEGER NULL,
    `shareId` INTEGER NULL,
    `userId` INTEGER NULL,
    `employeeId` INTEGER NULL,
    `action` VARCHAR(30) NOT NULL,
    `result` ENUM('SUCCESS', 'DENIED') NOT NULL DEFAULT 'SUCCESS',
    `detail` VARCHAR(500) NULL,
    `durationSeconds` INTEGER NULL,
    `ip` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `secure_document_access_logs_document_idx`(`documentId`, `createdAt`),
    INDEX `secure_document_access_logs_share_idx`(`shareId`),
    INDEX `secure_document_access_logs_user_idx`(`userId`),
    INDEX `secure_document_access_logs_result_idx`(`result`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Employee master-data import: one batch per uploaded file, one row per
-- spreadsheet row. `snapshot` keeps the previous values of every field the
-- commit changed so the batch can be rolled back.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `employee_master_imports` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uid` CHAR(32) NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `fileSha256` CHAR(64) NOT NULL,
    `status` ENUM('PREVIEW', 'COMMITTED', 'PARTIAL', 'ROLLED_BACK', 'DISCARDED', 'FAILED') NOT NULL DEFAULT 'PREVIEW',
    `totalRows` INTEGER NOT NULL DEFAULT 0,
    `matchedRows` INTEGER NOT NULL DEFAULT 0,
    `unchangedRows` INTEGER NOT NULL DEFAULT 0,
    `newRows` INTEGER NOT NULL DEFAULT 0,
    `missingIdRows` INTEGER NOT NULL DEFAULT 0,
    `duplicateRows` INTEGER NOT NULL DEFAULT 0,
    `missingBankRows` INTEGER NOT NULL DEFAULT 0,
    `missingPfRows` INTEGER NOT NULL DEFAULT 0,
    `missingEsiRows` INTEGER NOT NULL DEFAULT 0,
    `invalidRows` INTEGER NOT NULL DEFAULT 0,
    `approvalRows` INTEGER NOT NULL DEFAULT 0,
    `appliedRows` INTEGER NOT NULL DEFAULT 0,
    `failedRows` INTEGER NOT NULL DEFAULT 0,
    `columnMap` JSON NULL,
    `uploadedById` INTEGER NOT NULL,
    `committedById` INTEGER NULL,
    `committedAt` DATETIME(3) NULL,
    `rolledBackById` INTEGER NULL,
    `rolledBackAt` DATETIME(3) NULL,
    `rollbackReason` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `employee_master_imports_uid_key`(`uid`),
    INDEX `employee_master_imports_status_idx`(`status`),
    INDEX `employee_master_imports_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `employee_master_import_rows` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `importId` INTEGER NOT NULL,
    `rowNumber` INTEGER NOT NULL,
    `employeeCode` VARCHAR(30) NULL,
    `employeeId` INTEGER NULL,
    `category` ENUM('MATCHED', 'UNCHANGED', 'NEW', 'MISSING_ID', 'DUPLICATE', 'INVALID') NOT NULL,
    `missingBank` BOOLEAN NOT NULL DEFAULT false,
    `missingPf` BOOLEAN NOT NULL DEFAULT false,
    `missingEsi` BOOLEAN NOT NULL DEFAULT false,
    `needsApproval` BOOLEAN NOT NULL DEFAULT false,
    `values` JSON NOT NULL,
    `overrides` JSON NULL,
    `changes` JSON NULL,
    `issues` JSON NULL,
    `decision` ENUM('PENDING', 'APPROVED', 'SKIPPED') NOT NULL DEFAULT 'PENDING',
    `applied` BOOLEAN NOT NULL DEFAULT false,
    `applyError` VARCHAR(500) NULL,
    `snapshot` JSON NULL,
    `createdRegistrationId` INTEGER NULL,
    `appliedAt` DATETIME(3) NULL,
    `rolledBack` BOOLEAN NOT NULL DEFAULT false,

    INDEX `employee_master_import_rows_import_idx`(`importId`, `category`),
    INDEX `employee_master_import_rows_employee_idx`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Default role hierarchy: add the roles that do not exist yet. Existing roles
-- and anything an administrator configured are left untouched; module access
-- is only seeded for a role that has none.
-- ---------------------------------------------------------------------------
INSERT INTO `roles` (`code`, `name`, `description`, `isSystem`, `createdAt`, `updatedAt`)
SELECT 'GENERAL_MANAGER', 'General Manager', 'Oversees every store: employees, loans, salary and statutory records (read and export).', true, NOW(3), NOW(3)
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `roles` WHERE `code` = 'GENERAL_MANAGER');

INSERT INTO `roles` (`code`, `name`, `description`, `isSystem`, `createdAt`, `updatedAt`)
SELECT 'STORE_MANAGER', 'Store Manager', 'Employees, documents and loan recovery for the assigned store.', true, NOW(3), NOW(3)
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `roles` WHERE `code` = 'STORE_MANAGER');

INSERT INTO `roles` (`code`, `name`, `description`, `isSystem`, `createdAt`, `updatedAt`)
SELECT 'FLOOR_MANAGER', 'Floor Manager', 'Employees of the assigned floor and sections; can share documents with them.', true, NOW(3), NOW(3)
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `roles` WHERE `code` = 'FLOOR_MANAGER');

INSERT INTO `roles` (`code`, `name`, `description`, `isSystem`, `createdAt`, `updatedAt`)
SELECT 'ACCOUNTS_MANAGER', 'Accounts Manager', 'Salary, payslips, PF, ESI, bank details and loan recovery.', true, NOW(3), NOW(3)
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `roles` WHERE `code` = 'ACCOUNTS_MANAGER');

INSERT INTO `role_module_access` (`roleId`, `grant`)
SELECT r.id, g.grant_key FROM `roles` r
JOIN (
  SELECT 'GENERAL_MANAGER' AS code, 'dashboard:view' AS grant_key UNION ALL
  SELECT 'GENERAL_MANAGER', 'analytics:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'activity:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'employee_directory:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'employee_directory:export' UNION ALL
  SELECT 'GENERAL_MANAGER', 'employee_profile:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'employee_documents:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'loans:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'loans:export' UNION ALL
  SELECT 'GENERAL_MANAGER', 'loan_recovery:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'loan_recovery:export' UNION ALL
  SELECT 'GENERAL_MANAGER', 'salary_documentation:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'pf_esi:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'reports:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'reports:export' UNION ALL
  SELECT 'GENERAL_MANAGER', 'id_card_lifecycle:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'secure_documents:view' UNION ALL
  SELECT 'GENERAL_MANAGER', 'notifications:view' UNION ALL
  SELECT 'STORE_MANAGER', 'dashboard:view' UNION ALL
  SELECT 'STORE_MANAGER', 'activity:view' UNION ALL
  SELECT 'STORE_MANAGER', 'employee_directory:view' UNION ALL
  SELECT 'STORE_MANAGER', 'employee_profile:view' UNION ALL
  SELECT 'STORE_MANAGER', 'employee_documents:view' UNION ALL
  SELECT 'STORE_MANAGER', 'loan_recovery:view' UNION ALL
  SELECT 'STORE_MANAGER', 'qr_cards:view' UNION ALL
  SELECT 'STORE_MANAGER', 'qr_scanner:view' UNION ALL
  SELECT 'STORE_MANAGER', 'secure_documents:view' UNION ALL
  SELECT 'STORE_MANAGER', 'secure_documents:upload' UNION ALL
  SELECT 'STORE_MANAGER', 'secure_documents:create' UNION ALL
  SELECT 'STORE_MANAGER', 'notifications:view' UNION ALL
  SELECT 'FLOOR_MANAGER', 'dashboard:view' UNION ALL
  SELECT 'FLOOR_MANAGER', 'employee_directory:view' UNION ALL
  SELECT 'FLOOR_MANAGER', 'employee_profile:view' UNION ALL
  SELECT 'FLOOR_MANAGER', 'qr_scanner:view' UNION ALL
  SELECT 'FLOOR_MANAGER', 'secure_documents:view' UNION ALL
  SELECT 'FLOOR_MANAGER', 'secure_documents:upload' UNION ALL
  SELECT 'FLOOR_MANAGER', 'secure_documents:create' UNION ALL
  SELECT 'FLOOR_MANAGER', 'notifications:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'dashboard:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'employee_directory:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'employee_profile:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'loans:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'loans:create' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'loans:edit' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'loans:export' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'loan_recovery:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'loan_recovery:upload' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'loan_recovery:edit' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'loan_recovery:export' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'salary_documentation:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'salary_documentation:upload' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'salary_documentation:export' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'pf_esi:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'pf_esi:edit' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'bank_details:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'bank_details:edit' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'reports:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'reports:export' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'secure_documents:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'secure_documents:upload' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'secure_documents:create' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'email_center:view' UNION ALL
  SELECT 'ACCOUNTS_MANAGER', 'notifications:view'
) g ON g.code = r.code
WHERE NOT EXISTS (SELECT 1 FROM (SELECT DISTINCT roleId FROM `role_module_access`) existing WHERE existing.roleId = r.id);

-- New modules for the existing Admin and HR Manager roles (additive: no
-- existing grant is removed; INSERT IGNORE keeps re-runs harmless).
INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT r.id, g.grant_key FROM `roles` r
JOIN (
  SELECT 'ADMIN' AS code, 'secure_documents:view' AS grant_key UNION ALL
  SELECT 'ADMIN', 'secure_documents:upload' UNION ALL
  SELECT 'ADMIN', 'secure_documents:create' UNION ALL
  SELECT 'ADMIN', 'secure_documents:delete' UNION ALL
  SELECT 'ADMIN', 'secure_documents:download' UNION ALL
  SELECT 'ADMIN', 'secure_documents:print' UNION ALL
  SELECT 'ADMIN', 'secure_documents:manage' UNION ALL
  SELECT 'ADMIN', 'master_import:view' UNION ALL
  SELECT 'ADMIN', 'master_import:upload' UNION ALL
  SELECT 'ADMIN', 'master_import:approve' UNION ALL
  SELECT 'ADMIN', 'master_import:manage' UNION ALL
  SELECT 'ADMIN', 'email_center:view' UNION ALL
  SELECT 'ADMIN', 'email_center:manage' UNION ALL
  SELECT 'HR_ADMIN', 'secure_documents:view' UNION ALL
  SELECT 'HR_ADMIN', 'secure_documents:upload' UNION ALL
  SELECT 'HR_ADMIN', 'secure_documents:create' UNION ALL
  SELECT 'HR_ADMIN', 'secure_documents:delete' UNION ALL
  SELECT 'HR_ADMIN', 'secure_documents:download' UNION ALL
  SELECT 'HR_ADMIN', 'secure_documents:print' UNION ALL
  SELECT 'HR_ADMIN', 'master_import:view' UNION ALL
  SELECT 'HR_ADMIN', 'master_import:upload' UNION ALL
  SELECT 'HR_ADMIN', 'master_import:approve' UNION ALL
  SELECT 'HR_ADMIN', 'email_center:view'
) g ON g.code = r.code;
