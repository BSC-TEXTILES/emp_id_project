-- AlterTable
ALTER TABLE `employee_registrations` ADD COLUMN `certifications` TEXT NULL,
    ADD COLUMN `otherInformation` TEXT NULL;

-- AlterTable
ALTER TABLE `employees` ADD COLUMN `certifications` TEXT NULL,
    ADD COLUMN `otherInformation` TEXT NULL;

-- CreateTable
CREATE TABLE `registration_documents` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `registrationId` INTEGER NOT NULL,
    `categoryCode` VARCHAR(50) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `filePath` VARCHAR(255) NOT NULL,
    `mimeType` VARCHAR(80) NOT NULL,
    `size` INTEGER NOT NULL,
    `uploadedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `registration_documents_registrationId_idx`(`registrationId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `registration_documents` ADD CONSTRAINT `registration_documents_registrationId_fkey` FOREIGN KEY (`registrationId`) REFERENCES `employee_registrations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

