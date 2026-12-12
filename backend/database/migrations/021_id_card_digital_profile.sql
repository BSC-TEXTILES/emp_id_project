-- ID card artwork, QR digital employee profile, store map links and official
-- social media accounts. Additive only: nothing existing is dropped or rewritten.

-- Store / location master: postal PIN, map link and coordinates for the
-- "Get Directions" link on the public employee profile.
ALTER TABLE `locations` ADD COLUMN `pincode` VARCHAR(10) NULL;
ALTER TABLE `locations` ADD COLUMN `mapUrl` VARCHAR(500) NULL;
ALTER TABLE `locations` ADD COLUMN `latitude` DOUBLE NULL;
ALTER TABLE `locations` ADD COLUMN `longitude` DOUBLE NULL;

-- Fill the new PIN column from the 6-digit PIN already written in the address
-- (only where it is still empty, so administrator edits are never overwritten).
UPDATE `locations`
SET `pincode` = REGEXP_SUBSTR(`address`, '[1-9][0-9]{5}')
WHERE `pincode` IS NULL AND `address` REGEXP '[1-9][0-9]{5}';

-- QR access tokens: who revoked a token and why, so it can be reactivated.
ALTER TABLE `employee_qr_tokens` ADD COLUMN `revokedById` INTEGER NULL;
ALTER TABLE `employee_qr_tokens` ADD COLUMN `revokeReason` VARCHAR(255) NULL;
ALTER TABLE `employee_qr_tokens` ADD COLUMN `reactivatedAt` DATETIME(3) NULL;

-- Official, administrator-approved company accounts shown on the public profile.
CREATE TABLE IF NOT EXISTS `company_social_links` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `platform` VARCHAR(30) NOT NULL,
  `label` VARCHAR(80) NOT NULL,
  `handle` VARCHAR(120) NULL,
  `url` VARCHAR(500) NOT NULL,
  `isActive` BOOLEAN NOT NULL DEFAULT true,
  `sortOrder` INTEGER NOT NULL DEFAULT 0,
  `updatedById` INTEGER NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `company_social_links_active_idx` (`isActive`, `sortOrder`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
