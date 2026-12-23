-- CreateTable: tin xác nhận đăng ký / đổi / hủy buổi học gửi ngay cho n8n
CREATE TABLE `xac_nhan_lich` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ma_viec` VARCHAR(120) NOT NULL,
    `student_id` INTEGER NOT NULL,
    `su_kien` VARCHAR(12) NOT NULL,
    `nguon` VARCHAR(12) NOT NULL,
    `moi_key` VARCHAR(20) NOT NULL DEFAULT '',
    `cu_key` VARCHAR(20) NOT NULL DEFAULT '',
    `payload` JSON NOT NULL,
    `status` VARCHAR(12) NOT NULL DEFAULT 'cho',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `next_at` DATETIME(3) NULL,
    `last_error` VARCHAR(200) NOT NULL DEFAULT '',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `xac_nhan_lich_ma_viec_key`(`ma_viec`),
    INDEX `xac_nhan_lich_student_id_created_at_idx`(`student_id`, `created_at`),
    INDEX `xac_nhan_lich_status_next_at_idx`(`status`, `next_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
