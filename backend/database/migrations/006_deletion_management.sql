-- Deletion management: richer audit rows and delete permissions for Admin / HR.
-- Additive only; safe on existing data.

ALTER TABLE `audit_logs`
    ADD COLUMN `actorRole` VARCHAR(60) NULL,
    ADD COLUMN `result` VARCHAR(20) NULL,
    ADD COLUMN `referenceId` VARCHAR(40) NULL,
    ADD COLUMN `employeeCode` VARCHAR(40) NULL;

CREATE INDEX `audit_logs_referenceId_idx` ON `audit_logs`(`referenceId`);

-- Super Admin always holds every grant. Admin (HR_ADMIN) and HR (HR_EXECUTIVE)
-- receive the delete actions by default; administrators can still remove them
-- per role or per user afterwards.
INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT r.`id`, g.`grant`
FROM `roles` r
JOIN (
    SELECT 'employee_profile:delete' AS `grant`
    UNION ALL SELECT 'employee_documents:delete'
    UNION ALL SELECT 'pending_registrations:delete'
    UNION ALL SELECT 'departments:delete'
) g
WHERE r.`code` IN ('HR_ADMIN', 'HR_EXECUTIVE');

-- Department/master deletion now has its own action. Anyone who could manage
-- masters before keeps the ability to delete them.
INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT `roleId`, 'departments:delete' FROM `role_module_access` WHERE `grant` = 'departments:manage';
INSERT IGNORE INTO `team_module_access` (`teamId`, `grant`)
SELECT `teamId`, 'departments:delete' FROM `team_module_access` WHERE `grant` = 'departments:manage';
INSERT IGNORE INTO `user_module_access` (`userId`, `grant`, `effect`)
SELECT `userId`, 'departments:delete', 'GRANT' FROM `user_module_access` WHERE `grant` = 'departments:manage' AND `effect` = 'GRANT';
