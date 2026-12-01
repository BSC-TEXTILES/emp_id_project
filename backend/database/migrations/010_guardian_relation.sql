-- Add guardianRelation (Father / Husband) to employees and employee_registrations.
-- Existing records default to 'FATHER'. Legacy motherName column is not dropped
-- so existing historical data is preserved safely without data loss.
ALTER TABLE `employees` ADD COLUMN `guardianRelation` ENUM('FATHER', 'HUSBAND') NOT NULL DEFAULT 'FATHER' AFTER `fatherName`;
ALTER TABLE `employee_registrations` ADD COLUMN `guardianRelation` ENUM('FATHER', 'HUSBAND') NOT NULL DEFAULT 'FATHER' AFTER `fatherName`;
