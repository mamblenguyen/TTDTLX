-- CreateTable: chống xử lý trùng cho API n8n gọi vào (request_id)
CREATE TABLE `n8n_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `request_id` VARCHAR(100) NOT NULL,
    `endpoint` VARCHAR(40) NOT NULL,
    `status` INTEGER NOT NULL DEFAULT 0,
    `response` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `n8n_requests_request_id_key`(`request_id`),
    INDEX `n8n_requests_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: việc nhắn n8n đã báo đã gửi (API 2)
CREATE TABLE `n8n_jobs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `job_code` VARCHAR(120) NOT NULL,
    `student_id` INTEGER NOT NULL DEFAULT 0,
    `kind` VARCHAR(40) NOT NULL,
    `channel` VARCHAR(12) NOT NULL,
    `ok` BOOLEAN NOT NULL DEFAULT false,
    `error` VARCHAR(300) NOT NULL DEFAULT '',
    `sent_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `n8n_jobs_job_code_key`(`job_code`),
    INDEX `n8n_jobs_student_id_kind_idx`(`student_id`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
