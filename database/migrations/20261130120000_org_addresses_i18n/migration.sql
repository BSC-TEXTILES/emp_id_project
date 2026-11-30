-- AlterTable
ALTER TABLE `departments` ADD COLUMN `code` VARCHAR(40) NULL,
    ADD COLUMN `floorId` INTEGER NULL,
    ADD COLUMN `nameKn` VARCHAR(120) NULL,
    ADD COLUMN `sortOrder` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `storeId` INTEGER NULL;

-- AlterTable
ALTER TABLE `employee_registrations` ADD COLUMN `floorId` INTEGER NULL,
    ADD COLUMN `permanentArea` VARCHAR(180) NULL,
    ADD COLUMN `permanentCity` VARCHAR(140) NULL,
    ADD COLUMN `permanentCountry` VARCHAR(80) NULL,
    ADD COLUMN `permanentDistrict` VARCHAR(140) NULL,
    ADD COLUMN `permanentHouse` VARCHAR(100) NULL,
    ADD COLUMN `permanentLatitude` DOUBLE NULL,
    ADD COLUMN `permanentLongitude` DOUBLE NULL,
    ADD COLUMN `permanentPincode` VARCHAR(10) NULL,
    ADD COLUMN `permanentPlaceId` VARCHAR(255) NULL,
    ADD COLUMN `permanentState` VARCHAR(140) NULL,
    ADD COLUMN `permanentStreet` VARCHAR(180) NULL,
    ADD COLUMN `permanentVillage` VARCHAR(140) NULL,
    ADD COLUMN `presentArea` VARCHAR(180) NULL,
    ADD COLUMN `presentCity` VARCHAR(140) NULL,
    ADD COLUMN `presentCountry` VARCHAR(80) NULL,
    ADD COLUMN `presentDistrict` VARCHAR(140) NULL,
    ADD COLUMN `presentHouse` VARCHAR(100) NULL,
    ADD COLUMN `presentLatitude` DOUBLE NULL,
    ADD COLUMN `presentLongitude` DOUBLE NULL,
    ADD COLUMN `presentPincode` VARCHAR(10) NULL,
    ADD COLUMN `presentPlaceId` VARCHAR(255) NULL,
    ADD COLUMN `presentState` VARCHAR(140) NULL,
    ADD COLUMN `presentStreet` VARCHAR(180) NULL,
    ADD COLUMN `presentVillage` VARCHAR(140) NULL,
    ADD COLUMN `sameAsPermanent` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `subsectionId` INTEGER NULL;

-- AlterTable
ALTER TABLE `employee_sections` ADD COLUMN `nameKn` VARCHAR(120) NULL,
    ADD COLUMN `sortOrder` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `employees` ADD COLUMN `floorId` INTEGER NULL,
    ADD COLUMN `permanentArea` VARCHAR(180) NULL,
    ADD COLUMN `permanentCity` VARCHAR(140) NULL,
    ADD COLUMN `permanentCountry` VARCHAR(80) NULL,
    ADD COLUMN `permanentDistrict` VARCHAR(140) NULL,
    ADD COLUMN `permanentHouse` VARCHAR(100) NULL,
    ADD COLUMN `permanentLatitude` DOUBLE NULL,
    ADD COLUMN `permanentLongitude` DOUBLE NULL,
    ADD COLUMN `permanentPincode` VARCHAR(10) NULL,
    ADD COLUMN `permanentPlaceId` VARCHAR(255) NULL,
    ADD COLUMN `permanentState` VARCHAR(140) NULL,
    ADD COLUMN `permanentStreet` VARCHAR(180) NULL,
    ADD COLUMN `permanentVillage` VARCHAR(140) NULL,
    ADD COLUMN `presentArea` VARCHAR(180) NULL,
    ADD COLUMN `presentCity` VARCHAR(140) NULL,
    ADD COLUMN `presentCountry` VARCHAR(80) NULL,
    ADD COLUMN `presentDistrict` VARCHAR(140) NULL,
    ADD COLUMN `presentHouse` VARCHAR(100) NULL,
    ADD COLUMN `presentLatitude` DOUBLE NULL,
    ADD COLUMN `presentLongitude` DOUBLE NULL,
    ADD COLUMN `presentPincode` VARCHAR(10) NULL,
    ADD COLUMN `presentPlaceId` VARCHAR(255) NULL,
    ADD COLUMN `presentState` VARCHAR(140) NULL,
    ADD COLUMN `presentStreet` VARCHAR(180) NULL,
    ADD COLUMN `presentVillage` VARCHAR(140) NULL,
    ADD COLUMN `sameAsPermanent` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `subsectionId` INTEGER NULL;

