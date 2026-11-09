# Chuyển dữ liệu WordPress → MySQL mới

Script: [apps/api/prisma/import-wp.ts](../apps/api/prisma/import-wp.ts) (đọc DB nguồn **chỉ đọc**).

1. Nạp các bảng cần thiết từ file backup (UpdraftPlus) vào một DB riêng, ví dụ `ttdtlx_wpsrc`:
   `wp_dtlx_*`, `wp_posts`, `wp_postmeta`, `wp_options` (các bảng plugin/WooCommerce/SEO… không cần).
2. `DATABASE_URL=... npx prisma migrate deploy --schema apps/api/prisma/schema.prisma`
3. `cd apps/api && WP_SOURCE_URL=mysql://root@localhost:3306/ttdtlx_wpsrc npx ts-node prisma/import-wp.ts --reset`
   (`--reset` **xóa toàn bộ** dữ liệu DB đích trước khi nhập — sao lưu trước).

   Chạy thử trước: thêm `--dry-run` — chỉ đọc nguồn, đếm số dòng từng bảng, báo bản ghi mồ côi bị lọc bỏ và bảng không có trong nguồn; **không ghi** vào DB đích.

   Lưu ý: bản backup phải là bản có đủ các bảng `wp_dtlx_*` của phiên bản QLĐT hiện hành. Bản `backup_2026-07-28…-db.gz` (UpdraftPlus) **không** có bảng QLĐT nào; gói hosting `backup-eobcidqbhosting-2026-08-04…` có 20 bảng `wp_dtlx_*` của phiên bản cũ (chưa có people, finance, rental…), nên các bảng thiếu sẽ được coi là rỗng.

Script giữ nguyên mã gốc (id = `wp_post_id` cho nhân sự, khóa, lớp, học viên, xe, buổi, phiếu thu; id gốc cho các bảng khác)
để mọi tham chiếu trong JSON vẫn đúng; giờ VN (+07) của bản cũ được đổi sang UTC. Không nhập: `backups` (tệp nằm trên máy chủ cũ),
`cau_hoi_bank`, `article_ratings` và nội dung website (bài viết, chi nhánh, đăng ký tư vấn) — schema mới chưa có bảng tương ứng.

Bản đồ ánh xạ:

- Bảng gương `dtlx_*` của bản cũ ↔ bảng Prisma (`@@map`). Mỗi bản ghi có `wp_post_id` (unique) để chạy lại script nhiều lần không trùng.
- Trường lưu trong meta JSON của WordPress được giữ nguyên khóa trong cột `data` / `proposedData` (JSON) – ví dụ `exchange_version`, `hang_muc`, `approval_stage`.
- Mật khẩu: hash `$2y$` của PHP đăng nhập được thẳng (bcryptjs, đổi tiền tố `$2a$`); không cần đặt lại mật khẩu.
- Ngày: cột `DATE`; giờ: chuỗi `HH:mm` 24h. Tiền: `Decimal`.
- Quyền module: meta `_dtlx_module_quyen` → `Staff.modulePermissions` (null = chưa cấu hình); quản trị cấp cao → `Staff.superAdmin`.
- Thứ tự nhập: courses → staff(+accounts) → classes(+class_teachers) → vehicles → students(+accounts) → sessions(+participants, attendance) → teacher_slots → requests → payments → phần còn lại.
- Sau khi nhập: đối chiếu số lượng từng bảng và mẫu 20 bản ghi trước khi dùng thật.
