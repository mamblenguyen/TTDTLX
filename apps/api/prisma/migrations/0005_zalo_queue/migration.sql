-- AlterTable: kênh nhận tin của học viên (auto = tự xác định theo thiết bị đã cài app | zalo | app)
ALTER TABLE `students` ADD COLUMN `contact_channel` VARCHAR(10) NOT NULL DEFAULT 'auto';

-- CreateTable: hàng đợi "Cần báo Zalo" – người sắp lịch báo tay cho khách không dùng app
CREATE TABLE `zalo_tasks` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `student_id` INTEGER NOT NULL,
    `owner_id` INTEGER NOT NULL DEFAULT 0,
    `branch_id` INTEGER NOT NULL DEFAULT 0,
    `reason` VARCHAR(20) NOT NULL,
    `items` JSON NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'pending',
    `done_by` INTEGER NOT NULL DEFAULT 0,
    `done_at` DATETIME(3) NULL,
    `note` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `zalo_tasks_status_created_at_idx`(`status`, `created_at`),
    INDEX `zalo_tasks_student_id_status_idx`(`student_id`, `status`),
    INDEX `zalo_tasks_owner_id_status_idx`(`owner_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
