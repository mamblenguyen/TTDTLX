-- AlterTable: báo cáo chạy DAT – giờ chạy ban đêm do giáo viên nhập (NULL = tính theo giờ của buổi)
ALTER TABLE `attendance` ADD COLUMN `night_hours` DECIMAL(8, 2) NULL;
