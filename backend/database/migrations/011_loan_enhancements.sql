-- Add new columns to loans table for enhanced loan management
ALTER TABLE `loans` ADD COLUMN `interestRate` DECIMAL(5,2) NULL COMMENT 'Annual interest rate in percent (e.g., 12.00 for 12%)';
ALTER TABLE `loans` ADD COLUMN `interestMethod` VARCHAR(20) NULL DEFAULT 'ZERO_INTEREST' COMMENT 'ZERO_INTEREST, FLAT, REDUCING';
ALTER TABLE `loans` ADD COLUMN `totalInterest` BIGINT NULL DEFAULT 0 COMMENT 'Total interest over loan tenure in paise';
ALTER TABLE `loans` ADD COLUMN `totalRepayment` BIGINT NULL DEFAULT 0 COMMENT 'Total repayment amount (principal + interest) in paise';
ALTER TABLE `loans` ADD COLUMN `expectedCompletionDate` DATE NULL COMMENT 'Expected final repayment date';
ALTER TABLE `loans` ADD COLUMN `actualCompletionDate` DATE NULL COMMENT 'Actual completion date when fully repaid';

-- Add guarantor fields
ALTER TABLE `loans` ADD COLUMN `guarantorEmployeeId` INTEGER NULL COMMENT 'Employee ID of guarantor (if employee)';
ALTER TABLE `loans` ADD COLUMN `guarantorName` VARCHAR(120) NULL COMMENT 'Guarantor full name';
ALTER TABLE `loans` ADD COLUMN `guarantorMobile` VARCHAR(20) NULL COMMENT 'Guarantor mobile number';
ALTER TABLE `loans` ADD COLUMN `guarantorRelationship` VARCHAR(80) NULL COMMENT 'Relationship with borrower';
ALTER TABLE `loans` ADD COLUMN `guarantorConfirmed` BOOLEAN NULL DEFAULT FALSE COMMENT 'Whether guarantor has confirmed';
ALTER TABLE `loans` ADD COLUMN `guarantorDepartment` VARCHAR(80) NULL COMMENT 'Guarantor department';
ALTER TABLE `loans` ADD COLUMN `guarantorDesignation` VARCHAR(80) NULL COMMENT 'Guarantor designation';
ALTER TABLE `loans` ADD COLUMN `guarantorLocation` VARCHAR(80) NULL COMMENT 'Guarantor location';
ALTER TABLE `loans` ADD COLUMN `guarantorPhotoPath` VARCHAR(255) NULL COMMENT 'Guarantor photo path';
ALTER TABLE `loans` ADD COLUMN `guarantorDocuments` JSON NULL COMMENT 'Guarantor document references';

