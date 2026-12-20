-- 028: Security Guard QR Tracking, Entry/Exit Transactions, Color-Coded Statuses,
-- Audit Session Metadata and Exact Search Indexing.
--
-- Additive only: preserves all existing tables, employee records and attendance history.

-- ---------------------------------------------------------------------------
-- 1. Employment statuses needed across Security & HR workflows
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO `employee_statuses` (`code`, `name`, `color`, `isActive`, `sortOrder`) VALUES
('SUSPENDED', 'Suspended', '#dc2626', true, 8),
('PENDING', 'Pending Verification', '#f97316', true, 9);

UPDATE `employee_statuses` SET `color` = '#16a34a' WHERE `code` = 'ACTIVE' AND (`color` IS NULL OR `color` = '');
UPDATE `employee_statuses` SET `color` = '#eab308' WHERE `code` = 'ON_LEAVE' AND (`color` IS NULL OR `color` = '');
UPDATE `employee_statuses` SET `color` = '#dc2626' WHERE `code` = 'TERMINATED' AND (`color` IS NULL OR `color` = '');
UPDATE `employee_statuses` SET `color` = '#64748b' WHERE `code` IN ('RESIGNED', 'INACTIVE') AND (`color` IS NULL OR `color` = '');

-- ---------------------------------------------------------------------------
-- 2. Optimized database indexes for exact employee search & verification
-- ---------------------------------------------------------------------------
CREATE INDEX `employees_status_location_idx` ON `employees`(`statusCode`, `locationId`);
CREATE INDEX `employees_altMobile_idx` ON `employees`(`altMobile`);
CREATE INDEX `employees_uanNumber_idx` ON `employees`(`uanNumber`);
CREATE INDEX `employees_pfMemberId_idx` ON `employees`(`pfMemberId`);
CREATE INDEX `employees_esicNumber_idx` ON `employees`(`esicNumber`);
CREATE INDEX `employee_qr_tokens_employee_active_idx` ON `employee_qr_tokens`(`employeeId`, `isActive`);

-- ---------------------------------------------------------------------------
-- 3. Extend attendance_scans with full security audit metadata
--    (Transaction UID, Login Session ID, Scan Type, Verification Status, GPS status)
-- ---------------------------------------------------------------------------
ALTER TABLE `attendance_scans` ADD COLUMN `transactionUid` VARCHAR(40) NULL;
ALTER TABLE `attendance_scans` ADD COLUMN `sessionId` VARCHAR(191) NULL;
ALTER TABLE `attendance_scans` ADD COLUMN `scanType` ENUM('ENTRY', 'EXIT', 'VERIFY') NOT NULL DEFAULT 'VERIFY';
ALTER TABLE `attendance_scans` ADD COLUMN `verificationStatus` ENUM('SUCCESS', 'FAILED') NOT NULL DEFAULT 'FAILED';
ALTER TABLE `attendance_scans` ADD COLUMN `locationStatus` ENUM('GRANTED', 'DENIED', 'UNAVAILABLE', 'OFF') NOT NULL DEFAULT 'OFF';
ALTER TABLE `attendance_scans` ADD COLUMN `scannedByRole` VARCHAR(40) NULL;

CREATE UNIQUE INDEX `attendance_scans_transactionUid_key` ON `attendance_scans`(`transactionUid`);
CREATE INDEX `attendance_scans_sessionId_idx` ON `attendance_scans`(`sessionId`);
CREATE INDEX `attendance_scans_guard_date_idx` ON `attendance_scans`(`scannedById`, `scanDate`);
CREATE INDEX `attendance_scans_type_date_idx` ON `attendance_scans`(`scanType`, `scanDate`);
CREATE INDEX `attendance_scans_status_date_idx` ON `attendance_scans`(`employeeStatusCode`, `scanDate`);

