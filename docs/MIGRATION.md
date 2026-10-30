# Chuyển dữ liệu WordPress → MySQL mới

Chưa có script nhập; đây là bản đồ để viết script (đọc DB cũ **chỉ đọc**, không sửa site đang chạy).

- Bảng gương `dtlx_*` của bản cũ ↔ bảng Prisma (`@@map`). Mỗi bản ghi có `wp_post_id` (unique) để chạy lại script nhiều lần không trùng.
- Trường lưu trong meta JSON của WordPress được giữ nguyên khóa trong cột `data` / `proposedData` (JSON) – ví dụ `exchange_version`, `hang_muc`, `approval_stage`.
- Mật khẩu: hash `$2y$` của PHP đăng nhập được thẳng (bcryptjs, đổi tiền tố `$2a$`); không cần đặt lại mật khẩu.
- Ngày: cột `DATE`; giờ: chuỗi `HH:mm` 24h. Tiền: `Decimal`.
- Quyền module: meta `_dtlx_module_quyen` → `Staff.modulePermissions` (null = chưa cấu hình); quản trị cấp cao → `Staff.superAdmin`.
- Thứ tự nhập: courses → staff(+accounts) → classes(+class_teachers) → vehicles → students(+accounts) → sessions(+participants, attendance) → teacher_slots → requests → payments → phần còn lại.
- Sau khi nhập: đối chiếu số lượng từng bảng và mẫu 20 bản ghi trước khi dùng thật.
