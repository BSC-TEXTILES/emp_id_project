-- 030: Migrate Employee ID Card & QR System to Approved v2 Design & Single Active QR Constraint
--
-- Additive and data-preserving:
--  1. Marks any previously issued QR tokens as 'v1-legacy' before switching the
--     default for newly issued tokens to 'v2-bsc-2026'.
--  2. Deduplicates any accidental multiple active tokens per employee so at most
--     one active QR row exists per employee.
--  3. Enforces database-level single-active-QR uniqueness via a virtual column
--     and unique index without losing revoked historical QR tokens.
--  4. Stores replacement linkage (replacedByTokenId) and migrationBatchId for
--     complete MySQL auditability.

-- Step 1: Close any duplicate active QR tokens for the same employee, keeping newest id.
UPDATE `employee_qr_tokens` AS t
JOIN (
  SELECT `employeeId`, MAX(`id`) AS keepId
  FROM `employee_qr_tokens`
  WHERE `isActive` = true
  GROUP BY `employeeId`
  HAVING COUNT(*) > 1
) AS dup ON t.`employeeId` = dup.`employeeId` AND t.`id` < dup.`keepId`
SET
  t.`isActive` = false,
  t.`revokedAt` = COALESCE(t.`revokedAt`, CURRENT_TIMESTAMP(3)),
  t.`revokeReason` = COALESCE(NULLIF(t.`revokeReason`, ''), 'REPLACED');

-- Step 2: Tag pre-existing QR tokens as 'v1-legacy', then switch default to 'v2-bsc-2026'.
ALTER TABLE `employee_qr_tokens`
  ADD COLUMN `cardDesignVersion` VARCHAR(40) NOT NULL DEFAULT 'v1-legacy';

ALTER TABLE `employee_qr_tokens`
  MODIFY COLUMN `cardDesignVersion` VARCHAR(40) NOT NULL DEFAULT 'v2-bsc-2026';

ALTER TABLE `employee_qr_tokens`
  ADD COLUMN `replacedByTokenId` INTEGER NULL;

ALTER TABLE `employee_qr_tokens`
  ADD COLUMN `migrationBatchId` VARCHAR(64) NULL;

-- Step 3: Prevent duplicate active QR tokens per employee at the database level
-- while retaining full history of revoked/replaced tokens (NULL is ignored by UNIQUE).
ALTER TABLE `employee_qr_tokens`
  ADD COLUMN `activeEmployeeId` INTEGER GENERATED ALWAYS AS (IF(`isActive` = 1, `employeeId`, NULL)) VIRTUAL;

CREATE UNIQUE INDEX `employee_qr_tokens_single_active_uq`
  ON `employee_qr_tokens`(`activeEmployeeId`);

CREATE INDEX `employee_qr_tokens_design_active_idx`
  ON `employee_qr_tokens`(`cardDesignVersion`, `isActive`);

CREATE INDEX `employee_qr_tokens_batch_idx`
  ON `employee_qr_tokens`(`migrationBatchId`);

INSERT IGNORE INTO `system_settings` (`key`, `value`, `group`, `dataType`, `updatedAt`)
VALUES ('id_card_design_version', 'v2-bsc-2026', 'id_card', 'string', CURRENT_TIMESTAMP(3));