-- ---------------------------------------------------------------------------
-- 4. Dedicated Entry & Exit Transactions ledger (supports multiple entries/exits per day)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `entry_exit_transactions` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `transactionUid` VARCHAR(40) NOT NULL,
    `scanId` BIGINT NOT NULL,
    `employeeId` INTEGER NOT NULL,
    `employeeCode` VARCHAR(30) NOT NULL,
    `employeeName` VARCHAR(120) NOT NULL,
    `employeeStatusCode` VARCHAR(30) NOT NULL,
    `securityGuardId` INTEGER NOT NULL,
    `securityGuardName` VARCHAR(120) NOT NULL,
    `loginSessionId` VARCHAR(191) NULL,
    `locationId` INTEGER NULL,
    `transactionType` ENUM('ENTRY', 'EXIT') NOT NULL,
    `transactionDate` DATE NOT NULL,
    `transactionAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `device` VARCHAR(120) NULL,
    `ip` VARCHAR(64) NULL,
    `latitude` DECIMAL(10, 7) NULL,
    `longitude` DECIMAL(10, 7) NULL,
    `accuracyM` INTEGER NULL,
    `locationStatus` ENUM('GRANTED', 'DENIED', 'UNAVAILABLE', 'OFF') NOT NULL DEFAULT 'OFF',
    `remarks` VARCHAR(255) NULL,

    UNIQUE INDEX `entry_exit_transactions_uid_key`(`transactionUid`),
    INDEX `entry_exit_emp_date_idx`(`employeeId`, `transactionDate`, `transactionAt`),
    INDEX `entry_exit_date_type_idx`(`transactionDate`, `transactionType`),
    INDEX `entry_exit_guard_date_idx`(`securityGuardId`, `transactionDate`),
    INDEX `entry_exit_location_date_idx`(`locationId`, `transactionDate`),
    INDEX `entry_exit_at_idx`(`transactionAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `entry_exit_transactions`
    ADD CONSTRAINT `entry_exit_transactions_employeeId_fkey`
    FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `entry_exit_transactions`
    ADD CONSTRAINT `entry_exit_transactions_locationId_fkey`
    FOREIGN KEY (`locationId`) REFERENCES `locations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 5. Configurable duplicate-scan prevention interval (seconds)
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO `attendance_settings` (`key`, `value`) VALUES
('duplicate_scan_interval_seconds', '120');

-- ---------------------------------------------------------------------------
-- 6. Security Guard role and RBAC module permissions
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO `roles` (`code`, `name`, `description`, `isSystem`, `updatedAt`) VALUES
('SECURITY_GUARD', 'Security Guard', 'Scans employee QR ID cards, verifies employment status, and logs entry/exit transactions.', true, CURRENT_TIMESTAMP(3));

INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT r.id, g.grant_key FROM `roles` r
JOIN (
  SELECT 'SECURITY_GUARD' AS code, 'security_guard:view' AS grant_key UNION ALL
  SELECT 'SECURITY_GUARD', 'security_guard:create' UNION ALL
  SELECT 'SECURITY_GUARD', 'qr_scanner:view' UNION ALL
  SELECT 'SECURITY_GUARD', 'attendance:view' UNION ALL
  SELECT 'SECURITY_GUARD', 'attendance:create' UNION ALL
  SELECT 'SECURITY_GUARD', 'qr_cards:view' UNION ALL
  SELECT 'SECURITY_GUARD', 'profile_photo:view' UNION ALL
  SELECT 'SECURITY_GUARD', 'profile_qr:view' UNION ALL
  SELECT 'SECURITY_GUARD', 'profile_department:view' UNION ALL
  SELECT 'SECURITY_GUARD', 'profile_employment:view' UNION ALL
  SELECT 'ADMIN', 'security_guard:view' UNION ALL
  SELECT 'ADMIN', 'security_guard:create' UNION ALL
  SELECT 'ADMIN', 'security_guard:export' UNION ALL
  SELECT 'ADMIN', 'security_guard:manage' UNION ALL
  SELECT 'HR_ADMIN', 'security_guard:view' UNION ALL
  SELECT 'HR_ADMIN', 'security_guard:create' UNION ALL
  SELECT 'HR_ADMIN', 'security_guard:export' UNION ALL
  SELECT 'HR_ADMIN', 'security_guard:manage' UNION ALL
  SELECT 'HR_EXECUTIVE', 'security_guard:view' UNION ALL
  SELECT 'HR_EXECUTIVE', 'security_guard:create' UNION ALL
  SELECT 'HR_EXECUTIVE', 'security_guard:export' UNION ALL
  SELECT 'STORE_MANAGER', 'security_guard:view' UNION ALL
  SELECT 'STORE_MANAGER', 'security_guard:create' UNION ALL
  SELECT 'STORE_MANAGER', 'security_guard:export' UNION ALL
  SELECT 'LOCATION_MANAGER', 'security_guard:view' UNION ALL
  SELECT 'LOCATION_MANAGER', 'security_guard:create' UNION ALL
  SELECT 'LOCATION_MANAGER', 'security_guard:export'
) g ON g.code = r.code;
