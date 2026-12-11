-- Two earlier migrations (011_loan_enhancements, 011_loan_import_batches) both
-- create loan_import_batches with different columns. Installations that got the
-- 011_loan_enhancements layout have NOT NULL batchName/importType columns that
-- the EMI register import never filled, so every committed import failed.
-- Make sure both columns exist and are optional. ADD COLUMN is skipped by the
-- migration runner when the column is already there.
ALTER TABLE `loan_import_batches` ADD COLUMN `batchName` VARCHAR(100) NULL;
ALTER TABLE `loan_import_batches` ADD COLUMN `importType` VARCHAR(40) NULL;
ALTER TABLE `loan_import_batches` MODIFY COLUMN `batchName` VARCHAR(100) NULL;
ALTER TABLE `loan_import_batches` MODIFY COLUMN `importType` VARCHAR(40) NULL DEFAULT 'EMI_REGISTER';
