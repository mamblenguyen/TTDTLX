-- CreateTable
-- Bảng khóa nghiệp vụ: mỗi dòng là một khóa đặt tên; khóa được giữ bằng SELECT ... FOR UPDATE nên tự nhả khi giao dịch COMMIT/ROLLBACK
-- (khác với GET_LOCK: nhả trước khi COMMIT nên giao dịch kế tiếp có thể không thấy dữ liệu vừa ghi).
CREATE TABLE `app_locks` (
    `name` VARCHAR(100) NOT NULL,

    PRIMARY KEY (`name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
