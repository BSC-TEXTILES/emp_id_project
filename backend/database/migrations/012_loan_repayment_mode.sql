-- 012: payment mode for loan repayments (cash, bank transfer, salary deduction...).
-- Additive and idempotent: re-running this file never fails and never drops data.
SET @payment_mode_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'loan_repayments' AND COLUMN_NAME = 'paymentMode'
);
SET @payment_mode_ddl := IF(
  @payment_mode_exists = 0,
  'ALTER TABLE `loan_repayments` ADD COLUMN `paymentMode` VARCHAR(20) NULL',
  'DO 0'
);
PREPARE add_loan_payment_mode FROM @payment_mode_ddl;
EXECUTE add_loan_payment_mode;
DEALLOCATE PREPARE add_loan_payment_mode;
