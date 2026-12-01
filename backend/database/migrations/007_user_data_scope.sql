-- Record-level data access per user. Additive; existing users keep "ALL",
-- and their existing single location (users.locationId) still applies.
ALTER TABLE `users` ADD COLUMN `dataScope` VARCHAR(20) NOT NULL DEFAULT 'ALL';

CREATE TABLE `user_data_scopes` (
    `userId` INTEGER NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `refId` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `user_data_scopes_kind_refId_idx`(`kind`, `refId`),
    PRIMARY KEY (`userId`, `kind`, `refId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `user_data_scopes` ADD CONSTRAINT `user_data_scopes_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
