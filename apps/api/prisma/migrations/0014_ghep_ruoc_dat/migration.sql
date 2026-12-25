-- CreateTable
CREATE TABLE `pickup_points` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(20) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `address` VARCHAR(300) NOT NULL DEFAULT '',
    `area` VARCHAR(120) NOT NULL DEFAULT '',
    `lat` DOUBLE NOT NULL,
    `lng` DOUBLE NOT NULL,
    `note` VARCHAR(300) NOT NULL DEFAULT '',
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `pickup_points_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `dat_rides` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `student_id` INTEGER NOT NULL,
    `status` VARCHAR(12) NOT NULL DEFAULT 'cho',
    `lat` DOUBLE NULL,
    `lng` DOUBLE NULL,
    `vi_tri` VARCHAR(200) NOT NULL DEFAULT '',
    `ngay` DATE NULL,
    `khung` VARCHAR(8) NOT NULL DEFAULT '',
    `ghi_chu` VARCHAR(500) NOT NULL DEFAULT '',
    `session_id` INTEGER NULL,
    `point_id` INTEGER NULL,
    `gio_don` VARCHAR(5) NOT NULL DEFAULT '',
    `khoang_cach_km` DOUBLE NULL,
    `nguon` VARCHAR(16) NOT NULL DEFAULT 'zalo',
    `tra_loi` VARCHAR(16) NOT NULL DEFAULT '',
    `tra_loi_luc` DATETIME(3) NULL,
    `tra_loi_ghi_chu` VARCHAR(300) NOT NULL DEFAULT '',
    `xep_luc` DATETIME(3) NULL,
    `xep_boi` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `dat_rides_student_id_status_idx`(`student_id`, `status`),
    INDEX `dat_rides_status_created_at_idx`(`status`, `created_at`),
    INDEX `dat_rides_session_id_idx`(`session_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `dat_rides` ADD CONSTRAINT `dat_rides_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dat_rides` ADD CONSTRAINT `dat_rides_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dat_rides` ADD CONSTRAINT `dat_rides_point_id_fkey` FOREIGN KEY (`point_id`) REFERENCES `pickup_points`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

