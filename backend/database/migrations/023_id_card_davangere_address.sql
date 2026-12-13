-- Update ID card return address and contact phone to the Davangere store/office.
INSERT INTO `system_settings` (`key`, `value`, `group`, `dataType`, `updatedAt`)
VALUES
  ('id_card_return_address', CONCAT('Medical College Rd, MCC B Block,', CHAR(10 USING utf8mb4), 'Kuvempu Nagar, Davangere,', CHAR(10 USING utf8mb4), 'Karnataka 577004'), 'id_card', 'string', CURRENT_TIMESTAMP(3)),
  ('id_card_return_phone', '+91 90715 55508', 'id_card', 'string', CURRENT_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE
  `value` = VALUES(`value`),
  `updatedAt` = CURRENT_TIMESTAMP(3);

UPDATE `system_settings`
SET `value` = 'Medical College Rd, MCC B Block, Kuvempu Nagar, Davangere, Karnataka 577004',
    `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `key` = 'company_address'
  AND (`value` IS NULL OR `value` = '' OR `value` LIKE '%Hubballi%' OR `value` LIKE '%Parekh%');

UPDATE `system_settings`
SET `value` = '+91 90715 55508',
    `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `key` = 'company_phone'
  AND (`value` IS NULL OR `value` = '' OR `value` LIKE '%00000%' OR `value` LIKE '%9900025508%');
