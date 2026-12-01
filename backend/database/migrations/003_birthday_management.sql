-- CreateTable
CREATE TABLE `birthday_notifications` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `employeeCode` VARCHAR(30) NOT NULL,
    `employeeName` VARCHAR(120) NOT NULL,
    `locationId` INTEGER NULL,
    `locationName` VARCHAR(80) NULL,
    `departmentName` VARCHAR(80) NULL,
    `notificationDate` DATE NOT NULL,
    `notifiedUserIds` JSON NOT NULL,
    `type` VARCHAR(30) NOT NULL DEFAULT 'BIRTHDAY_TODAY',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `sentAt` DATETIME(3) NULL,

    INDEX `birthday_notifications_employeeId_idx`(`employeeId`),
    INDEX `birthday_notifications_notificationDate_idx`(`notificationDate`),
    INDEX `birthday_notifications_locationId_idx`(`locationId`),
    INDEX `birthday_notifications_type_idx`(`type`),
    UNIQUE INDEX `birthday_notifications_employeeId_notificationDate_type_key`(`employeeId`, `notificationDate`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `birthday_wishes` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `senderId` INTEGER NOT NULL,
    `senderName` VARCHAR(120) NOT NULL,
    `message` TEXT NOT NULL,
    `isPredefined` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `birthday_wishes_employeeId_idx`(`employeeId`),
    INDEX `birthday_wishes_senderId_idx`(`senderId`),
    INDEX `birthday_wishes_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_settings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `birthdayEnabled` BOOLEAN NOT NULL DEFAULT true,
    `upcomingEnabled` BOOLEAN NOT NULL DEFAULT true,
    `upcomingDays` INTEGER NOT NULL DEFAULT 7,
    `reminderTime` VARCHAR(10) NOT NULL DEFAULT '09:00',
    `notifyOwnLocationOnly` BOOLEAN NOT NULL DEFAULT true,
    `notifyFloorManagers` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `notification_settings_userId_key`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `employees_dateOfBirth_idx` ON `employees`(`dateOfBirth`);

-- AddForeignKey
ALTER TABLE `birthday_notifications` ADD CONSTRAINT `birthday_notifications_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `birthday_wishes` ADD CONSTRAINT `birthday_wishes_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `birthday_wishes` ADD CONSTRAINT `birthday_wishes_senderId_fkey` FOREIGN KEY (`senderId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_settings` ADD CONSTRAINT `notification_settings_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
