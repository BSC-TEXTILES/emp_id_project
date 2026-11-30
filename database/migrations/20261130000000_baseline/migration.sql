-- CreateTable
CREATE TABLE `roles` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(40) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `description` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `roles_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `permissions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `key` VARCHAR(80) NOT NULL,
    `label` VARCHAR(120) NOT NULL,
    `category` VARCHAR(40) NOT NULL DEFAULT 'general',

    UNIQUE INDEX `permissions_key_key`(`key`),
    INDEX `permissions_category_idx`(`category`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `role_permissions` (
    `roleId` INTEGER NOT NULL,
    `permissionId` INTEGER NOT NULL,

    PRIMARY KEY (`roleId`, `permissionId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `users` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(120) NOT NULL,
    `email` VARCHAR(160) NOT NULL,
    `passwordHash` VARCHAR(255) NOT NULL,
    `phone` VARCHAR(20) NULL,
    `roleId` INTEGER NOT NULL,
    `locationId` INTEGER NULL,
    `status` ENUM('ACTIVE', 'INACTIVE', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
    `language` VARCHAR(8) NOT NULL DEFAULT 'en',
    `lastLoginAt` DATETIME(3) NULL,
    `passwordChangedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `failedLoginCount` INTEGER NOT NULL DEFAULT 0,
    `lockedUntil` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `createdById` INTEGER NULL,
    `employeeId` INTEGER NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    UNIQUE INDEX `users_employeeId_key`(`employeeId`),
    INDEX `users_roleId_idx`(`roleId`),
    INDEX `users_locationId_idx`(`locationId`),
    INDEX `users_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sessions` (
    `id` VARCHAR(191) NOT NULL,
    `tokenHash` VARCHAR(64) NOT NULL,
    `userId` INTEGER NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `ip` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `sessions_tokenHash_key`(`tokenHash`),
    INDEX `sessions_userId_idx`(`userId`),
    INDEX `sessions_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `login_activities` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NULL,
    `email` VARCHAR(160) NOT NULL,
    `success` BOOLEAN NOT NULL,
    `ip` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `login_activities_userId_idx`(`userId`),
    INDEX `login_activities_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `locations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(10) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `nameKn` VARCHAR(120) NULL,
    `address` VARCHAR(255) NULL,
    `phone` VARCHAR(20) NULL,
    `email` VARCHAR(160) NULL,
    `gstin` VARCHAR(20) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `isStore` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `locations_code_key`(`code`),
    INDEX `locations_code_idx`(`code`),
    INDEX `locations_isActive_idx`(`isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `floors` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `locationId` INTEGER NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `nameKn` VARCHAR(120) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `floors_locationId_idx`(`locationId`),
    INDEX `floors_isActive_idx`(`isActive`),
    UNIQUE INDEX `floors_locationId_name_key`(`locationId`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `departments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(80) NOT NULL,
    `nameKn` VARCHAR(120) NULL,
    `code` VARCHAR(40) NULL,
    `storeId` INTEGER NULL,
    `floorId` INTEGER NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `departments_name_key`(`name`),
    UNIQUE INDEX `departments_code_key`(`code`),
    INDEX `departments_storeId_idx`(`storeId`),
    INDEX `departments_floorId_idx`(`floorId`),
    INDEX `departments_isActive_idx`(`isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_sections` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(80) NOT NULL,
    `nameKn` VARCHAR(120) NULL,
    `departmentId` INTEGER NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `employee_sections_departmentId_idx`(`departmentId`),
    INDEX `employee_sections_isActive_idx`(`isActive`),
    UNIQUE INDEX `employee_sections_name_departmentId_key`(`name`, `departmentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subsections` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `nameKn` VARCHAR(140) NULL,
    `sectionId` INTEGER NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `subsections_sectionId_idx`(`sectionId`),
    INDEX `subsections_isActive_idx`(`isActive`),
    UNIQUE INDEX `subsections_name_sectionId_key`(`name`, `sectionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `designations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `nameKn` VARCHAR(140) NULL,
    `code` VARCHAR(30) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `designations_name_key`(`name`),
    UNIQUE INDEX `designations_code_key`(`code`),
    INDEX `designations_isActive_idx`(`isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employment_types` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(60) NOT NULL,
    `nameKn` VARCHAR(120) NULL,
    `code` VARCHAR(20) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employment_types_name_key`(`name`),
    UNIQUE INDEX `employment_types_code_key`(`code`),
    INDEX `employment_types_isActive_idx`(`isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reporting_managers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(120) NOT NULL,
    `nameKn` VARCHAR(140) NULL,
    `mobile` VARCHAR(20) NULL,
    `email` VARCHAR(160) NULL,
    `departmentId` INTEGER NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `reporting_managers_departmentId_idx`(`departmentId`),
    INDEX `reporting_managers_isActive_idx`(`isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_statuses` (
    `code` VARCHAR(30) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `nameKn` VARCHAR(100) NULL,
    `color` VARCHAR(20) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY (`code`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `registration_statuses` (
    `code` VARCHAR(30) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `nameKn` VARCHAR(100) NULL,
    `color` VARCHAR(20) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY (`code`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_categories` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `group` VARCHAR(50) NOT NULL DEFAULT 'PERSONAL',
    `name` VARCHAR(120) NOT NULL,
    `nameKn` VARCHAR(160) NULL,
    `code` VARCHAR(50) NULL,
    `description` VARCHAR(255) NULL,
    `isMandatory` BOOLEAN NOT NULL DEFAULT false,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `document_categories_name_key`(`name`),
    INDEX `document_categories_group_idx`(`group`),
    INDEX `document_categories_isActive_idx`(`isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_registrations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `referenceNo` VARCHAR(30) NOT NULL,
    `fullName` VARCHAR(120) NOT NULL,
    `fatherName` VARCHAR(120) NOT NULL,
    `motherName` VARCHAR(120) NULL,
    `dateOfBirth` DATE NULL,
    `gender` ENUM('MALE', 'FEMALE', 'OTHER') NULL,
    `mobile` VARCHAR(20) NOT NULL,
    `altMobile` VARCHAR(20) NULL,
    `email` VARCHAR(160) NULL,
    `bloodGroup` VARCHAR(10) NULL,
    `maritalStatus` ENUM('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED') NULL,
    `currentAddress` TEXT NOT NULL,
    `permanentAddress` TEXT NULL,
    `state` VARCHAR(80) NULL,
    `district` VARCHAR(80) NULL,
    `pincode` VARCHAR(10) NULL,
    `photoPath` VARCHAR(255) NULL,
    `presentHouse` VARCHAR(100) NULL,
    `presentStreet` VARCHAR(180) NULL,
    `presentArea` VARCHAR(180) NULL,
    `presentVillage` VARCHAR(140) NULL,
    `presentCity` VARCHAR(140) NULL,
    `presentDistrict` VARCHAR(140) NULL,
    `presentState` VARCHAR(140) NULL,
    `presentPincode` VARCHAR(10) NULL,
    `presentCountry` VARCHAR(80) NULL,
    `presentLatitude` DOUBLE NULL,
    `presentLongitude` DOUBLE NULL,
    `presentPlaceId` VARCHAR(255) NULL,
    `sameAsPermanent` BOOLEAN NOT NULL DEFAULT false,
    `permanentHouse` VARCHAR(100) NULL,
    `permanentStreet` VARCHAR(180) NULL,
    `permanentArea` VARCHAR(180) NULL,
    `permanentVillage` VARCHAR(140) NULL,
    `permanentCity` VARCHAR(140) NULL,
    `permanentDistrict` VARCHAR(140) NULL,
    `permanentState` VARCHAR(140) NULL,
    `permanentPincode` VARCHAR(10) NULL,
    `permanentCountry` VARCHAR(80) NULL,
    `permanentLatitude` DOUBLE NULL,
    `permanentLongitude` DOUBLE NULL,
    `permanentPlaceId` VARCHAR(255) NULL,
    `departmentId` INTEGER NULL,
    `sectionId` INTEGER NULL,
    `subsectionId` INTEGER NULL,
    `floorId` INTEGER NULL,
    `designationId` INTEGER NULL,
    `locationId` INTEGER NULL,
    `employmentTypeId` INTEGER NULL,
    `reportingManagerId` INTEGER NULL,
    `joiningDate` DATE NULL,
    `assignedFloor` VARCHAR(60) NULL,
    `requestedEmployeeCode` VARCHAR(30) NULL,
    `highestQualification` VARCHAR(120) NULL,
    `educationDetails` TEXT NULL,
    `previousCompany` VARCHAR(160) NULL,
    `previousExperience` VARCHAR(80) NULL,
    `totalExperience` VARCHAR(80) NULL,
    `skills` TEXT NULL,
    `emergencyContactName` VARCHAR(120) NULL,
    `emergencyContactPhone` VARCHAR(20) NULL,
    `emergencyContactRelation` VARCHAR(60) NULL,
    `bankName` VARCHAR(120) NULL,
    `accountHolderName` VARCHAR(120) NULL,
    `accountNumber` VARCHAR(255) NULL,
    `ifscCode` VARCHAR(20) NULL,
    `branch` VARCHAR(120) NULL,
    `aadhaarNumber` VARCHAR(255) NULL,
    `panNumber` VARCHAR(255) NULL,
    `statusCode` VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    `hrRemarks` TEXT NULL,
    `submittedIp` VARCHAR(64) NULL,
    `reviewedById` INTEGER NULL,
    `reviewedAt` DATETIME(3) NULL,
    `approvedEmployeeId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employee_registrations_referenceNo_key`(`referenceNo`),
    UNIQUE INDEX `employee_registrations_approvedEmployeeId_key`(`approvedEmployeeId`),
    INDEX `employee_registrations_statusCode_idx`(`statusCode`),
    INDEX `employee_registrations_mobile_idx`(`mobile`),
    INDEX `employee_registrations_email_idx`(`email`),
    INDEX `employee_registrations_createdAt_idx`(`createdAt`),
    INDEX `employee_registrations_locationId_idx`(`locationId`),
    INDEX `employee_registrations_referenceNo_idx`(`referenceNo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employees` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeCode` VARCHAR(30) NOT NULL,
    `fullName` VARCHAR(120) NOT NULL,
    `fatherName` VARCHAR(120) NOT NULL,
    `motherName` VARCHAR(120) NULL,
    `dateOfBirth` DATE NULL,
    `gender` ENUM('MALE', 'FEMALE', 'OTHER') NULL,
    `mobile` VARCHAR(20) NOT NULL,
    `altMobile` VARCHAR(20) NULL,
    `email` VARCHAR(160) NULL,
    `bloodGroup` VARCHAR(10) NULL,
    `maritalStatus` ENUM('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED') NULL,
    `currentAddress` TEXT NOT NULL,
    `permanentAddress` TEXT NULL,
    `state` VARCHAR(80) NULL,
    `district` VARCHAR(80) NULL,
    `pincode` VARCHAR(10) NULL,
    `photoPath` VARCHAR(255) NULL,
    `presentHouse` VARCHAR(100) NULL,
    `presentStreet` VARCHAR(180) NULL,
    `presentArea` VARCHAR(180) NULL,
    `presentVillage` VARCHAR(140) NULL,
    `presentCity` VARCHAR(140) NULL,
    `presentDistrict` VARCHAR(140) NULL,
    `presentState` VARCHAR(140) NULL,
    `presentPincode` VARCHAR(10) NULL,
    `presentCountry` VARCHAR(80) NULL,
    `presentLatitude` DOUBLE NULL,
    `presentLongitude` DOUBLE NULL,
    `presentPlaceId` VARCHAR(255) NULL,
    `sameAsPermanent` BOOLEAN NOT NULL DEFAULT false,
    `permanentHouse` VARCHAR(100) NULL,
    `permanentStreet` VARCHAR(180) NULL,
    `permanentArea` VARCHAR(180) NULL,
    `permanentVillage` VARCHAR(140) NULL,
    `permanentCity` VARCHAR(140) NULL,
    `permanentDistrict` VARCHAR(140) NULL,
    `permanentState` VARCHAR(140) NULL,
    `permanentPincode` VARCHAR(10) NULL,
    `permanentCountry` VARCHAR(80) NULL,
    `permanentLatitude` DOUBLE NULL,
    `permanentLongitude` DOUBLE NULL,
    `permanentPlaceId` VARCHAR(255) NULL,
    `statusCode` VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    `departmentId` INTEGER NULL,
    `sectionId` INTEGER NULL,
    `subsectionId` INTEGER NULL,
    `floorId` INTEGER NULL,
    `designationId` INTEGER NULL,
    `locationId` INTEGER NULL,
    `employmentTypeId` INTEGER NULL,
    `reportingManagerId` INTEGER NULL,
    `joiningDate` DATE NULL,
    `assignedFloor` VARCHAR(60) NULL,
    `highestQualification` VARCHAR(120) NULL,
    `educationDetails` TEXT NULL,
    `previousCompany` VARCHAR(160) NULL,
    `previousExperience` VARCHAR(80) NULL,
    `totalExperience` VARCHAR(80) NULL,
    `skills` TEXT NULL,
    `emergencyContactName` VARCHAR(120) NULL,
    `emergencyContactPhone` VARCHAR(20) NULL,
    `emergencyContactRelation` VARCHAR(60) NULL,
    `bankName` VARCHAR(120) NULL,
    `accountHolderName` VARCHAR(120) NULL,
    `accountNumberEnc` VARCHAR(255) NULL,
    `ifscCode` VARCHAR(20) NULL,
    `branch` VARCHAR(120) NULL,
    `aadhaarEnc` VARCHAR(255) NULL,
    `panEnc` VARCHAR(255) NULL,
    `uanNumber` VARCHAR(30) NULL,
    `pfMemberId` VARCHAR(40) NULL,
    `esicNumber` VARCHAR(40) NULL,
    `registrationId` INTEGER NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employees_employeeCode_key`(`employeeCode`),
    UNIQUE INDEX `employees_registrationId_key`(`registrationId`),
    INDEX `employees_statusCode_idx`(`statusCode`),
    INDEX `employees_departmentId_idx`(`departmentId`),
    INDEX `employees_locationId_idx`(`locationId`),
    INDEX `employees_sectionId_idx`(`sectionId`),
    INDEX `employees_subsectionId_idx`(`subsectionId`),
    INDEX `employees_floorId_idx`(`floorId`),
    INDEX `employees_fullName_idx`(`fullName`),
    INDEX `employees_mobile_idx`(`mobile`),
    INDEX `employees_email_idx`(`email`),
    INDEX `employees_employeeCode_idx`(`employeeCode`),
    INDEX `employees_joiningDate_idx`(`joiningDate`),
    INDEX `employees_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_photos` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `filePath` VARCHAR(255) NOT NULL,
    `mimeType` VARCHAR(60) NOT NULL,
    `size` INTEGER NOT NULL,
    `isPrimary` BOOLEAN NOT NULL DEFAULT true,
    `uploadedById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `employee_photos_employeeId_idx`(`employeeId`),
    INDEX `employee_photos_isPrimary_idx`(`isPrimary`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_qr_tokens` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `token` VARCHAR(64) NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdById` INTEGER NULL,
    `revokedAt` DATETIME(3) NULL,
    `lastScannedAt` DATETIME(3) NULL,
    `scanCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employee_qr_tokens_token_key`(`token`),
    INDEX `employee_qr_tokens_employeeId_idx`(`employeeId`),
    INDEX `employee_qr_tokens_isActive_idx`(`isActive`),
    INDEX `employee_qr_tokens_token_idx`(`token`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_documents` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `categoryId` INTEGER NOT NULL,
    `versionGroupId` VARCHAR(40) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `isCurrent` BOOLEAN NOT NULL DEFAULT true,
    `title` VARCHAR(160) NOT NULL,
    `description` TEXT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `filePath` VARCHAR(255) NOT NULL,
    `mimeType` VARCHAR(80) NOT NULL,
    `size` INTEGER NOT NULL,
    `verificationStatus` ENUM('PENDING', 'VERIFIED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `hrRemarks` TEXT NULL,
    `uploadedById` INTEGER NULL,
    `uploadedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `verifiedById` INTEGER NULL,
    `verifiedAt` DATETIME(3) NULL,
    `expiresAt` DATE NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `employee_documents_employeeId_idx`(`employeeId`),
    INDEX `employee_documents_categoryId_idx`(`categoryId`),
    INDEX `employee_documents_verificationStatus_idx`(`verificationStatus`),
    INDEX `employee_documents_versionGroupId_idx`(`versionGroupId`),
    INDEX `employee_documents_expiresAt_idx`(`expiresAt`),
    UNIQUE INDEX `employee_documents_versionGroupId_version_key`(`versionGroupId`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_activity_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `actorId` INTEGER NULL,
    `action` VARCHAR(80) NOT NULL,
    `details` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `employee_activity_logs_employeeId_idx`(`employeeId`),
    INDEX `employee_activity_logs_actorId_idx`(`actorId`),
    INDEX `employee_activity_logs_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NULL,
    `type` VARCHAR(40) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `message` TEXT NULL,
    `link` VARCHAR(255) NULL,
    `isRead` BOOLEAN NOT NULL DEFAULT false,
    `readAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notifications_userId_isRead_idx`(`userId`, `isRead`),
    INDEX `notifications_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `notifications_type_idx`(`type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `actorId` INTEGER NULL,
    `actorName` VARCHAR(120) NULL,
    `action` VARCHAR(80) NOT NULL,
    `entity` VARCHAR(60) NOT NULL,
    `entityId` VARCHAR(60) NULL,
    `details` TEXT NULL,
    `ip` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_entity_entityId_idx`(`entity`, `entityId`),
    INDEX `audit_logs_actorId_idx`(`actorId`),
    INDEX `audit_logs_createdAt_idx`(`createdAt`),
    INDEX `audit_logs_action_idx`(`action`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `system_settings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `key` VARCHAR(80) NOT NULL,
    `value` TEXT NULL,
    `group` VARCHAR(40) NOT NULL DEFAULT 'general',
    `dataType` VARCHAR(20) NOT NULL DEFAULT 'string',
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `system_settings_key_key`(`key`),
    INDEX `system_settings_group_idx`(`group`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `id_sequences` (
    `name` VARCHAR(40) NOT NULL,
    `value` INTEGER NOT NULL DEFAULT 0,
    `prefix` VARCHAR(20) NULL,
    `padding` INTEGER NOT NULL DEFAULT 4,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`name`)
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
    INDEX `employee_department_assignments_storeId_idx`(`storeId`),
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

-- CreateTable
CREATE TABLE `document_verification_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `documentId` INTEGER NOT NULL,
    `oldStatus` ENUM('PENDING', 'VERIFIED', 'REJECTED') NOT NULL,
    `newStatus` ENUM('PENDING', 'VERIFIED', 'REJECTED') NOT NULL,
    `remarks` TEXT NULL,
    `verifiedById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `document_verification_history_documentId_idx`(`documentId`),
    INDEX `document_verification_history_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leave_types` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(60) NOT NULL,
    `nameKn` VARCHAR(120) NULL,
    `code` VARCHAR(20) NULL,
    `color` VARCHAR(20) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `leave_types_name_key`(`name`),
    UNIQUE INDEX `leave_types_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leave_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `leaveTypeId` INTEGER NOT NULL,
    `startDate` DATE NOT NULL,
    `endDate` DATE NOT NULL,
    `totalDays` DOUBLE NOT NULL,
    `reason` TEXT NULL,
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `appliedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `approvedById` INTEGER NULL,
    `approvedAt` DATETIME(3) NULL,
    `rejectionReason` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `leave_requests_employeeId_startDate_endDate_idx`(`employeeId`, `startDate`, `endDate`),
    INDEX `leave_requests_status_idx`(`status`),
    INDEX `leave_requests_approvedById_idx`(`approvedById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leave_balances` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `leaveTypeId` INTEGER NOT NULL,
    `year` INTEGER NOT NULL,
    `totalAllocated` DOUBLE NOT NULL DEFAULT 0,
    `used` DOUBLE NOT NULL DEFAULT 0,
    `carriedForward` DOUBLE NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `leave_balances_employeeId_idx`(`employeeId`),
    INDEX `leave_balances_year_idx`(`year`),
    UNIQUE INDEX `leave_balances_employeeId_leaveTypeId_year_key`(`employeeId`, `leaveTypeId`, `year`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_pf_details` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `uanNumber` VARCHAR(30) NULL,
    `pfMemberId` VARCHAR(40) NULL,
    `registrationDate` DATE NULL,
    `employeeContributionRate` DOUBLE NOT NULL DEFAULT 12.0,
    `employerContributionRate` DOUBLE NOT NULL DEFAULT 12.0,
    `nominationStatus` VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    `nomineeName` VARCHAR(120) NULL,
    `nomineeRelation` VARCHAR(60) NULL,
    `nomineeDob` DATE NULL,
    `nomineePercentage` INTEGER NULL DEFAULT 100,
    `verificationStatus` ENUM('PENDING', 'VERIFIED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `verifiedById` INTEGER NULL,
    `verifiedAt` DATETIME(3) NULL,
    `remarks` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employee_pf_details_employeeId_key`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_esi_details` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `esicNumber` VARCHAR(40) NULL,
    `registrationDate` DATE NULL,
    `isEligible` BOOLEAN NOT NULL DEFAULT true,
    `employeeContributionRate` DOUBLE NOT NULL DEFAULT 0.75,
    `employerContributionRate` DOUBLE NOT NULL DEFAULT 3.25,
    `dispensary` VARCHAR(160) NULL,
    `ipNumber` VARCHAR(30) NULL,
    `verificationStatus` ENUM('PENDING', 'VERIFIED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `verifiedById` INTEGER NULL,
    `verifiedAt` DATETIME(3) NULL,
    `remarks` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employee_esi_details_employeeId_key`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_bank_details` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `employeeId` INTEGER NOT NULL,
    `bankName` VARCHAR(120) NOT NULL,
    `accountHolderName` VARCHAR(120) NOT NULL,
    `accountNumberEncrypted` VARCHAR(255) NOT NULL,
    `accountNumberMasked` VARCHAR(40) NOT NULL,
    `ifscCode` VARCHAR(20) NOT NULL,
    `branchName` VARCHAR(120) NULL,
    `accountType` VARCHAR(30) NOT NULL DEFAULT 'SAVINGS',
    `verificationStatus` ENUM('PENDING', 'VERIFIED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `verifiedById` INTEGER NULL,
    `verifiedAt` DATETIME(3) NULL,
    `remarks` TEXT NULL,
    `passbookDocumentId` INTEGER NULL,
    `chequeDocumentId` INTEGER NULL,
    `isSalaryAccount` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employee_bank_details_employeeId_key`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `job_applications` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `applicationNo` VARCHAR(40) NOT NULL,
    `fullName` VARCHAR(120) NOT NULL,
    `mobile` VARCHAR(20) NOT NULL,
    `email` VARCHAR(160) NULL,
    `dateOfBirth` DATE NULL,
    `gender` ENUM('MALE', 'FEMALE', 'OTHER') NULL,
    `address` TEXT NULL,
    `city` VARCHAR(100) NULL,
    `state` VARCHAR(100) NULL,
    `pincode` VARCHAR(20) NULL,
    `highestQualification` VARCHAR(120) NULL,
    `educationDetails` TEXT NULL,
    `totalExperience` VARCHAR(60) NULL,
    `previousCompany` VARCHAR(160) NULL,
    `previousDesignation` VARCHAR(120) NULL,
    `previousSalary` VARCHAR(40) NULL,
    `expectedSalary` VARCHAR(40) NULL,
    `applyingPosition` VARCHAR(120) NOT NULL,
    `preferredLocationId` INTEGER NULL,
    `resumePath` VARCHAR(255) NULL,
    `photoPath` VARCHAR(255) NULL,
    `status` ENUM('NEW', 'UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED', 'REJECTED', 'ON_HOLD', 'JOINED') NOT NULL DEFAULT 'NEW',
    `interviewDate` DATETIME(3) NULL,
    `interviewNotes` TEXT NULL,
    `selectionRemarks` TEXT NULL,
    `convertedEmployeeId` INTEGER NULL,
    `convertedAt` DATETIME(3) NULL,
    `convertedById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `job_applications_applicationNo_key`(`applicationNo`),
    UNIQUE INDEX `job_applications_convertedEmployeeId_key`(`convertedEmployeeId`),
    INDEX `job_applications_status_idx`(`status`),
    INDEX `job_applications_mobile_idx`(`mobile`),
    INDEX `job_applications_email_idx`(`email`),
    INDEX `job_applications_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `salary_structures` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(80) NOT NULL,
    `description` TEXT NULL,
    `basicPercent` DOUBLE NOT NULL DEFAULT 40,
    `hraPercent` DOUBLE NOT NULL DEFAULT 40,
    `daPercent` DOUBLE NOT NULL DEFAULT 0,
    `conveyanceAllowance` DOUBLE NOT NULL DEFAULT 0,
    `medicalAllowance` DOUBLE NOT NULL DEFAULT 0,
    `specialAllowance` DOUBLE NOT NULL DEFAULT 0,
    `pfApplicable` BOOLEAN NOT NULL DEFAULT true,
    `esiApplicable` BOOLEAN NOT NULL DEFAULT true,
    `ptApplicable` BOOLEAN NOT NULL DEFAULT true,
    `taxApplicable` BOOLEAN NOT NULL DEFAULT true,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `effectiveFrom` DATE NOT NULL,
    `effectiveTo` DATE NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `salary_structures_name_key`(`name`),
    INDEX `salary_structures_isActive_idx`(`isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `salary_components` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `structureId` INTEGER NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `code` VARCHAR(30) NOT NULL,
    `type` VARCHAR(20) NOT NULL,
    `calculationType` VARCHAR(20) NOT NULL,
    `value` DOUBLE NOT NULL,
    `isTaxable` BOOLEAN NOT NULL DEFAULT false,
    `isStatutory` BOOLEAN NOT NULL DEFAULT false,
    `displayOrder` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `salary_components_structureId_code_key`(`structureId`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payroll_runs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `period` VARCHAR(20) NOT NULL,
    `status` VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    `processedById` INTEGER NULL,
    `processedAt` DATETIME(3) NULL,
    `approvedById` INTEGER NULL,
    `approvedAt` DATETIME(3) NULL,
    `paidAt` DATETIME(3) NULL,
    `remarks` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `payroll_runs_period_status_idx`(`period`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payslips` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `payrollRunId` INTEGER NOT NULL,
    `employeeId` INTEGER NOT NULL,
    `structureId` INTEGER NOT NULL,
    `basicSalary` DOUBLE NOT NULL,
    `grossEarnings` DOUBLE NOT NULL,
    `totalDeductions` DOUBLE NOT NULL,
    `netPay` DOUBLE NOT NULL,
    `earningsJson` JSON NOT NULL,
    `deductionsJson` JSON NOT NULL,
    `generatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `status` VARCHAR(30) NOT NULL DEFAULT 'GENERATED',

    INDEX `payslips_employeeId_idx`(`employeeId`),
    INDEX `payslips_payrollRunId_idx`(`payrollRunId`),
    UNIQUE INDEX `payslips_payrollRunId_employeeId_key`(`payrollRunId`, `employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `assets` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(120) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `category` VARCHAR(60) NOT NULL,
    `serialNumber` VARCHAR(80) NULL,
    `model` VARCHAR(80) NULL,
    `manufacturer` VARCHAR(120) NULL,
    `purchaseDate` DATE NULL,
    `purchaseValue` DOUBLE NULL,
    `currentValue` DOUBLE NULL,
    `condition` VARCHAR(30) NOT NULL DEFAULT 'NEW',
    `locationId` INTEGER NULL,
    `assignedToId` INTEGER NULL,
    `status` VARCHAR(30) NOT NULL DEFAULT 'AVAILABLE',
    `warrantyExpiry` DATE NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `assets_code_key`(`code`),
    INDEX `assets_category_idx`(`category`),
    INDEX `assets_status_idx`(`status`),
    INDEX `assets_assignedToId_idx`(`assignedToId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `system_health_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `service` VARCHAR(80) NOT NULL,
    `status` VARCHAR(30) NOT NULL,
    `latencyMs` INTEGER NULL,
    `errorMessage` TEXT NULL,
    `checkedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `system_health_logs_service_checkedAt_idx`(`service`, `checkedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `roles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `permissions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `roles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `login_activities` ADD CONSTRAINT `login_activities_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `floors` ADD CONSTRAINT `floors_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `departments_storeId_fkey` FOREIGN KEY (`storeId`) REFERENCES `locations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `departments_floorId_fkey` FOREIGN KEY (`floorId`) REFERENCES `floors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_sections` ADD CONSTRAINT `employee_sections_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subsections` ADD CONSTRAINT `subsections_sectionId_fkey` FOREIGN KEY (`sectionId`) REFERENCES `employee_sections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reporting_managers` ADD CONSTRAINT `reporting_managers_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_statusCode_fkey` FOREIGN KEY (`statusCode`) REFERENCES `registration_statuses`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_sectionId_fkey` FOREIGN KEY (`sectionId`) REFERENCES `employee_sections`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_subsectionId_fkey` FOREIGN KEY (`subsectionId`) REFERENCES `subsections`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_floorId_fkey` FOREIGN KEY (`floorId`) REFERENCES `floors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_designationId_fkey` FOREIGN KEY (`designationId`) REFERENCES `designations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_employmentTypeId_fkey` FOREIGN KEY (`employmentTypeId`) REFERENCES `employment_types`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_reportingManagerId_fkey` FOREIGN KEY (`reportingManagerId`) REFERENCES `reporting_managers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_registrations` ADD CONSTRAINT `employee_registrations_approvedEmployeeId_fkey` FOREIGN KEY (`approvedEmployeeId`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_statusCode_fkey` FOREIGN KEY (`statusCode`) REFERENCES `employee_statuses`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_sectionId_fkey` FOREIGN KEY (`sectionId`) REFERENCES `employee_sections`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_subsectionId_fkey` FOREIGN KEY (`subsectionId`) REFERENCES `subsections`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_floorId_fkey` FOREIGN KEY (`floorId`) REFERENCES `floors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_designationId_fkey` FOREIGN KEY (`designationId`) REFERENCES `designations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_employmentTypeId_fkey` FOREIGN KEY (`employmentTypeId`) REFERENCES `employment_types`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_reportingManagerId_fkey` FOREIGN KEY (`reportingManagerId`) REFERENCES `reporting_managers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_photos` ADD CONSTRAINT `employee_photos_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_photos` ADD CONSTRAINT `employee_photos_uploadedById_fkey` FOREIGN KEY (`uploadedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_qr_tokens` ADD CONSTRAINT `employee_qr_tokens_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_qr_tokens` ADD CONSTRAINT `employee_qr_tokens_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_documents` ADD CONSTRAINT `employee_documents_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_documents` ADD CONSTRAINT `employee_documents_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `document_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_documents` ADD CONSTRAINT `employee_documents_uploadedById_fkey` FOREIGN KEY (`uploadedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_documents` ADD CONSTRAINT `employee_documents_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_activity_logs` ADD CONSTRAINT `employee_activity_logs_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_activity_logs` ADD CONSTRAINT `employee_activity_logs_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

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

-- AddForeignKey
ALTER TABLE `document_verification_history` ADD CONSTRAINT `document_verification_history_documentId_fkey` FOREIGN KEY (`documentId`) REFERENCES `employee_documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_verification_history` ADD CONSTRAINT `document_verification_history_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_leaveTypeId_fkey` FOREIGN KEY (`leaveTypeId`) REFERENCES `leave_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_approvedById_fkey` FOREIGN KEY (`approvedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leave_balances` ADD CONSTRAINT `leave_balances_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leave_balances` ADD CONSTRAINT `leave_balances_leaveTypeId_fkey` FOREIGN KEY (`leaveTypeId`) REFERENCES `leave_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_pf_details` ADD CONSTRAINT `employee_pf_details_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_pf_details` ADD CONSTRAINT `employee_pf_details_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_esi_details` ADD CONSTRAINT `employee_esi_details_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_esi_details` ADD CONSTRAINT `employee_esi_details_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_bank_details` ADD CONSTRAINT `employee_bank_details_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_bank_details` ADD CONSTRAINT `employee_bank_details_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `job_applications` ADD CONSTRAINT `job_applications_preferredLocationId_fkey` FOREIGN KEY (`preferredLocationId`) REFERENCES `locations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `job_applications` ADD CONSTRAINT `job_applications_convertedEmployeeId_fkey` FOREIGN KEY (`convertedEmployeeId`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `job_applications` ADD CONSTRAINT `job_applications_convertedById_fkey` FOREIGN KEY (`convertedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `salary_components` ADD CONSTRAINT `salary_components_structureId_fkey` FOREIGN KEY (`structureId`) REFERENCES `salary_structures`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payroll_runs` ADD CONSTRAINT `payroll_runs_processedById_fkey` FOREIGN KEY (`processedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payroll_runs` ADD CONSTRAINT `payroll_runs_approvedById_fkey` FOREIGN KEY (`approvedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payslips` ADD CONSTRAINT `payslips_payrollRunId_fkey` FOREIGN KEY (`payrollRunId`) REFERENCES `payroll_runs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payslips` ADD CONSTRAINT `payslips_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payslips` ADD CONSTRAINT `payslips_structureId_fkey` FOREIGN KEY (`structureId`) REFERENCES `salary_structures`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `assets` ADD CONSTRAINT `assets_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `assets` ADD CONSTRAINT `assets_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

