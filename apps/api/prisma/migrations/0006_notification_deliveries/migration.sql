-- CreateTable
CREATE TABLE `notification_deliveries` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `notification_id` INTEGER NOT NULL DEFAULT 0,
    `recipient_role` VARCHAR(30) NOT NULL,
    `recipient_id` INTEGER NOT NULL,
    `notification_type` VARCHAR(50) NOT NULL,
    `channel` VARCHAR(20) NOT NULL,
    `status` VARCHAR(30) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `message` TEXT NULL,
    `source_key` VARCHAR(191) NULL,
    `error` VARCHAR(500) NULL,
    `device_count` INTEGER NOT NULL DEFAULT 0,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `notif_delivery_recipient_idx`(`recipient_role`, `recipient_id`, `created_at`),
    INDEX `notif_delivery_status_idx`(`status`, `created_at`),
    INDEX `notif_delivery_notification_idx`(`notification_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

