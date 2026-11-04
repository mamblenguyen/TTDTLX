# Mức độ tương đương với bản WordPress (QLDT)

> **Đang chuyển sang cách làm "A" (giống 100% bản gốc)** – xem [GAP-ANALYSIS.md](GAP-ANALYSIS.md). Giao diện mới nằm ở `/admin/<slug>` (route handler Next dựng HTML như tệp PHP gốc, dùng nguyên 8 JS + 7 CSS gốc; mã trong `apps/web/lib/qldt/`). Các trang React cũ ở gốc `/` được thay dần và sẽ xóa khi mô-đun tương ứng xong.
>
> | Bước | Trạng thái |
> |---|---|
> | 0. Nền: `/admin`, layout, menu/tab, flash, ngày dd/mm/yyyy, CSRF, đăng nhập + khởi tạo admin đầu tiên, JS gốc | ✅ xong (17 bước DOM + 62 e2e + 4 test tiện ích) |
> | 0b. Tổng quan nhân viên (thẻ số, 2 biểu đồ, lớp mở, bộ lọc doanh thu) | 🟡 thiếu: tóm tắt tài chính, thẻ đơn cần xử lý, việc của Sắp lịch, thẻ giáo viên rảnh, `home_tasks` (làm cùng các mô-đun liên quan) |
> | 1a. Học viên: danh sách, lọc, gán phụ trách hàng loạt, lưu trữ có lý do + `revision` + lịch sử | ✅ xong (7 bước DOM + 5 e2e mới + 11 jest mới) |
> | 1b. Học viên: form thêm/sửa (~45 trường), 40 kiểm tra đúng thứ tự/câu chữ gốc, đúng trình tự trạng thái, học phí chia đợt (JS gốc), GKSK, tài khoản, nháp khi lỗi, `revision`, mã chống gửi hai lần | ✅ xong, **trừ** các phần gắn 1c: card Giấy tờ (tick/tải tệp), khoản phí khác, tải ảnh thẻ, kiểm tra Kho hồ sơ số + điều kiện theo quy định khi duyệt, điều kiện `Chờ thi` (eligibility) |
> | 1c. Học viên: trang chi tiết (thông tin, checklist, **điều kiện theo quy định có chặn khi duyệt**, lịch sử), in Phụ lục X/XI, kho cài đặt (get_option) | ✅ xong (14 jest + 4 e2e + 6 bước DOM). **Đã thay thế** phần giấy tờ/cảnh báo luật tôi làm trước đó bằng thiết kế gốc (loại giấy tờ theo tên, ma trận theo hạng, ô nhận trực tiếp) |
> | 1d-1. Giấy tờ: kho tệp **mã hóa AES-256-GCM** (như gốc), tick nhận trực tiếp + tải tệp (CCCD hai mặt) ở form và chi tiết, phát tệp `/admin/tep-ho-so` có kiểm tra quyền | ✅ đã kiểm chứng: e2e (mục "Giấy tờ học viên theo thiết kế gốc") + Playwright |
> | 1d-2a. Khoản phí khác (form thêm/bỏ bằng JS gốc, sổ công nợ, khóa khi đã thu) + thẻ Học phí & thanh toán ở chi tiết | ✅ jest 98, e2e 91, Playwright 42 + 26 |
> | 1d-2b. Kho hồ sơ số (ho-so-so), điều kiện Chờ thi (eligibility), thẻ Nội dung học + giờ online | ✅ jest 106, e2e 98, Playwright 43 + 26 |
> | 1d-2c. Cài đặt → Giấy tờ theo hạng (cai-dat-giay-to) | ✅ |
> | 1d. Ảnh thẻ: bản gốc không còn ô tải riêng trong form (nộp qua mục Giấy tờ) | ✅ không cần |
> | 2a. Lớp học (lop-hoc): kiểm tra hạng/sĩ số/chỉ tiêu/phần thi, nhiều giáo viên + mặc định, chặn gỡ giáo viên còn buổi | ✅ |
> | 2b. Khóa học (noi-dung-website) + tab Nội dung học (thêm/nạp mẫu), ưu đãi dùng chung | ✅ (bỏ: chuyên mục WP, ảnh khóa, video upload – không có tương đương) |
> | 2c. Nhân viên (nhan-vien): thêm/sửa/chi tiết, giấy tờ giáo viên, tiêu chuẩn NĐ 94/2026, phân quyền module, lịch sử công tác | ✅ |
> | 2d. Ghi danh thêm khóa + hồ sơ cá nhân dùng chung (ghi-danh): people theo CCCD, đồng bộ mọi lần ghi danh, chặn sửa thông tin chung ở form học viên (chọn lần xem cho học viên – làm cùng Cổng học viên) | ✅ |
> | Đổi mật khẩu hết hiệu lực phiên cũ (báo cáo 3.1) | ✅ |
> | 2e. Điều chỉnh đào tạo (dieu-chinh-dao-tao): 7 loại đề nghị (chuyển lớp, bảo lưu, học lại, nghỉ, học phí, hoàn tiền, bàn giao GPLX), dấu vân tay hồ sơ, phụ lục khi đã ký hợp đồng, phiếu hoàn âm, thông báo học viên | ✅ jest 127, e2e 131, Chrome 50 |
> | 3a. Học phí / Công nợ (hoc-phi): danh sách còn nợ + đợt quá hạn, lịch sử thu có tìm/phân trang, lập phiếu thu theo lựa chọn khoản (đợt/toàn bộ/phí khác, đủ-nửa-tùy chọn, mã revision chống lệch), phân bổ theo đợt, biên lai, phí khác ghi sổ thu chi, không sửa/xóa phiếu | ✅ jest 132, e2e 137, Chrome 51 bước |
> | 3b. Lịch tuần/tháng/ngày (lich-ca-nhan): trang + JS gốc qldt-calendar.js, ghi lịch save/move/delete/adjust có revision + token + khóa, giáo viên rảnh, thông báo học viên/giáo viên; chưa làm: tự đặt lịch của học viên (sb_*), Lịch tổng, Điểm danh | ✅ e2e 147, Chrome 52 bước |
> | 3c. Điểm danh: bảng buổi học (lọc lớp, ẩn buổi đã qua, phân trang), form Thêm/Sửa dùng chung dịch vụ lịch, màn điểm danh theo danh sách lớp (revision + roster revision, giờ/km gợi ý, kết quả thực hành, thông báo học viên, chỉ quản trị sửa có lý do) | ✅ jest +4, e2e 154, Chrome 53 bước |
> | 3d. Lịch tổng (lich-tong): lưới giáo viên × 30 phút, ô trống/nghỉ/ngoài giờ/đã qua, danh sách từng giáo viên, in, hộp thoại xếp lịch bằng JS gốc qldt-board.js (dùng chung dịch vụ lịch), xuất Excel | ✅ Chrome 54 bước |
> | 3e. Giờ dạy giáo viên (gio-day: ngày/tuần/tháng, lưới giờ gộp rowspan, ngày nghỉ cả ngày, tổng giờ tháng, lịch tuần từng GV) + Xin nghỉ dạy (xin-nghi: gửi đề nghị, Sắp lịch ghi nghỉ, thẻ Xử lý GV xin nghỉ: thay người/dời lịch rồi duyệt, hủy nghỉ) | ✅ jest +5, e2e 157, Chrome 57 bước |
> | 3f. Tiến độ (tien-do): danh sách thanh tiến độ tổng/lý thuyết/DAT, hồ sơ, kết luận đủ điều kiện dự thi (dùng chung eligibility), chi tiết từng học viên (mục nội dung, buổi đã điểm danh, buổi sắp tới) | ✅ jest +4, e2e 160, Chrome 58 bước |
> | 3g. Thông báo (đọc/xóa theo người nhận), Nhật ký hệ thống (lọc phân hệ, phân trang), Cài đặt thông báo (email/SMS/Zalo/VietQR/MoMo/ZaloPay), Công cụ (xuất CSV có BOM, PDF in, sao lưu AES-256-GCM + checksum, tải về, phục hồi có sao lưu trước), Đặt lại dữ liệu test (chỉ cấp cao, cụm xác nhận, sao lưu trước khi xóa) | ✅ e2e 166, Chrome 59 bước |
> | 3h. Sát hạch chính thức (đợt, kết quả từng phần/điểm/lần thi, chống ghi đè), Thu chi + Chi phí xe (chứng từ chờ duyệt, chống trùng, duyệt, đảo toàn bộ, danh mục, sao kê CSV + ghép), Bảo dưỡng xe, Xe tập lái | ✅ e2e 178, Chrome 62 bước |
> | 3i. Tài sản/công nợ (phải thu/trả, thanh toán sinh chứng từ, tài sản + khấu hao đường thẳng theo ngày), Báo cáo quản trị (doanh thu ghi nhận có trần, chi phí, khấu hao, theo lớp/nguồn), Đơn thuê xe (cọc giữ hộ, giao/nhận xe, thu/hoàn, đóng đơn), Dịch vụ thuê xe (xe cho thuê — bảng mới rental_vehicles qua migration 0002, loại xe, cài đặt trang), đối soát tiền dạy + hồ sơ giáo viên (API) | ✅ jest 149, e2e 186, Chrome 63 bước. **Cần chạy migrate deploy trên DB chính (migration 0002).** |
> | 3j. Hợp đồng đào tạo (lập/sửa/xóa khi chưa ký, mẫu điều khoản, xem + in, học viên ký canvas PNG kiểm tra tiêu đề/kích thước, chốt snapshot hồ sơ/lớp/chương trình) + Lịch rảnh / đối soát giờ dạy (lịch cố định theo thứ 2 khung giờ, duyệt/hủy khung, đăng ký lịch dạy chờ duyệt → tạo buổi, tiền dạy, hồ sơ công khai) | ✅ e2e 194, Chrome 65 bước |
> | 3k. Báo cáo / Thống kê (thu chi kỳ, doanh thu theo tháng, cảnh báo giấy tờ ≤30 ngày, tỷ lệ đậu theo lớp, giờ dạy) + Nhận xét học viên (phạm vi, buổi cùng lớp, thông báo) | ✅ e2e 196, Chrome 66 bước |
> | 3m. Đơn trực tuyến (học viên gửi nghỉ/học bù/bảo lưu/đăng ký lịch/đổi lịch; nhân viên xem), Duyệt đơn (lich-nghiep-vu: duyệt học bù/bảo lưu, tạo hoặc xếp buổi, đổi buổi cùng bài học qua 2 lượt giáo viên), Đóng học phí (xác nhận chuyển khoản → quản trị duyệt tạo phiếu thu / thu phí khác), Đăng ký lịch học (lịch tuần duyệt đề nghị đặt/đổi giờ dùng BookingService) | ✅ e2e 200, Chrome 68 bước. Chưa làm: tổng quan học viên, chọn lần ghi danh, tự đặt/đổi giờ trên Lịch tuần của học viên (backend có, giao diện chưa nối). |
> | Giao diện React cũ đã bỏ; / và /login chuyển sang /admin | ✅ |
> | 3–10 (Lịch → … → Giai đoạn 3) | ⏳ chưa bắt đầu theo cách mới |
> | Khác: hết phiên khi đổi mật khẩu (`auth_hash` của gốc), huy hiệu "đơn cần xử lý" | ⏳ |

