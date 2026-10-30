# Mức độ tương đương với bản WordPress (QLDT)

Ký hiệu: ✅ có logic + giao diện **và đã test** · 🟡 có một phần / chưa test đủ · ❌ chưa làm.

**Kiểm chứng (giai đoạn 1, MySQL 8 thật qua DBngin):** 37 test e2e (`apps/api/test`) phủ đăng nhập/khóa, phân quyền vai trò + module, CRUD khóa/xe/lớp/học viên/nhân sự, lịch (xung đột, khóa `GET_LOCK` đồng thời, điểm danh, khung nghỉ thay GV/dời giờ), đặt/đổi/rút giờ của học viên, học phí, sát hạch, thông báo, Lịch tổng + xuất Excel. Giao diện: `scripts/ui-smoke.mjs` mở mọi trang của 4 vai trò (admin, giáo viên, sắp lịch, học viên) – 0 lỗi console/HTTP; ảnh ở `docs/screenshots/`. **Chưa kiểm chứng:** thao tác nhấp từng nút/biểu mẫu trên UI (script mới chỉ mở trang), hiển thị di động (đã phát hiện lỗi, xem dưới), so sánh giao diện với bản WordPress.

Các bảng dưới đây chưa được cập nhật dấu theo kết quả giai đoạn 1 – xem mục *Lỗi còn lại* cuối file.

| Mô-đun (slug cũ) | API | Giao diện | Ghi chú |
|---|---|---|---|
| Đăng nhập, khóa 5 lần/15 phút, hash `$2y$` | ✅ | ✅ | JWT cookie httpOnly |
| Menu mega + tab theo vai trò/quyền module | ✅ | ✅ | `auth/menu.ts` |
| Tổng quan (dashboard, việc cần làm) | ✅ | 🟡 | Thẻ số liệu + đơn chờ; thiếu biểu đồ |
| Học viên (danh sách, lọc, phụ trách, tạo/sửa, tiến độ) | ✅ | 🟡 | Form rút gọn: thiếu tải giấy tờ, cảnh báo luật 14/2025, snapshot lộ trình trên UI, phân trang đủ |
| Ghi danh / chuyển lớp (`ghi-danh`) | 🟡 | ❌ | Làm qua form học viên (đổi lớp) |
| Lớp học, Khóa học (+ lộ trình `curriculum`) | ✅ | 🟡 | Chưa có tab "Nội dung học" để sửa lộ trình |
| Nhân viên / Giáo viên, tài khoản, phân quyền module | ✅ | 🟡 | Chưa có màn chọn module cho từng người |
| Xe tập lái | ✅ | ✅ | |
| Lịch tuần, thêm/sửa/xóa buổi, kiểm tra xung đột | ✅ | 🟡 | Chưa có chế độ ngày/tháng, chọn học viên/participants/loại trừ trên UI |
| Lịch tổng (cột giáo viên) + popup + xuất Excel | ✅ | 🟡 | Popup chỉ xem; chưa kéo-thả |
| Điểm danh | ✅ | 🟡 | |
| Học viên tự đặt giờ / đổi giờ (v4/v3), thời lượng 30'–120' | ✅ | 🟡 | UI đặt giờ có; **đổi giờ (move) chưa có nút trên UI** |
| Duyệt đăng ký lịch (một bước bởi người phụ trách HV) | ✅ | ✅ | |
| Xin nghỉ dạy, Sắp lịch tự duyệt, thay GV/dời giờ | ✅ | 🟡 | Chỉ UI "thay giáo viên" |
| Học phí / phiếu thu | 🟡 | 🟡 | Chưa có công nợ, in phiếu |
| Sát hạch (kiểm tra đủ tiến độ) | 🟡 | 🟡 | Chưa nhập kết quả thi |
| Thông báo nội bộ, Nhật ký | ✅ | ✅ | |
| Hợp đồng + ký số, Hồ sơ số/giấy tờ, Luật (`legal-rules.php`) | ❌ | ❌ | Bảng đã có trong schema |
| Thu chi, tài sản/công nợ, lương, chi phí xe, bảo dưỡng | ❌ | ❌ | Bảng đã có trong schema |
| Thuê xe, QR điểm danh, sao lưu/khôi phục, báo cáo, cài đặt | ❌ | ❌ | |
| Cổng học viên: hợp đồng, đóng học phí, đơn trực tuyến | ❌ | ❌ | |
| Nhập Google Sheet, Zalo | ❌ | ❌ | Theo yêu cầu: hoãn |

**Giao diện:** dùng lại CSS cũ (`apps/web/public/legacy`) và các class `dtlx-qldt-*`, nhưng bố cục từng trang được viết lại bằng React nên chưa thể gọi là "giống 100%". Cần so sánh từng màn hình cạnh nhau.

## Lỗi còn lại sau giai đoạn 1 (đã quan sát, chưa sửa)
- **Di động (390px):** thanh menu bên trái mở sẵn và che nội dung (ảnh `docs/screenshots/*/*.mobile.png`).
- **Lịch tổng:** không hiện tiêu đề cột giáo viên khi không có buổi trong ngày; chưa kiểm tra hiển thị khi có buổi.
- **20 trang quản trị** (admin) còn là màn "Chưa chuyển sang bản mới": dieu-chinh-dao-tao, tien-do, nhan-xet, ho-so-so, giao-vien-nghiep-vu, hop-dong, thu-chi, tai-san-cong-no, thue-xe, bao-cao, cong-cu, cai-dat, ghi-danh, gio-day, yeu-cau, chi-phi-xe, bao-duong-xe, don-thue-xe, cai-dat-giay-to, bao-cao-quan-tri; học viên: hop-dong, thanh-toan.
- `GET /api/todo` trả thân rỗng (200) cho quản trị/giáo viên.
- Module Prisma/Nest cũ dùng khóa JWT mặc định khi thiếu `JWT_SECRET` (nay production sẽ từ chối khởi động).
