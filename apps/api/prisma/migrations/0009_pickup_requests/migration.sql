-- AlterTable: tỉnh của học viên ở xa (có giá trị = cần rước khi tập sân thô / cảm ứng / thi)
ALTER TABLE `students` ADD COLUMN `province` VARCHAR(100) NULL;

-- CreateTable: yêu cầu rước học viên ở tỉnh, ghép vào buổi DAT có sẵn
CREATE TABLE `pickup_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `student_id` INTEGER NOT NULL,
    `kind` VARCHAR(12) NOT NULL,
    `source_id` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `label` VARCHAR(160) NOT NULL,
    `dat_session_id` INTEGER NULL,
    `extra_minutes` INTEGER NOT NULL DEFAULT 0,
    `address` VARCHAR(500) NULL,
    `note` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `pickup_requests_student_id_kind_source_id_key`(`student_id`, `kind`, `source_id`),
    INDEX `pickup_requests_date_idx`(`date`),
    INDEX `pickup_requests_dat_session_id_idx`(`dat_session_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `pickup_requests` ADD CONSTRAINT `pickup_requests_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `pickup_requests` ADD CONSTRAINT `pickup_requests_dat_session_id_fkey` FOREIGN KEY (`dat_session_id`) REFERENCES `sessions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
