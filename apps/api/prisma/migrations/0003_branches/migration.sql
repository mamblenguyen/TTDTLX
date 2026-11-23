-- AlterTable
ALTER TABLE `bank_transactions` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `classes` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `exam_results` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `exam_sessions` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `finance_entries` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `obligations` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `payments` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `rental_vehicles` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `revenue_entries` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `sessions` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `staff` ADD COLUMN `branch_ids` JSON NULL;

-- AlterTable
ALTER TABLE `students` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `note` TEXT NULL;

-- AlterTable
ALTER TABLE `vehicles` ADD COLUMN `branch_id` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `branches` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(30) NOT NULL,
    `name` VARCHAR(190) NOT NULL,
    `address` VARCHAR(500) NULL,
    `phone` VARCHAR(30) NULL,
    `email` VARCHAR(190) NULL,
    `manager_id` INTEGER NULL,
    `founded_date` DATE NULL,
    `license_no` VARCHAR(100) NULL,
    `tax_code` VARCHAR(50) NULL,
    `note` TEXT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'hoat_dong',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `branches_code_key`(`code`),
    UNIQUE INDEX `branches_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `bank_transactions_branch_id_idx` ON `bank_transactions`(`branch_id`);

-- CreateIndex
CREATE INDEX `classes_branch_id_idx` ON `classes`(`branch_id`);

-- CreateIndex
CREATE INDEX `exam_results_branch_id_idx` ON `exam_results`(`branch_id`);

-- CreateIndex
CREATE INDEX `exam_sessions_branch_id_idx` ON `exam_sessions`(`branch_id`);

-- CreateIndex
CREATE INDEX `finance_entries_branch_id_idx` ON `finance_entries`(`branch_id`);

-- CreateIndex
CREATE INDEX `obligations_branch_id_idx` ON `obligations`(`branch_id`);

-- CreateIndex
CREATE INDEX `payments_branch_id_idx` ON `payments`(`branch_id`);

-- CreateIndex
CREATE INDEX `rental_vehicles_branch_id_idx` ON `rental_vehicles`(`branch_id`);

-- CreateIndex
CREATE INDEX `revenue_entries_branch_id_idx` ON `revenue_entries`(`branch_id`);

-- CreateIndex
CREATE INDEX `sessions_branch_id_idx` ON `sessions`(`branch_id`);

-- CreateIndex
CREATE INDEX `students_branch_id_idx` ON `students`(`branch_id`);

-- CreateIndex
CREATE INDEX `vehicles_branch_id_idx` ON `vehicles`(`branch_id`);

