-- Ghép rước học viên tỉnh, đợt 2-3 (27/12/2026):
-- chieu: 'di' = đón lên trung tâm, 've' = chở về tỉnh sau buổi học (mỗi chặng một yêu cầu, ghép / gỡ riêng).
-- ma_moi: yêu cầu tạo sau bản này dùng ma_viec có hậu tố chặng (-di- / -ve-); yêu cầu cũ (0) giữ ma_viec cũ để n8n không gửi lặp.
-- meta: học viên đã nhận / xin đổi / tự đi, tự về / về hôm sau / đã hỏi về hôm sau / chuyến bị hủy cần ghép lại.
-- ride: ảnh chụp chuyến lúc ghép (buổi DAT, ngày, giờ, thầy, xe, giờ đón…) để phát hiện buổi DAT / buổi học bị hủy, đổi và báo đúng.
ALTER TABLE `pickup_requests` ADD COLUMN `chieu` VARCHAR(3) NOT NULL DEFAULT 'di';
ALTER TABLE `pickup_requests` ADD COLUMN `ma_moi` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `pickup_requests` ALTER COLUMN `ma_moi` SET DEFAULT true;
ALTER TABLE `pickup_requests` ADD COLUMN `ride` JSON NULL;
-- meta: trạng thái phụ {daNhan, xinDoi, tuLo, veHomSau, hoiVeSauAt, canGhepLai, ...}
ALTER TABLE `pickup_requests` ADD COLUMN `meta` JSON NULL;
ALTER TABLE `pickup_requests` ADD UNIQUE INDEX `pickup_requests_student_id_kind_source_id_chieu_key`(`student_id`, `kind`, `source_id`, `chieu`);
ALTER TABLE `pickup_requests` DROP INDEX `pickup_requests_student_id_kind_source_id_key`;