Ký hiệu: ✅ có logic + giao diện **và đã test** · 🟡 có một phần / chưa test đủ · ❌ chưa làm.

**Kiểm chứng (giai đoạn 1, MySQL 8 thật qua DBngin):** 37 test e2e (`apps/api/test`) phủ đăng nhập/khóa, phân quyền vai trò + module, CRUD khóa/xe/lớp/học viên/nhân sự, lịch (xung đột, khóa `GET_LOCK` đồng thời, điểm danh, khung nghỉ thay GV/dời giờ), đặt/đổi/rút giờ của học viên, học phí, sát hạch, thông báo, Lịch tổng + xuất Excel. Giao diện: `scripts/ui-smoke.mjs` mở mọi trang của 4 vai trò (admin, giáo viên, sắp lịch, học viên) – 0 lỗi console/HTTP; ảnh ở `docs/screenshots/`. **Chưa kiểm chứng:** thao tác nhấp từng nút/biểu mẫu trên UI (script mới chỉ mở trang), hiển thị di động (đã phát hiện lỗi, xem dưới), so sánh giao diện với bản WordPress.

Các bảng dưới đây chưa được cập nhật dấu theo kết quả giai đoạn 1 – xem mục *Lỗi còn lại* cuối file.

| Mô-đun (slug cũ) | API | Giao diện | Ghi chú |
|---|---|---|---|
| Đăng nhập, khóa 5 lần/15 phút, hash `$2y$` | ✅ | ✅ | JWT cookie httpOnly |
| Menu mega + tab theo vai trò/quyền module | ✅ | ✅ | `auth/menu.ts` |
| Tổng quan (dashboard, việc cần làm) | ✅ | 🟡 | Thẻ số liệu + đơn chờ; thiếu biểu đồ |
| Học viên (danh sách, lọc, phụ trách, tạo/sửa, tiến độ) | ✅ | ✅ | Trang chi tiết 4 tab (hồ sơ đủ trường, tiến độ + chốt lộ trình, giấy tờ, ghi danh); e2e + luồng UI đã chạy. Cảnh báo luật: số liệu đã điền từ văn bản gốc (tuổi tối thiểu, thời gian lái xe an toàn khi nâng hạng, giấy tờ, giấy khám sức khỏe 12 tháng) – **cần pháp chế rà soát**, xem `docs/legal-rules.json` → `_meta.sources` |
| Ghi danh / chuyển lớp (`ghi-danh`) | ✅ | ✅ | Chỉ quản trị; lý do bắt buộc khi chuyển/rút; chặn khi còn buổi sắp tới / đủ sĩ số / sai hạng; lịch sử + snapshot lộ trình |
| Lớp học, Khóa học (+ lộ trình `curriculum`) | ✅ | ✅ | Khóa: trang chi tiết + tab "Nội dung học" (thêm/sửa/xóa/đổi thứ tự); Lớp: khóa học, GV chính + nhóm GV, sĩ số, ngày, danh sách học viên; ràng buộc hạng/ngày/sĩ số; e2e + luồng UI |
| Nhân viên / Giáo viên, tài khoản, phân quyền module | ✅ | ✅ | Đủ trường + tài khoản; màn chọn module (chỉ quản trị cấp cao); luôn còn ≥1 quản trị cấp cao; danh sách rút gọn cho người không có quyền `nhan-vien`. Chưa làm: tải ảnh đại diện nhân sự |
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
| Hồ sơ số/giấy tờ học viên + cấu hình giấy tờ theo khóa (`cai-dat-giay-to`) | ✅ | ✅ | Tải PDF/JPG/PNG (kiểm tra chữ ký tệp), thay thế bản cũ, duyệt/từ chối, gỡ; Sắp lịch chỉ với HV mình phụ trách (chờ duyệt) |
| Hợp đồng + ký số, Kho hồ sơ số (tài liệu ngoài học viên) | ❌ | ❌ | Bảng đã có trong schema |
| Thu chi, tài sản/công nợ, lương, chi phí xe, bảo dưỡng | ❌ | ❌ | Bảng đã có trong schema |
| Thuê xe, QR điểm danh, sao lưu/khôi phục, báo cáo, cài đặt | ❌ | ❌ | |
| Cổng học viên: hợp đồng, đóng học phí, đơn trực tuyến | ❌ | ❌ | |
| Nhập Google Sheet, Zalo | ❌ | ❌ | Theo yêu cầu: hoãn |

