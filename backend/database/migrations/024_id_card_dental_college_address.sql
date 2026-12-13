-- Ensure ID card return address and company address use Dental College Rd (even if 023 already ran).
UPDATE `system_settings`
SET `value` = CONCAT('Dental College Rd, MCC B Block,', CHAR(10 USING utf8mb4), 'Kuvempu Nagar, Davangere,', CHAR(10 USING utf8mb4), 'Karnataka 577004'),
    `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `key` = 'id_card_return_address'
  AND (`value` LIKE '%Medical College%' OR `value` LIKE '%Dental  College%');

UPDATE `system_settings`
SET `value` = 'Dental College Rd, MCC B Block, Kuvempu Nagar, Davangere, Karnataka 577004',
    `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `key` = 'company_address'
  AND (`value` LIKE '%Medical College%' OR `value` LIKE '%Dental  College%');