-- AlterTable
ALTER TABLE `locations` ADD COLUMN `isStore` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `nameKn` VARCHAR(120) NULL;

-- AlterTable
ALTER TABLE `users` ADD COLUMN `language` VARCHAR(8) NOT NULL DEFAULT 'en';

-- CreateTable
CREATE TABLE `subsections` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `nameKn` VARCHAR(140) NULL,
    `sectionId` INTEGER NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `subsections_sectionId_idx`(`sectionId`),
    UNIQUE INDEX `subsections_name_sectionId_key`(`name`, `sectionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `floors` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `locationId` INTEGER NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `floors_locationId_idx`(`locationId`),
    UNIQUE INDEX `floors_locationId_name_key`(`locationId`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_department_assignments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `storeId` INTEGER NULL,
    `floorId` INTEGER NULL,
    `departmentId` INTEGER NULL,
    `sectionId` INTEGER NULL,
    `subsectionId` INTEGER NULL,
    `designationId` INTEGER NULL,
    `reportingManagerId` INTEGER NULL,
    `effectiveFrom` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employee_department_assignments_employeeId_key`(`employeeId`),
    INDEX `employee_department_assignments_departmentId_idx`(`departmentId`),
    INDEX `employee_department_assignments_sectionId_idx`(`sectionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `department_assignment_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `fromDepartmentId` INTEGER NULL,
    `toDepartmentId` INTEGER NULL,
    `fromPath` VARCHAR(255) NULL,
    `toPath` VARCHAR(255) NULL,
    `reason` VARCHAR(255) NULL,
    `changedById` INTEGER NULL,
    `effectiveAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `department_assignment_history_employeeId_effectiveAt_idx`(`employeeId`, `effectiveAt`),
    INDEX `department_assignment_history_toDepartmentId_idx`(`toDepartmentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `translations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `locale` VARCHAR(8) NOT NULL,
    `key` VARCHAR(160) NOT NULL,
    `value` TEXT NOT NULL,
    `source` VARCHAR(20) NOT NULL DEFAULT 'manual',
    `reviewed` BOOLEAN NOT NULL DEFAULT false,
    `updatedById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `translations_locale_idx`(`locale`),
    UNIQUE INDEX `translations_locale_key_key`(`locale`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `departments_code_key` ON `departments`(`code`);

-- CreateIndex
CREATE INDEX `departments_storeId_idx` ON `departments`(`storeId`);

-- CreateIndex
CREATE INDEX `departments_floorId_idx` ON `departments`(`floorId`);

-- CreateIndex
CREATE INDEX `employees_subsectionId_idx` ON `employees`(`subsectionId`);

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `departments_storeId_fkey` FOREIGN KEY (`storeId`) REFERENCES `locations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `departments_floorId_fkey` FOREIGN KEY (`floorId`) REFERENCES `floors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subsections` ADD CONSTRAINT `subsections_sectionId_fkey` FOREIGN KEY (`sectionId`) REFERENCES `employee_sections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `floors` ADD CONSTRAINT `floors_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_subsectionId_fkey` FOREIGN KEY (`subsectionId`) REFERENCES `subsections`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_floorId_fkey` FOREIGN KEY (`floorId`) REFERENCES `floors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_subsectionId_fkey` FOREIGN KEY (`subsectionId`) REFERENCES `subsections`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_floorId_fkey` FOREIGN KEY (`floorId`) REFERENCES `floors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_department_assignments` ADD CONSTRAINT `employee_department_assignments_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_department_assignments` ADD CONSTRAINT `employee_department_assignments_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `department_assignment_history` ADD CONSTRAINT `department_assignment_history_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `department_assignment_history` ADD CONSTRAINT `department_assignment_history_fromDepartmentId_fkey` FOREIGN KEY (`fromDepartmentId`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `department_assignment_history` ADD CONSTRAINT `department_assignment_history_toDepartmentId_fkey` FOREIGN KEY (`toDepartmentId`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `department_assignment_history` ADD CONSTRAINT `department_assignment_history_changedById_fkey` FOREIGN KEY (`changedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- RenameIndex
ALTER TABLE `employees` RENAME INDEX `employees_sectionId_fkey` TO `employees_sectionId_idx`;

