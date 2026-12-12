-- Photo metadata for de-duplication. Additive only: existing rows keep NULLs
-- and continue to work; new uploads record their SHA-256 and pixel size so the
-- same photograph uploaded twice for an employee reuses the stored file.
ALTER TABLE `employee_photos` ADD COLUMN `contentHash` CHAR(64) NULL;
ALTER TABLE `employee_photos` ADD COLUMN `width` INTEGER NULL;
ALTER TABLE `employee_photos` ADD COLUMN `height` INTEGER NULL;
CREATE INDEX `employee_photos_employeeId_contentHash_idx` ON `employee_photos`(`employeeId`, `contentHash`);