**Giao diện:** dùng lại CSS cũ (`apps/web/public/legacy`) và các class `dtlx-qldt-*`, nhưng bố cục từng trang được viết lại bằng React nên chưa thể gọi là "giống 100%". Cần so sánh từng màn hình cạnh nhau.

## Lỗi còn lại sau giai đoạn 1 (đã quan sát, chưa sửa)
- ~~Di động: menu mở sẵn~~ và ~~Lịch tổng thiếu tiêu đề cột~~ – đã sửa (kiểm bằng `scripts/ui-smoke.mjs`).
- ~~Trang Khóa học dùng tên trường cũ~~ – đã sửa.
- Nhân sự có nhiều tài khoản cùng `entityId` (do dữ liệu cũ) chỉ hiện một tên đăng nhập trong danh sách; sửa tên đăng nhập có thể báo trùng. Sẽ xử lý khi viết script nhập WordPress.
- **20 trang quản trị** (admin) còn là màn "Chưa chuyển sang bản mới": dieu-chinh-dao-tao, tien-do, nhan-xet, ho-so-so, giao-vien-nghiep-vu, hop-dong, thu-chi, tai-san-cong-no, thue-xe, bao-cao, cong-cu, cai-dat, ghi-danh, gio-day, yeu-cau, chi-phi-xe, bao-duong-xe, don-thue-xe, cai-dat-giay-to, bao-cao-quan-tri; học viên: hop-dong, thanh-toan.
- `GET /api/todo` trả thân rỗng (200) cho quản trị/giáo viên.
- Module Prisma/Nest cũ dùng khóa JWT mặc định khi thiếu `JWT_SECRET` (nay production sẽ từ chối khởi động).
