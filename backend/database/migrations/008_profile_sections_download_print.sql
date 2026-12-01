-- Section-level profile access and separate Download / Print actions.
-- Nobody loses access: each new grant is given wherever the grant that used to
-- imply it is held (role, team and individual GRANT rows). Administrators can
-- then remove sections per role or per user. Additive only.

-- String literals take the connection collation, which can differ from the
-- utf8mb4_unicode_ci tables, so the joins below pin the collation explicitly.
CREATE TEMPORARY TABLE `_grant_map` AS
    SELECT 'employee_profile:view' AS `from`, 'profile_personal:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_personal:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_photo:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_photo:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_contact:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_contact:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_address:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_address:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_family:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_family:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_employment:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_employment:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_department:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_department:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_salary:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_salary:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_documents:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_documents:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_qr:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_qr:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_history:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_history:edit' AS `to`
    UNION ALL SELECT 'employee_profile:view' AS `from`, 'profile_additional:view' AS `to`
    UNION ALL SELECT 'employee_profile:edit' AS `from`, 'profile_additional:edit' AS `to`
    UNION ALL SELECT 'employee_documents:view' AS `from`, 'employee_documents:download' AS `to`
    UNION ALL SELECT 'qr_cards:view' AS `from`, 'qr_cards:print' AS `to`;

INSERT IGNORE INTO `role_module_access` (`roleId`, `grant`)
SELECT a.`roleId`, m.`to` FROM `role_module_access` a JOIN `_grant_map` m ON m.`from` COLLATE utf8mb4_unicode_ci = a.`grant`;

INSERT IGNORE INTO `team_module_access` (`teamId`, `grant`)
SELECT a.`teamId`, m.`to` FROM `team_module_access` a JOIN `_grant_map` m ON m.`from` COLLATE utf8mb4_unicode_ci = a.`grant`;

INSERT IGNORE INTO `user_module_access` (`userId`, `grant`, `effect`)
SELECT a.`userId`, m.`to`, 'GRANT' FROM `user_module_access` a JOIN `_grant_map` m ON m.`from` COLLATE utf8mb4_unicode_ci = a.`grant` WHERE a.`effect` = 'GRANT';

DROP TEMPORARY TABLE `_grant_map`;
