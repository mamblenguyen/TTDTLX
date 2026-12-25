-- Điểm đến (tỉnh) của buổi DAT và tỉnh của điểm đón: ghép rước DAT chỉ ghép cùng tỉnh
ALTER TABLE `sessions` ADD COLUMN `destination` VARCHAR(100) NULL;

ALTER TABLE `pickup_points` ADD COLUMN `province` VARCHAR(100) NOT NULL DEFAULT '';