-- Add foreign key for guarantor employee
ALTER TABLE `loans` ADD CONSTRAINT `loans_guarantorEmployeeId_fkey` FOREIGN KEY (`guarantorEmployeeId`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Add indexes for new fields
CREATE INDEX `loans_interestMethod_idx` ON `loans`(`interestMethod`);
CREATE INDEX `loans_guarantorEmployeeId_idx` ON `loans`(`guarantorEmployeeId`);
CREATE INDEX `loans_expectedCompletionDate_idx` ON `loans`(`expectedCompletionDate`);

-- Create loan_categories table for standardized categories
CREATE TABLE `loan_categories` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(40) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `nameKn` VARCHAR(120) NULL,
    `description` VARCHAR(255) NULL,
    `defaultInterestRate` DECIMAL(5,2) NULL DEFAULT 0.00,
    `defaultInterestMethod` VARCHAR(20) NULL DEFAULT 'ZERO_INTEREST',
    `maxTenure` INTEGER NULL DEFAULT 600,
    `maxAmount` BIGINT NULL DEFAULT 100000000000,
    `isActive` BOOLEAN NOT NULL DEFAULT TRUE,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `loan_categories_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Create loan_settings table for company-wide loan policies
CREATE TABLE `loan_settings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `key` VARCHAR(80) NOT NULL,
    `value` TEXT NULL,
    `description` VARCHAR(255) NULL,
    `dataType` VARCHAR(20) NOT NULL DEFAULT 'string',
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `loan_settings_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Create loan_import_batches for tracking imports
CREATE TABLE `loan_import_batches` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `batchName` VARCHAR(100) NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `fileSize` INTEGER NOT NULL,
    `importType` VARCHAR(40) NOT NULL COMMENT 'EMI_REGISTER, LOAN_RECOVERY, BULK_DISBURSEMENT, LOAN_UPDATE',
    `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING, PROCESSING, COMPLETED, FAILED, PARTIAL',
    `totalRows` INTEGER NOT NULL DEFAULT 0,
    `validRows` INTEGER NOT NULL DEFAULT 0,
    `invalidRows` INTEGER NOT NULL DEFAULT 0,
    `duplicateRows` INTEGER NOT NULL DEFAULT 0,
    `cycleYear` INTEGER NULL,
    `uploadedById` INTEGER NOT NULL,
    `uploadedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completedAt` DATETIME(3) NULL,
    `errorSummary` TEXT NULL,

    INDEX `loan_import_batches_uploadedAt_idx`(`uploadedAt`),
    INDEX `loan_import_batches_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Create loan_import_rows for detailed row-level tracking
CREATE TABLE `loan_import_rows` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `batchId` INTEGER NOT NULL,
    `rowNumber` INTEGER NOT NULL,
    `employeeCode` VARCHAR(30) NULL,
    `employeeName` VARCHAR(120) NULL,
    `loanReference` VARCHAR(40) NULL,
    `loanAmount` BIGINT NULL,
    `isValid` BOOLEAN NOT NULL DEFAULT FALSE,
    `isDuplicate` BOOLEAN NOT NULL DEFAULT FALSE,
    `errorMessage` TEXT NULL,
    `savedLoanId` INTEGER NULL,
    `savedRepaymentId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `loan_import_rows_batchId_idx`(`batchId`),
    INDEX `loan_import_rows_employeeCode_idx`(`employeeCode`),
    UNIQUE INDEX `loan_import_rows_batchId_rowNumber_key`(`batchId`, `rowNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Add foreign keys
ALTER TABLE `loan_import_rows` ADD CONSTRAINT `loan_import_rows_batchId_fkey` FOREIGN KEY (`batchId`) REFERENCES `loan_import_batches`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `loan_import_rows` ADD CONSTRAINT `loan_import_rows_savedLoanId_fkey` FOREIGN KEY (`savedLoanId`) REFERENCES `loans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `loan_import_rows` ADD CONSTRAINT `loan_import_rows_savedRepaymentId_fkey` FOREIGN KEY (`savedRepaymentId`) REFERENCES `loan_repayments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Insert default loan categories
INSERT IGNORE INTO `loan_categories` (`code`, `name`, `description`, `defaultInterestRate`, `defaultInterestMethod`, `maxTenure`, `maxAmount`, `isActive`, `sortOrder`) VALUES
('PERSONAL', 'Personal Loan', 'General purpose personal loan', 0.00, 'ZERO_INTEREST', 60, 500000000, TRUE, 1),
('MEDICAL', 'Medical Loan', 'Medical emergency or treatment expenses', 0.00, 'ZERO_INTEREST', 36, 300000000, TRUE, 2),
('EMERGENCY', 'Emergency Loan', 'Urgent unforeseen expenses', 0.00, 'ZERO_INTEREST', 24, 200000000, TRUE, 3),
('EDUCATION', 'Education Loan', 'Education and training expenses', 0.00, 'ZERO_INTEREST', 60, 1000000000, TRUE, 4),
('HOUSE_REPAIR', 'House Repair Loan', 'Home renovation or repair', 0.00, 'ZERO_INTEREST', 60, 1000000000, TRUE, 5),
('FESTIVAL_ADVANCE', 'Festival Advance', 'Festival salary advance', 0.00, 'ZERO_INTEREST', 12, 50000000, TRUE, 6),
('SALARY_ADVANCE', 'Salary Advance', 'Advance against salary', 0.00, 'ZERO_INTEREST', 12, 200000000, TRUE, 7),
('VEHICLE', 'Vehicle Loan', 'Vehicle purchase loan', 12.00, 'REDUCING', 84, 2000000000, TRUE, 8),
('OTHER', 'Other', 'Other loan types', 0.00, 'ZERO_INTEREST', 60, 500000000, TRUE, 9);

-- Insert default loan settings
INSERT IGNORE INTO `loan_settings` (`key`, `value`, `description`, `dataType`) VALUES
('default_interest_method', 'ZERO_INTEREST', 'Default interest calculation method for new loans', 'string'),
('default_interest_rate', '0.00', 'Default annual interest rate in percent', 'decimal'),
('max_loan_per_employee', '500000000', 'Maximum loan amount per employee in paise', 'integer'),
('require_guarantor_above', '200000000', 'Require guarantor for loans above this amount in paise', 'integer'),
('guarantor_must_be_employee', 'true', 'Whether guarantor must be an existing employee', 'boolean'),
('allow_multiple_active_loans', 'false', 'Allow employees to have multiple active loans simultaneously', 'boolean'),
('emi_register_cycle_start', '11', 'Month when EMI register cycle starts (11 = November)', 'integer'),
('auto_generate_loan_reference', 'true', 'Auto-generate loan reference numbers', 'boolean');