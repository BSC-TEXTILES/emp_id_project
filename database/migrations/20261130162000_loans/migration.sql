-- CreateTable
CREATE TABLE `loans` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `reference` VARCHAR(40) NOT NULL,
    `employeeId` INTEGER NOT NULL,
    `category` VARCHAR(40) NOT NULL,
    `purpose` TEXT NOT NULL,
    `principal` BIGINT NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    `applicationDate` DATE NOT NULL,
    `disbursementDate` DATE NULL,
    `firstRepaymentDate` DATE NOT NULL,
    `tenure` INTEGER NOT NULL,
    `monthlyInstallment` BIGINT NOT NULL,
    `createdById` INTEGER NOT NULL,
    `approvedById` INTEGER NULL,
    `approvedAt` DATETIME(3) NULL,
    `remarks` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `loans_reference_key`(`reference`),
    INDEX `loans_employeeId_status_idx`(`employeeId`, `status`),
    INDEX `loans_disbursementDate_idx`(`disbursementDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loan_installments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `loanId` INTEGER NOT NULL,
    `number` INTEGER NOT NULL,
    `dueDate` DATE NOT NULL,
    `principal` BIGINT NOT NULL,
    `interest` BIGINT NOT NULL DEFAULT 0,

    INDEX `loan_installments_dueDate_idx`(`dueDate`),
    UNIQUE INDEX `loan_installments_loanId_number_key`(`loanId`, `number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loan_repayments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `loanId` INTEGER NOT NULL,
    `amount` BIGINT NOT NULL,
    `paymentDate` DATE NOT NULL,
    `reference` VARCHAR(100) NOT NULL,
    `remarks` TEXT NULL,
    `createdById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `reversedAt` DATETIME(3) NULL,
    `reversedById` INTEGER NULL,
    `reversalReason` TEXT NULL,

    INDEX `loan_repayments_paymentDate_idx`(`paymentDate`),
    UNIQUE INDEX `loan_repayments_loanId_reference_key`(`loanId`, `reference`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loan_allocations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `repaymentId` INTEGER NOT NULL,
    `installmentId` INTEGER NOT NULL,
    `principal` BIGINT NOT NULL,
    `interest` BIGINT NOT NULL,

    UNIQUE INDEX `loan_allocations_repaymentId_installmentId_key`(`repaymentId`, `installmentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loan_audit_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `loanId` INTEGER NOT NULL,
    `actorId` INTEGER NOT NULL,
    `action` VARCHAR(40) NOT NULL,
    `details` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `loan_audit_events_loanId_createdAt_idx`(`loanId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loan_documents` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `loanId` INTEGER NOT NULL,
    `category` VARCHAR(80) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    `deletedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `loan_documents_loanId_status_idx`(`loanId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loan_document_versions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `documentId` INTEGER NOT NULL,
    `version` INTEGER NOT NULL,
    `path` VARCHAR(500) NOT NULL,
    `mimeType` VARCHAR(100) NOT NULL,
    `size` INTEGER NOT NULL,
    `uploadedById` INTEGER NOT NULL,
    `remarks` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `loan_document_versions_documentId_version_key`(`documentId`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `loans` ADD CONSTRAINT `loans_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_installments` ADD CONSTRAINT `loan_installments_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_repayments` ADD CONSTRAINT `loan_repayments_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_allocations` ADD CONSTRAINT `loan_allocations_repaymentId_fkey` FOREIGN KEY (`repaymentId`) REFERENCES `loan_repayments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_allocations` ADD CONSTRAINT `loan_allocations_installmentId_fkey` FOREIGN KEY (`installmentId`) REFERENCES `loan_installments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_audit_events` ADD CONSTRAINT `loan_audit_events_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_documents` ADD CONSTRAINT `loan_documents_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_document_versions` ADD CONSTRAINT `loan_document_versions_documentId_fkey` FOREIGN KEY (`documentId`) REFERENCES `loan_documents`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
