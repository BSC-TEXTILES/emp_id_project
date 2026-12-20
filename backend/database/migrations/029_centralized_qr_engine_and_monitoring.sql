-- 029: Centralized Single-QR Engine & Complete Monitoring Metadata
--
-- Ensures every scan across every module (ID Card, Security Guard, Entry/Exit,
-- Attendance, Verification, Directory, Movement Tracking, Audit History) uses the
-- same employee QR identity and logs module, purpose, session, and failure reason.
-- Additive only: preserves all existing data.

ALTER TABLE `attendance_scans` ADD COLUMN `module` VARCHAR(40) NOT NULL DEFAULT 'ATTENDANCE';
ALTER TABLE `attendance_scans` ADD COLUMN `purpose` VARCHAR(60) NOT NULL DEFAULT 'ATTENDANCE_SCAN';
ALTER TABLE `attendance_scans` ADD COLUMN `failureReason` VARCHAR(255) NULL;

CREATE INDEX `attendance_scans_module_date_idx` ON `attendance_scans`(`module`, `scanDate`);
CREATE INDEX `attendance_scans_verification_date_idx` ON `attendance_scans`(`verificationStatus`, `scanDate`);
CREATE INDEX `attendance_scans_user_module_idx` ON `attendance_scans`(`scannedById`, `module`, `scanDate`);

ALTER TABLE `entry_exit_transactions` ADD COLUMN `module` VARCHAR(40) NOT NULL DEFAULT 'SECURITY_GUARD';
ALTER TABLE `entry_exit_transactions` ADD COLUMN `purpose` VARCHAR(60) NOT NULL DEFAULT 'GATE_MOVEMENT';
CREATE INDEX `entry_exit_module_date_idx` ON `entry_exit_transactions`(`module`, `transactionDate`);
