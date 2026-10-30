-- CreateTable
CREATE TABLE `accounts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `username` VARCHAR(100) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` VARCHAR(30) NOT NULL,
    `entity_id` INTEGER NOT NULL DEFAULT 0,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `failed_attempts` INTEGER NOT NULL DEFAULT 0,
    `locked_until` DATETIME(3) NULL,
    `last_login` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `accounts_username_key`(`username`),
    INDEX `accounts_role_entity_id_idx`(`role`, `entity_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `staff` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `wp_post_id` INTEGER NULL,
    `full_name` VARCHAR(255) NOT NULL,
    `role` VARCHAR(30) NOT NULL DEFAULT 'giao_vien',
    `staff_code` VARCHAR(50) NULL,
    `phone` VARCHAR(30) NULL,
    `email` VARCHAR(190) NULL,
    `teacher_type` VARCHAR(30) NULL,
    `license_classes` VARCHAR(100) NULL,
    `specialty` VARCHAR(255) NULL,
    `job_title` VARCHAR(150) NULL,
    `department` VARCHAR(150) NULL,
    `permit_no` VARCHAR(60) NULL,
    `permit_expiry` DATE NULL,
    `work_status` VARCHAR(40) NOT NULL DEFAULT 'Đang làm việc',
    `employment_start` DATE NULL,
    `employment_end` DATE NULL,
    `super_admin` BOOLEAN NOT NULL DEFAULT false,
    `module_permissions` JSON NULL,
    `avatar_file_id` INTEGER NULL,
    `data` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `staff_wp_post_id_key`(`wp_post_id`),
    UNIQUE INDEX `staff_staff_code_key`(`staff_code`),
    INDEX `staff_role_idx`(`role`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `courses` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `wp_post_id` INTEGER NULL,
    `title` VARCHAR(255) NOT NULL,
    `license_class` VARCHAR(20) NOT NULL,
    `price` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `sale_price` DECIMAL(15, 2) NULL,
    `hours_theory` DECIMAL(8, 2) NOT NULL DEFAULT 0,
    `hours_practice` DECIMAL(8, 2) NOT NULL DEFAULT 0,
    `hours_simulation` DECIMAL(8, 2) NOT NULL DEFAULT 0,
    `km_practice` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `status` VARCHAR(20) NOT NULL DEFAULT 'publish',
    `featured` BOOLEAN NOT NULL DEFAULT false,
    `curriculum` JSON NULL,
    `document_requirements` JSON NULL,
    `data` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `courses_wp_post_id_key`(`wp_post_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `classes` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `wp_post_id` INTEGER NULL,
    `name` VARCHAR(255) NOT NULL,
    `license_class` VARCHAR(20) NULL,
    `course_id` INTEGER NULL,
    `theory_teacher_id` INTEGER NULL,
    `practice_teacher_id` INTEGER NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Đang mở',
    `capacity` INTEGER NOT NULL DEFAULT 0,
    `start_date` DATE NULL,
    `end_date` DATE NULL,
    `location` VARCHAR(1000) NULL,
    `data` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `classes_wp_post_id_key`(`wp_post_id`),
    INDEX `classes_course_id_idx`(`course_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `class_teachers` (
    `class_id` INTEGER NOT NULL,
    `staff_id` INTEGER NOT NULL,
    `kind` VARCHAR(2) NOT NULL,

    PRIMARY KEY (`class_id`, `staff_id`, `kind`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `students` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `wp_post_id` INTEGER NULL,
    `full_name` VARCHAR(255) NOT NULL,
    `profile_code` VARCHAR(100) NULL,
    `class_id` INTEGER NULL,
    `course_id` INTEGER NULL,
    `license_class` VARCHAR(20) NULL,
    `current_license` VARCHAR(20) NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Mới tiếp nhận',
    `owner_id` INTEGER NULL,
    `phone` VARCHAR(30) NULL,
    `email` VARCHAR(190) NULL,
    `address` VARCHAR(500) NULL,
    `dob` DATE NULL,
    `gender` VARCHAR(10) NULL,
    `cccd` VARCHAR(12) NULL,
    `cccd_issued_at` DATE NULL,
    `cccd_issued_place` VARCHAR(255) NULL,
    `intake_date` DATE NULL,
    `class_joined_at` DATE NULL,
    `tuition_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `fee_schedule` JSON NULL,
    `extra_fees` JSON NULL,
    `online_hours` DECIMAL(8, 2) NOT NULL DEFAULT 0,
    `curriculum_snapshot` JSON NULL,
    `emergency_name` VARCHAR(150) NULL,
    `emergency_phone` VARCHAR(30) NULL,
    `photo_file_id` INTEGER NULL,
    `data` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `students_wp_post_id_key`(`wp_post_id`),
    UNIQUE INDEX `students_profile_code_key`(`profile_code`),
    INDEX `students_class_id_idx`(`class_id`),
    INDEX `students_owner_id_idx`(`owner_id`),
    INDEX `students_status_idx`(`status`),
    INDEX `students_full_name_idx`(`full_name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vehicles` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `wp_post_id` INTEGER NULL,
    `plate_number` VARCHAR(30) NOT NULL,
    `name` VARCHAR(150) NULL,
    `vehicle_type` VARCHAR(60) NULL,
    `license_class` VARCHAR(40) NULL,
    `inspection_expiry` DATE NULL,
    `insurance_expiry` DATE NULL,
    `permit_expiry` DATE NULL,
    `data` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `vehicles_wp_post_id_key`(`wp_post_id`),
    UNIQUE INDEX `vehicles_plate_number_key`(`plate_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `wp_post_id` INTEGER NULL,
    `class_id` INTEGER NULL,
    `teacher_id` INTEGER NULL,
    `vehicle_id` INTEGER NULL,
    `student_id` INTEGER NULL,
    `date` DATE NOT NULL,
    `start_time` VARCHAR(5) NOT NULL,
    `end_time` VARCHAR(5) NOT NULL,
    `type` VARCHAR(30) NOT NULL,
    `category` VARCHAR(40) NULL,
    `content` VARCHAR(1000) NULL,
    `location` VARCHAR(1000) NULL,
    `room` VARCHAR(100) NULL,
    `km` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `allocation_mode` VARCHAR(20) NULL,
    `request_id` INTEGER NULL,
    `completed` BOOLEAN NOT NULL DEFAULT false,
    `history` JSON NULL,
    `data` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sessions_wp_post_id_key`(`wp_post_id`),
    INDEX `sessions_date_idx`(`date`),
    INDEX `sessions_teacher_id_date_idx`(`teacher_id`, `date`),
    INDEX `sessions_vehicle_id_date_idx`(`vehicle_id`, `date`),
    INDEX `sessions_class_id_date_idx`(`class_id`, `date`),
    INDEX `sessions_student_id_date_idx`(`student_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `session_participants` (
    `session_id` INTEGER NOT NULL,
    `student_id` INTEGER NOT NULL,
    `kind` VARCHAR(12) NOT NULL DEFAULT 'participant',

    INDEX `session_participants_student_id_idx`(`student_id`),
    PRIMARY KEY (`session_id`, `student_id`, `kind`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attendance` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `session_id` INTEGER NOT NULL,
    `student_id` INTEGER NOT NULL,
    `attendance_status` VARCHAR(20) NOT NULL,
    `hours` DECIMAL(8, 2) NOT NULL DEFAULT 0,
    `distance_km` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `result` VARCHAR(30) NULL,
    `note` TEXT NULL,
    `checkin_ip` VARCHAR(45) NULL,
    `device_hash` VARCHAR(64) NULL,
    `checked_at` DATETIME(3) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `attendance_session_id_device_hash_idx`(`session_id`, `device_hash`),
    INDEX `attendance_student_id_attendance_status_idx`(`student_id`, `attendance_status`),
    UNIQUE INDEX `attendance_session_id_student_id_key`(`session_id`, `student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `teacher_slots` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `teacher_id` INTEGER NOT NULL,
    `slot_type` VARCHAR(20) NOT NULL,
    `date_from` DATE NOT NULL,
    `date_to` DATE NOT NULL,
    `time_from` VARCHAR(5) NOT NULL,
    `time_to` VARCHAR(5) NOT NULL,
    `weekdays` VARCHAR(20) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `reason` TEXT NULL,
    `reviewed_by` INTEGER NULL,
    `created_by` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `teacher_slots_teacher_id_date_from_date_to_status_idx`(`teacher_id`, `date_from`, `date_to`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `student_id` INTEGER NOT NULL,
    `request_type` VARCHAR(30) NOT NULL,
    `date_from` DATE NULL,
    `date_to` DATE NULL,
    `reason` TEXT NULL,
    `makeup_session_id` INTEGER NULL,
    `payment_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `attachment_id` INTEGER NULL,
    `status` VARCHAR(30) NOT NULL DEFAULT 'pending',
    `admin_note` TEXT NULL,
    `proposed_data` JSON NULL,
    `operation_token` VARCHAR(32) NULL,
    `handled_by` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `requests_operation_token_key`(`operation_token`),
    INDEX `requests_student_id_status_idx`(`student_id`, `status`),
    INDEX `requests_request_type_status_idx`(`request_type`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `wp_post_id` INTEGER NULL,
    `receipt_code` VARCHAR(100) NOT NULL,
    `student_id` INTEGER NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `paid_date` DATE NULL,
    `collector_id` INTEGER NULL,
    `method` VARCHAR(30) NULL,
    `data` JSON NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payments_wp_post_id_key`(`wp_post_id`),
    UNIQUE INDEX `payments_receipt_code_key`(`receipt_code`),
    INDEX `payments_student_id_paid_date_idx`(`student_id`, `paid_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_sessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `wp_post_id` INTEGER NULL,
    `exam_date` DATE NULL,
    `location` VARCHAR(255) NULL,
    `data` JSON NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `exam_sessions_wp_post_id_key`(`wp_post_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_results` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `wp_post_id` INTEGER NULL,
    `exam_session_id` INTEGER NOT NULL,
    `student_id` INTEGER NOT NULL,
    `overall_result` VARCHAR(20) NULL,
    `attempt_no` INTEGER NOT NULL DEFAULT 1,
    `data` JSON NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `exam_results_wp_post_id_key`(`wp_post_id`),
    INDEX `exam_results_exam_session_id_student_id_idx`(`exam_session_id`, `student_id`),
    INDEX `exam_results_exam_session_id_student_id_attempt_no_idx`(`exam_session_id`, `student_id`, `attempt_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `account_id` INTEGER NOT NULL DEFAULT 0,
    `actor_name` VARCHAR(255) NULL,
    `action_name` VARCHAR(30) NOT NULL,
    `module_name` VARCHAR(50) NOT NULL,
    `entity_id` INTEGER NOT NULL DEFAULT 0,
    `entity_title` VARCHAR(255) NULL,
    `ip_address` VARCHAR(45) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_created_at_idx`(`created_at`),
    INDEX `audit_logs_account_id_module_name_idx`(`account_id`, `module_name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `contracts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `student_id` INTEGER NOT NULL,
    `contract_no` VARCHAR(100) NOT NULL,
    `signed_date` DATE NULL,
    `tuition_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `status` VARCHAR(30) NOT NULL DEFAULT 'draft',
    `signature_data` JSON NULL,
    `private_file_id` INTEGER NOT NULL DEFAULT 0,
    `attachment_id` INTEGER NOT NULL DEFAULT 0,
    `terms` LONGTEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `contracts_student_id_idx`(`student_id`),
    UNIQUE INDEX `contracts_contract_no_key`(`contract_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `documents` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `owner_type` VARCHAR(30) NOT NULL,
    `owner_id` INTEGER NOT NULL,
    `document_type` VARCHAR(80) NOT NULL,
    `document_no` VARCHAR(100) NULL,
    `issue_date` DATE NULL,
    `expiry_date` DATE NULL,
    `issuer` VARCHAR(255) NULL,
    `attachment_id` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(30) NOT NULL DEFAULT 'valid',
    `private_file_id` INTEGER NOT NULL DEFAULT 0,
    `supersedes_id` INTEGER NOT NULL DEFAULT 0,
    `reviewed_by` INTEGER NOT NULL DEFAULT 0,
    `reviewed_at` DATETIME(3) NULL,
    `review_note` TEXT NULL,
    `note` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `documents_owner_type_owner_id_idx`(`owner_type`, `owner_id`),
    INDEX `documents_expiry_date_idx`(`expiry_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `recipient_role` VARCHAR(30) NOT NULL DEFAULT 'admin',
    `recipient_id` INTEGER NOT NULL DEFAULT 0,
    `notification_type` VARCHAR(50) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `message` TEXT NULL,
    `source_key` VARCHAR(191) NULL,
    `is_read` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notifications_recipient_role_recipient_id_is_read_idx`(`recipient_role`, `recipient_id`, `is_read`),
    UNIQUE INDEX `notifications_source_key_key`(`source_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vehicle_costs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vehicle_id` INTEGER NOT NULL,
    `cost_type` VARCHAR(40) NOT NULL,
    `cost_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `odometer` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `quantity` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `note` TEXT NULL,
    `attachment_id` INTEGER NOT NULL DEFAULT 0,
    `created_by` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `status` VARCHAR(20) NOT NULL DEFAULT 'posted',
    `class_id` INTEGER NOT NULL DEFAULT 0,
    `counterparty` VARCHAR(255) NULL,
    `method` VARCHAR(30) NULL,
    `voucher_no` VARCHAR(100) NULL,
    `private_file_id` INTEGER NOT NULL DEFAULT 0,
    `reviewed_by` INTEGER NOT NULL DEFAULT 0,
    `reviewed_at` DATETIME(3) NULL,
    `reversal_of` INTEGER NULL,
    `source_id` INTEGER NOT NULL DEFAULT 0,
    `operation_token` VARCHAR(32) NULL,

    INDEX `vehicle_costs_vehicle_id_cost_date_idx`(`vehicle_id`, `cost_date`),
    UNIQUE INDEX `vehicle_costs_reversal_of_key`(`reversal_of`),
    UNIQUE INDEX `vehicle_costs_operation_token_key`(`operation_token`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `feedback` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `student_id` INTEGER NOT NULL,
    `session_id` INTEGER NOT NULL DEFAULT 0,
    `teacher_id` INTEGER NOT NULL DEFAULT 0,
    `feedback_date` DATE NULL,
    `content` TEXT NOT NULL,
    `completion_status` VARCHAR(30) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `feedback_student_id_feedback_date_idx`(`student_id`, `feedback_date`),
    INDEX `feedback_session_id_idx`(`session_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `maintenance` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vehicle_id` INTEGER NOT NULL,
    `maintenance_type` VARCHAR(100) NOT NULL,
    `due_date` DATE NULL,
    `due_odometer` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `last_date` DATE NULL,
    `status` VARCHAR(30) NOT NULL DEFAULT 'planned',
    `note` TEXT NULL,
    `created_by` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `maintenance_vehicle_id_due_date_status_idx`(`vehicle_id`, `due_date`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `qr_tokens` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `session_id` INTEGER NOT NULL,
    `token_hash` VARCHAR(255) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_by` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `qr_tokens_expires_at_idx`(`expires_at`),
    UNIQUE INDEX `qr_tokens_session_id_key`(`session_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `data_versions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `module_name` VARCHAR(50) NOT NULL,
    `entity_id` INTEGER NOT NULL,
    `action_name` VARCHAR(30) NOT NULL,
    `snapshot` JSON NULL,
    `account_id` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `data_versions_module_name_entity_id_idx`(`module_name`, `entity_id`),
    INDEX `data_versions_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `backups` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `file_name` VARCHAR(255) NOT NULL,
    `file_path` TEXT NOT NULL,
    `file_size` INTEGER NOT NULL DEFAULT 0,
    `checksum` VARCHAR(64) NULL,
    `key_material` VARCHAR(64) NULL,
    `created_by` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `backups_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `finance_entries` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `direction` VARCHAR(10) NOT NULL,
    `category` VARCHAR(100) NOT NULL,
    `entry_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `note` TEXT NULL,
    `operation_token` VARCHAR(32) NOT NULL,
    `reversal_of` INTEGER NULL,
    `source_id` INTEGER NOT NULL DEFAULT 0,
    `obligation_id` INTEGER NOT NULL DEFAULT 0,
    `rental_order_id` INTEGER NOT NULL DEFAULT 0,
    `cash_amount` DECIMAL(15, 2) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'posted',
    `class_id` INTEGER NOT NULL DEFAULT 0,
    `student_id` INTEGER NOT NULL DEFAULT 0,
    `counterparty` VARCHAR(255) NULL,
    `method` VARCHAR(30) NULL,
    `voucher_no` VARCHAR(100) NULL,
    `private_file_id` INTEGER NOT NULL DEFAULT 0,
    `reviewed_by` INTEGER NOT NULL DEFAULT 0,
    `reviewed_at` DATETIME(3) NULL,
    `category_id` INTEGER NOT NULL DEFAULT 0,
    `created_by` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `finance_entries_entry_date_idx`(`entry_date`),
    INDEX `finance_entries_status_entry_date_idx`(`status`, `entry_date`),
    UNIQUE INDEX `finance_entries_operation_token_key`(`operation_token`),
    UNIQUE INDEX `finance_entries_reversal_of_key`(`reversal_of`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `people` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `primary_student_id` INTEGER NOT NULL,
    `cccd` VARCHAR(12) NOT NULL,
    `full_name` VARCHAR(255) NOT NULL,
    `data` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `people_cccd_key`(`cccd`),
    UNIQUE INDEX `people_primary_student_id_key`(`primary_student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `business_operations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `kind` VARCHAR(30) NOT NULL,
    `entity_id` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `payload` JSON NULL,
    `reason` TEXT NOT NULL,
    `attachment_id` INTEGER NOT NULL DEFAULT 0,
    `private_file_id` INTEGER NOT NULL DEFAULT 0,
    `requested_by` INTEGER NOT NULL,
    `reviewed_by` INTEGER NOT NULL DEFAULT 0,
    `review_note` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `reviewed_at` DATETIME(3) NULL,

    INDEX `business_operations_entity_id_kind_status_idx`(`entity_id`, `kind`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `business_tokens` (
    `token` VARCHAR(32) NOT NULL,
    `action_name` VARCHAR(60) NOT NULL,
    `account_id` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`token`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `private_files` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `owner_type` VARCHAR(30) NOT NULL,
    `owner_id` INTEGER NOT NULL,
    `storage_name` VARCHAR(100) NOT NULL,
    `original_name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(100) NOT NULL,
    `file_size` INTEGER NOT NULL,
    `checksum` VARCHAR(64) NOT NULL,
    `created_by` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `private_files_owner_type_owner_id_idx`(`owner_type`, `owner_id`),
    UNIQUE INDEX `private_files_storage_name_key`(`storage_name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payroll` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `teacher_id` INTEGER NOT NULL,
    `date_from` DATE NOT NULL,
    `date_to` DATE NOT NULL,
    `rate` DECIMAL(15, 2) NOT NULL,
    `hours` DECIMAL(10, 2) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `session_ids` JSON NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `finance_entry_id` INTEGER NOT NULL DEFAULT 0,
    `obligation_id` INTEGER NOT NULL DEFAULT 0,
    `created_by` INTEGER NOT NULL,
    `reviewed_by` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `payroll_teacher_id_date_from_date_to_status_idx`(`teacher_id`, `date_from`, `date_to`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `obligations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `direction` VARCHAR(10) NOT NULL,
    `counterparty` VARCHAR(255) NOT NULL,
    `description` TEXT NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `settled_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `due_date` DATE NOT NULL,
    `incurred_date` DATE NOT NULL,
    `class_id` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(20) NOT NULL DEFAULT 'open',
    `created_by` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `obligations_due_date_status_idx`(`due_date`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `assets` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vehicle_id` INTEGER NOT NULL,
    `cost` DECIMAL(15, 2) NOT NULL,
    `residual` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `useful_months` INTEGER NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NULL,
    `class_id` INTEGER NOT NULL DEFAULT 0,
    `note` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `assets_vehicle_id_key`(`vehicle_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rental_orders` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vehicle_id` INTEGER NOT NULL,
    `customer_name` VARCHAR(255) NOT NULL,
    `customer_phone` VARCHAR(30) NOT NULL,
    `date_from` DATETIME(3) NOT NULL,
    `date_to` DATETIME(3) NOT NULL,
    `rental_fee` DECIMAL(15, 2) NOT NULL,
    `extras` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `deposit_required` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `status` VARCHAR(20) NOT NULL DEFAULT 'reserved',
    `handover_out` LONGTEXT NULL,
    `handover_in` LONGTEXT NULL,
    `terms` TEXT NULL,
    `private_file_id` INTEGER NOT NULL DEFAULT 0,
    `created_by` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `rental_orders_vehicle_id_date_from_date_to_status_idx`(`vehicle_id`, `date_from`, `date_to`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rental_movements` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `movement_type` VARCHAR(30) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `movement_date` DATE NOT NULL,
    `reference` VARCHAR(100) NOT NULL,
    `note` TEXT NULL,
    `finance_entry_id` INTEGER NOT NULL DEFAULT 0,
    `created_by` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `rental_movements_order_id_movement_type_idx`(`order_id`, `movement_type`),
    UNIQUE INDEX `rental_movements_order_id_movement_type_reference_key`(`order_id`, `movement_type`, `reference`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `revenue_entries` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `source_kind` VARCHAR(20) NOT NULL,
    `entity_id` INTEGER NOT NULL,
    `class_id` INTEGER NOT NULL DEFAULT 0,
    `amount` DECIMAL(15, 2) NOT NULL,
    `recognition_date` DATE NOT NULL,
    `reason` TEXT NOT NULL,
    `operation_token` VARCHAR(32) NOT NULL,
    `created_by` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `revenue_entries_source_kind_entity_id_idx`(`source_kind`, `entity_id`),
    INDEX `revenue_entries_recognition_date_idx`(`recognition_date`),
    UNIQUE INDEX `revenue_entries_operation_token_key`(`operation_token`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bank_transactions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `bank_account` VARCHAR(100) NOT NULL,
    `reference` VARCHAR(100) NOT NULL,
    `transaction_date` DATE NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `direction` VARCHAR(10) NOT NULL,
    `counterparty` VARCHAR(255) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'unmatched',
    `matched_kind` VARCHAR(20) NULL,
    `matched_id` INTEGER NULL,
    `reviewed_by` INTEGER NOT NULL DEFAULT 0,
    `review_note` TEXT NULL,
    `reviewed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `bank_transactions_bank_account_reference_direction_key`(`bank_account`, `reference`, `direction`),
    UNIQUE INDEX `bank_transactions_matched_kind_matched_id_key`(`matched_kind`, `matched_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `classes` ADD CONSTRAINT `classes_course_id_fkey` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `classes` ADD CONSTRAINT `classes_theory_teacher_id_fkey` FOREIGN KEY (`theory_teacher_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `classes` ADD CONSTRAINT `classes_practice_teacher_id_fkey` FOREIGN KEY (`practice_teacher_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `class_teachers` ADD CONSTRAINT `class_teachers_class_id_fkey` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `class_teachers` ADD CONSTRAINT `class_teachers_staff_id_fkey` FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `students` ADD CONSTRAINT `students_class_id_fkey` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `students` ADD CONSTRAINT `students_course_id_fkey` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `students` ADD CONSTRAINT `students_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_class_id_fkey` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_teacher_id_fkey` FOREIGN KEY (`teacher_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_vehicle_id_fkey` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `session_participants` ADD CONSTRAINT `session_participants_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `session_participants` ADD CONSTRAINT `session_participants_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attendance` ADD CONSTRAINT `attendance_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attendance` ADD CONSTRAINT `attendance_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `teacher_slots` ADD CONSTRAINT `teacher_slots_teacher_id_fkey` FOREIGN KEY (`teacher_id`) REFERENCES `staff`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requests` ADD CONSTRAINT `requests_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_collector_id_fkey` FOREIGN KEY (`collector_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

