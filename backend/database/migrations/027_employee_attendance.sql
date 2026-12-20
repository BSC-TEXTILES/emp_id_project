-- 027: Employee Scan & Check-In, live working status and attendance tracking.
--
-- Reuses the existing masters: employees, locations (BEL / DAV / SHI stores),
-- employee_statuses, employee_qr_tokens (the QR printed on the ID card) and
-- notifications (HR / Admin alerts). New tables hold only what did not exist:
-- the daily attendance record, the log of every scan attempt and a structured
-- employment-status history.
--
-- Additive only: no existing table, column or row is altered or removed.

-- ---------------------------------------------------------------------------
-- Employment statuses used by the scanner. ACTIVE, INACTIVE, ON_LEAVE,
-- RESIGNED and TERMINATED already exist; TRANSFERRED and DISABLED are added.
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO `employee_statuses` (`code`, `name`, `isActive`, `sortOrder`) VALUES
('TRANSFERRED', 'Transferred', true, 6),
('DISABLED', 'Disabled', true, 7);

-- ---------------------------------------------------------------------------
-- One attendance record per employee per calendar day (IST). The UNIQUE key
-- makes a duplicate check-in for the same day impossible, even when two
-- scanners submit at the same moment.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `attendance_records` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `attendanceDate` DATE NOT NULL,
    `locationId` INTEGER NULL,
    `status` ENUM('CHECKED_IN', 'CHECKED_OUT') NOT NULL DEFAULT 'CHECKED_IN',
    `checkInAt` DATETIME(3) NOT NULL,
    `checkOutAt` DATETIME(3) NULL,
    `checkInScanId` BIGINT NULL,
    `checkOutScanId` BIGINT NULL,
    `checkOutLocationId` INTEGER NULL,
    `closedBy` ENUM('SCAN', 'ADMIN', 'STATUS_CHANGE') NULL,
    `remarks` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `attendance_records_employee_date_key`(`employeeId`, `attendanceDate`),
    INDEX `attendance_records_date_idx`(`attendanceDate`, `status`),
    INDEX `attendance_records_location_date_idx`(`locationId`, `attendanceDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Every scan attempt, valid or not. Employee name and code are copied at scan
-- time so the history stays readable after later changes. The QR token itself
-- is never stored: only the id of the matching token row.
-- GPS is stored only when the operator's browser granted permission; it is the
-- device position, not proof of presence at the assigned store.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `attendance_scans` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `scannedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `scanDate` DATE NOT NULL,
    `method` ENUM('QR', 'MANUAL', 'ADMIN') NOT NULL DEFAULT 'QR',
    `employeeId` INTEGER NULL,
    `employeeCode` VARCHAR(30) NULL,
    `employeeName` VARCHAR(120) NULL,
    `qrTokenId` INTEGER NULL,
    `scanLocationId` INTEGER NULL,
    `assignedLocationId` INTEGER NULL,
    `employeeStatusCode` VARCHAR(30) NULL,
    `action` ENUM('CHECK_IN', 'CHECK_OUT', 'NONE') NOT NULL DEFAULT 'NONE',
    `result` VARCHAR(30) NOT NULL,
    `message` VARCHAR(255) NULL,
    `attendanceId` INTEGER NULL,
    `scannedById` INTEGER NULL,
    `scannedByName` VARCHAR(120) NULL,
    `ip` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,
    `device` VARCHAR(120) NULL,
    `latitude` DECIMAL(10, 7) NULL,
    `longitude` DECIMAL(10, 7) NULL,
    `accuracyM` INTEGER NULL,

    INDEX `attendance_scans_date_idx`(`scanDate`, `result`),
    INDEX `attendance_scans_employee_idx`(`employeeId`, `scannedAt`),
    INDEX `attendance_scans_location_idx`(`scanLocationId`, `scanDate`),
    INDEX `attendance_scans_scannedAt_idx`(`scannedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Employment status and store changes made by authorised users (status
-- changes, transfers). Previous attendance stays untouched.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `employee_status_history` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `fromStatus` VARCHAR(30) NULL,
    `toStatus` VARCHAR(30) NULL,
    `fromLocationId` INTEGER NULL,
    `toLocationId` INTEGER NULL,
    `source` ENUM('STATUS', 'TRANSFER', 'SYSTEM') NOT NULL DEFAULT 'STATUS',
    `reason` VARCHAR(500) NULL,
    `changedById` INTEGER NULL,
    `changedByName` VARCHAR(120) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `employee_status_history_employee_idx`(`employeeId`, `createdAt`),
    INDEX `employee_status_history_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `attendance_settings` (
    `key` VARCHAR(60) NOT NULL,
    `value` TEXT NULL,
    `updatedById` INTEGER NULL,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT IGNORE INTO `attendance_settings` (`key`, `value`) VALUES
('check_in_deadline', '10:30'),
('missed_check_in_alerts', 'true'),
('min_minutes_before_check_out', '5'),
('enforce_store_match', 'true'),
('capture_location', 'optional');

ALTER TABLE `attendance_records` ADD CONSTRAINT `attendance_records_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `employee_status_history` ADD CONSTRAINT `employee_status_history_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Alerts go to the existing in-app notifications. Four nullable columns let
-- attendance alerts carry the employee and store, be filtered by store and be
-- created once per recipient (dedupeKey). Existing rows keep NULL.
-- ---------------------------------------------------------------------------
ALTER TABLE `notifications` ADD COLUMN `employeeId` INTEGER NULL;
ALTER TABLE `notifications` ADD COLUMN `locationId` INTEGER NULL;
ALTER TABLE `notifications` ADD COLUMN `severity` VARCHAR(10) NULL;
ALTER TABLE `notifications` ADD COLUMN `dedupeKey` VARCHAR(160) NULL;
CREATE UNIQUE INDEX `notifications_user_dedupe_key` ON `notifications`(`userId`, `dedupeKey`);
CREATE INDEX `notifications_type_createdAt_idx` ON `notifications`(`type`, `createdAt`);

-- ---------------------------------------------------------------------------
-- Access. Admin: everything. HR Admin: everything except settings is shared
-- too (HR manages verification, attendance and status). HR Executive: view,
-- scan, export. Store / Location managers: view and scan; their data scope
-- (users.locationId) limits them to their own store. INSERT IGNORE keeps
-- re-runs harmless. Super Admin always has every grant.
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT r.id, g.grant_key FROM `roles` r
JOIN (
  SELECT 'ADMIN' AS code, 'attendance:view' AS grant_key UNION ALL
  SELECT 'ADMIN', 'attendance:create' UNION ALL
  SELECT 'ADMIN', 'attendance:edit' UNION ALL
  SELECT 'ADMIN', 'attendance:export' UNION ALL
  SELECT 'ADMIN', 'attendance:manage' UNION ALL
  SELECT 'HR_ADMIN', 'attendance:view' UNION ALL
  SELECT 'HR_ADMIN', 'attendance:create' UNION ALL
  SELECT 'HR_ADMIN', 'attendance:edit' UNION ALL
  SELECT 'HR_ADMIN', 'attendance:export' UNION ALL
  SELECT 'HR_ADMIN', 'attendance:manage' UNION ALL
  SELECT 'HR_EXECUTIVE', 'attendance:view' UNION ALL
  SELECT 'HR_EXECUTIVE', 'attendance:create' UNION ALL
  SELECT 'HR_EXECUTIVE', 'attendance:export' UNION ALL
  SELECT 'STORE_MANAGER', 'attendance:view' UNION ALL
  SELECT 'STORE_MANAGER', 'attendance:create' UNION ALL
  SELECT 'STORE_MANAGER', 'attendance:export' UNION ALL
  SELECT 'LOCATION_MANAGER', 'attendance:view' UNION ALL
  SELECT 'LOCATION_MANAGER', 'attendance:create' UNION ALL
  SELECT 'LOCATION_MANAGER', 'attendance:export'
) g ON g.code = r.code;
