-- Normalized audit history tables complementing the immutable audit_transaction_logs ledger.
-- Additive only: no existing table, column or row is changed or removed.

CREATE TABLE IF NOT EXISTS `employee_registration_history` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventId` BIGINT NOT NULL,
    `registrationId` INTEGER NULL,
    `employeeId` INTEGER NULL,
    `eventType` VARCHAR(80) NOT NULL,
    `statusCode` VARCHAR(40) NULL,
    `locationId` INTEGER NULL,
    `locationCode` VARCHAR(20) NULL,
    `actorUserId` INTEGER NULL,
    `actorName` VARCHAR(120) NULL,
    `remarks` TEXT NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `reg_hist_event_key`(`eventId`),
    INDEX `reg_hist_reg_idx`(`registrationId`, `occurredAt`),
    INDEX `reg_hist_emp_idx`(`employeeId`, `occurredAt`),
    INDEX `reg_hist_loc_idx`(`locationId`, `occurredAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `employee_approval_history` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventId` BIGINT NOT NULL,
    `registrationId` INTEGER NULL,
    `employeeId` INTEGER NULL,
    `approvalTier` VARCHAR(30) NOT NULL,
    `eventType` VARCHAR(80) NOT NULL,
    `decision` VARCHAR(30) NOT NULL,
    `actorUserId` INTEGER NULL,
    `actorName` VARCHAR(120) NULL,
    `actorRole` VARCHAR(60) NULL,
    `remarks` TEXT NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `approval_hist_event_key`(`eventId`),
    INDEX `approval_hist_reg_idx`(`registrationId`, `occurredAt`),
    INDEX `approval_hist_emp_idx`(`employeeId`, `occurredAt`),
    INDEX `approval_hist_tier_idx`(`approvalTier`, `occurredAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `employee_idcard_history` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventId` BIGINT NOT NULL,
    `employeeId` INTEGER NULL,
    `employeeCode` VARCHAR(40) NULL,
    `eventType` VARCHAR(80) NOT NULL,
    `cardStatus` VARCHAR(40) NOT NULL,
    `actorUserId` INTEGER NULL,
    `actorName` VARCHAR(120) NULL,
    `remarks` TEXT NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `idcard_hist_event_key`(`eventId`),
    INDEX `idcard_hist_emp_idx`(`employeeId`, `occurredAt`),
    INDEX `idcard_hist_code_idx`(`employeeCode`, `occurredAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_activity_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `eventId` BIGINT NOT NULL,
    `userId` INTEGER NULL,
    `username` VARCHAR(120) NULL,
    `userRole` VARCHAR(60) NULL,
    `category` VARCHAR(30) NOT NULL,
    `eventType` VARCHAR(80) NOT NULL,
    `description` VARCHAR(500) NOT NULL,
    `result` VARCHAR(20) NOT NULL,
    `ip` VARCHAR(64) NULL,
    `locationCode` VARCHAR(20) NULL,
    `transactionId` VARCHAR(40) NOT NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `user_activity_event_key`(`eventId`),
    INDEX `user_activity_user_idx`(`userId`, `occurredAt`),
    INDEX `user_activity_cat_idx`(`category`, `occurredAt`),
    INDEX `user_activity_type_idx`(`eventType`, `occurredAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
