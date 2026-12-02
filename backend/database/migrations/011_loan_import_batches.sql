-- Loan Excel Import batches, stored source files, and validation error log
CREATE TABLE IF NOT EXISTS `loan_import_batches` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `batchCode` VARCHAR(60) NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `storedPath` VARCHAR(500) NULL,
    `fileSize` INTEGER NOT NULL DEFAULT 0,
    `mimeType` VARCHAR(120) NULL,
    `sheetName` VARCHAR(120) NULL,
    `cycleStartYear` INTEGER NULL,
    `totalRows` INTEGER NOT NULL DEFAULT 0,
    `validRows` INTEGER NOT NULL DEFAULT 0,
    `importedRows` INTEGER NOT NULL DEFAULT 0,
    `updatedRows` INTEGER NOT NULL DEFAULT 0,
    `rejectedRows` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(30) NOT NULL DEFAULT 'PREVIEWED',
    `errorSummary` TEXT NULL,
    `resultsJson` JSON NULL,
    `uploadedById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `loan_import_batches_batchCode_key`(`batchCode`),
    INDEX `loan_import_batches_uploadedById_createdAt_idx`(`uploadedById`, `createdAt`),
    INDEX `loan_import_batches_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `loan_import_errors` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `batchId` INTEGER NOT NULL,
    `rowNumber` INTEGER NOT NULL,
    `employeeCode` VARCHAR(40) NULL,
    `employeeName` VARCHAR(160) NULL,
    `errorMessage` TEXT NOT NULL,
    `rawRowJson` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `loan_import_errors_batchId_idx`(`batchId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
