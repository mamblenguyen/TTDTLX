-- AlterTable: nhật ký ghi chi tiết thay đổi (cũ → mới) và thiết bị thao tác
ALTER TABLE `audit_logs` ADD COLUMN `user_agent` VARCHAR(255) NULL, ADD COLUMN `details` JSON NULL;
