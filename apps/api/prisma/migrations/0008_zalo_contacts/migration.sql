-- CreateTable: người dùng Zalo đã tương tác với OA (để gửi tin tư vấn tự soạn theo user_id)
CREATE TABLE `zalo_contacts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` VARCHAR(64) NOT NULL,
    `student_id` INTEGER NOT NULL DEFAULT 0,
    `last_interact_at` DATETIME(3) NULL,
    `last_text` VARCHAR(500) NULL,
    `following` BOOLEAN NOT NULL DEFAULT true,
    `linked_by` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `zalo_contacts_user_id_key`(`user_id`),
    INDEX `zalo_contacts_student_id_idx`(`student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
