-- CreateTable: học viên tự hủy / tự đổi buổi qua Zalo (đếm lượt, chống trùng, thống kê)
CREATE TABLE `student_self_actions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `student_id` INTEGER NOT NULL,
    `action` VARCHAR(8) NOT NULL,
    `ma_buoi` VARCHAR(60) NOT NULL,
    `loai` VARCHAR(20) NOT NULL,
    `buoi_date` DATE NOT NULL,
    `buoi_start` VARCHAR(5) NOT NULL,
    `reason` VARCHAR(300) NOT NULL DEFAULT '',
    `request_id` VARCHAR(100) NOT NULL DEFAULT '',
    `source` VARCHAR(20) NOT NULL DEFAULT 'zalo',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `student_self_actions_student_id_ma_buoi_action_key`(`student_id`, `ma_buoi`, `action`),
    INDEX `student_self_actions_student_id_action_idx`(`student_id`, `action`),
    INDEX `student_self_actions_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
