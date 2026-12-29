-- Tỉnh nơi ở (chỉ có giá trị khi nhân viên đã chọn / xác nhận) và vị trí đón do học viên báo
ALTER TABLE `students`
  ADD COLUMN `home_province` VARCHAR(100) NULL,
  ADD COLUMN `pickup_spot` VARCHAR(500) NULL,
  ADD COLUMN `pickup_lat` DOUBLE NULL,
  ADD COLUMN `pickup_lng` DOUBLE NULL,
  ADD COLUMN `pickup_spot_at` DATETIME(3) NULL;

-- Nguồn của điểm đến buổi DAT: 'tay' = nhân viên chọn; 'auto:<mã học viên>' = tự gán theo học viên đó; trống = chưa gán
ALTER TABLE `sessions` ADD COLUMN `destination_src` VARCHAR(20) NULL;
