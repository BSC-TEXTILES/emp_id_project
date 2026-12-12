-- Employee lifecycle tracking & audit trail.
-- Additive only: no existing table, column or row is changed or removed.
--
-- audit_transaction_logs is the single append-only ledger. Every tracked action
-- writes one row there, chained to the previous row by SHA-256 (prevHash -> hash)
-- so that any later edit or deletion is detectable. The other tables hold the
-- details of particular event kinds and point back to the ledger row (eventId).
-- Timestamps are stored in UTC (the pool uses timezone +00:00) with millisecond
-- precision and shown in Asia/Kolkata by the application.

CREATE TABLE IF NOT EXISTS `audit_transaction_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventUid` CHAR(36) NOT NULL,
    `transactionId` VARCHAR(40) NOT NULL,
    `idempotencyKey` VARCHAR(120) NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    `recordedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `timezone` VARCHAR(40) NOT NULL DEFAULT 'UTC',
    `category` VARCHAR(30) NOT NULL,
    `eventType` VARCHAR(80) NOT NULL,
    `description` VARCHAR(500) NOT NULL,
    `result` VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    `actorUserId` INTEGER NULL,
    `actorName` VARCHAR(120) NULL,
    `actorRole` VARCHAR(60) NULL,
    `actorPermissions` VARCHAR(255) NULL,
    `sessionRef` VARCHAR(64) NULL,
    `employeeId` INTEGER NULL,
    `employeeCode` VARCHAR(40) NULL,
    `employeeName` VARCHAR(160) NULL,
    `registrationId` INTEGER NULL,
    `locationId` INTEGER NULL,
    `locationCode` VARCHAR(20) NULL,
    `entity` VARCHAR(60) NULL,
    `entityId` VARCHAR(60) NULL,
    `ip` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,
    `deviceType` VARCHAR(20) NULL,
    `browser` VARCHAR(60) NULL,
    `os` VARCHAR(60) NULL,
    `httpMethod` VARCHAR(10) NULL,
    `requestPath` VARCHAR(255) NULL,
    `locationCaptureStatus` VARCHAR(30) NOT NULL DEFAULT 'NOT_REQUESTED',
    `previousData` JSON NULL,
    `updatedData` JSON NULL,
    `remarks` TEXT NULL,
    `prevHash` CHAR(64) NOT NULL,
    `hash` CHAR(64) NOT NULL,
    `legacyAuditId` INTEGER NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `audit_tx_eventUid_key`(`eventUid`),
    UNIQUE INDEX `audit_tx_idempotency_key`(`idempotencyKey`),
    INDEX `audit_tx_occurredAt_idx`(`occurredAt`),
    INDEX `audit_tx_transactionId_idx`(`transactionId`),
    INDEX `audit_tx_employee_idx`(`employeeId`, `occurredAt`),
    INDEX `audit_tx_registration_idx`(`registrationId`, `occurredAt`),
    INDEX `audit_tx_actor_idx`(`actorUserId`, `occurredAt`),
    INDEX `audit_tx_type_idx`(`eventType`, `occurredAt`),
    INDEX `audit_tx_category_idx`(`category`, `occurredAt`),
    INDEX `audit_tx_location_idx`(`locationId`, `occurredAt`),
    INDEX `audit_tx_result_idx`(`result`, `occurredAt`),
    INDEX `audit_tx_ip_idx`(`ip`),
    INDEX `audit_tx_employeeCode_idx`(`employeeCode`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Single-row chain head. Writers lock it (SELECT ... FOR UPDATE) so concurrent
-- events are chained in a strict order without gaps.
CREATE TABLE IF NOT EXISTS `audit_chain_state` (
    `id` TINYINT NOT NULL,
    `lastEventId` BIGINT NOT NULL DEFAULT 0,
    `lastHash` CHAR(64) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT IGNORE INTO `audit_chain_state` (`id`, `lastEventId`, `lastHash`)
VALUES (1, 0, '0000000000000000000000000000000000000000000000000000000000000000');

CREATE TABLE IF NOT EXISTS `audit_event_metadata` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventId` BIGINT NOT NULL,
    `metaKey` VARCHAR(80) NOT NULL,
    `metaValue` TEXT NULL,
    PRIMARY KEY (`id`),
    INDEX `audit_meta_event_idx`(`eventId`),
    INDEX `audit_meta_key_idx`(`metaKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- One row per lifecycle step reached by a registration / employee.
CREATE TABLE IF NOT EXISTS `employee_lifecycle_events` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventId` BIGINT NOT NULL,
    `employeeId` INTEGER NULL,
    `registrationId` INTEGER NULL,
    `stage` VARCHAR(30) NOT NULL,
    `step` VARCHAR(60) NOT NULL,
    `stepStatus` VARCHAR(20) NOT NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `lifecycle_event_key`(`eventId`),
    INDEX `lifecycle_employee_idx`(`employeeId`, `occurredAt`),
    INDEX `lifecycle_registration_idx`(`registrationId`, `occurredAt`),
    INDEX `lifecycle_stage_idx`(`stage`, `step`, `occurredAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Export lifecycle: INITIATED -> GENERATED -> DELIVERED, or FAILED.
CREATE TABLE IF NOT EXISTS `export_activity_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventId` BIGINT NOT NULL,
    `exportTransactionId` VARCHAR(40) NOT NULL,
    `phase` VARCHAR(20) NOT NULL,
    `reportName` VARCHAR(80) NULL,
    `exportFormat` VARCHAR(20) NULL,
    `fileName` VARCHAR(255) NULL,
    `fileBytes` BIGINT NULL,
    `recordCount` INTEGER NULL,
    `selectedEmployeeIds` TEXT NULL,
    `filters` JSON NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `export_activity_event_key`(`eventId`),
    INDEX `export_activity_tx_idx`(`exportTransactionId`),
    INDEX `export_activity_occurredAt_idx`(`occurredAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `import_activity_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventId` BIGINT NOT NULL,
    `importTransactionId` VARCHAR(40) NOT NULL,
    `importType` VARCHAR(60) NOT NULL,
    `fileName` VARCHAR(255) NULL,
    `totalRows` INTEGER NULL,
    `successRows` INTEGER NULL,
    `failedRows` INTEGER NULL,
    `duplicateRows` INTEGER NULL,
    `updatedRows` INTEGER NULL,
    `skippedRows` INTEGER NULL,
    `errorReport` JSON NULL,
    `importStatus` VARCHAR(20) NOT NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `import_activity_event_key`(`eventId`),
    INDEX `import_activity_tx_idx`(`importTransactionId`),
    INDEX `import_activity_occurredAt_idx`(`occurredAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Location context. IP-derived and browser/GPS data are kept in separate columns
-- and an assigned store is never recorded as a physical position.
CREATE TABLE IF NOT EXISTS `location_activity_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventId` BIGINT NULL,
    `transactionId` VARCHAR(40) NULL,
    `userId` INTEGER NULL,
    `purpose` VARCHAR(80) NOT NULL,
    `captureStatus` VARCHAR(30) NOT NULL,
    `latitude` DECIMAL(10,7) NULL,
    `longitude` DECIMAL(10,7) NULL,
    `accuracyMeters` DECIMAL(10,2) NULL,
    `ipAddress` VARCHAR(64) NULL,
    `ipApproxLocation` VARCHAR(160) NULL,
    `assignedLocationCode` VARCHAR(20) NULL,
    `userOfficeLocationCode` VARCHAR(20) NULL,
    `capturedAt` DATETIME(3) NOT NULL,
    `recordedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    INDEX `location_activity_event_idx`(`eventId`),
    INDEX `location_activity_tx_idx`(`transactionId`),
    INDEX `location_activity_user_idx`(`userId`, `recordedAt`),
    INDEX `location_activity_status_idx`(`captureStatus`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Link the existing per-employee activity table to the ledger (nullable, additive).
ALTER TABLE `employee_activity_logs` ADD COLUMN `auditEventId` BIGINT NULL;

-- Module access: Super Admin holds every grant automatically. Existing audit
-- viewers get the new audit trail; HR roles get lifecycle tracking.
INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT r.`id`, g.`grant`
FROM `roles` r
JOIN (
    SELECT 'audit_trail:view' AS `grant`
    UNION ALL SELECT 'audit_trail:export'
    UNION ALL SELECT 'id_card_lifecycle:view'
    UNION ALL SELECT 'id_card_lifecycle:approve'
    UNION ALL SELECT 'id_card_lifecycle:print'
    UNION ALL SELECT 'id_card_lifecycle:manage'
) g
WHERE r.`code` = 'HR_ADMIN';

INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT r.`id`, g.`grant`
FROM `roles` r
JOIN (
    SELECT 'id_card_lifecycle:view' AS `grant`
    UNION ALL SELECT 'id_card_lifecycle:print'
) g
WHERE r.`code` = 'HR_EXECUTIVE';

INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT r.`id`, 'id_card_lifecycle:view'
FROM `roles` r
WHERE r.`code` = 'LOCATION_MANAGER';

INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT `roleId`, 'audit_trail:view' FROM `role_module_access` WHERE `grant` = 'audit_logs:view';
