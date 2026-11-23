# Mức độ tương đương với bản WordPress (QLDT)

> **Đang chuyển sang cách làm "A" (giống 100% bản gốc)** – xem [GAP-ANALYSIS.md](GAP-ANALYSIS.md). Giao diện mới nằm ở `/admin/<slug>` (route handler Next dựng HTML như tệp PHP gốc, dùng nguyên 8 JS + 7 CSS gốc; mã trong `apps/web/lib/qldt/`). Các trang React cũ ở gốc `/` được thay dần và sẽ xóa khi mô-đun tương ứng xong.
>
> | Bước | Trạng thái |
> |---|---|
> | 0. Nền: `/admin`, layout, menu/tab, flash, ngày dd/mm/yyyy, CSRF, đăng nhập + khởi tạo admin đầu tiên, JS gốc | ✅ xong (17 bước DOM + 62 e2e + 4 test tiện ích) |
> | 0b. Tổng quan nhân viên (thẻ số, 2 biểu đồ, lớp mở, bộ lọc doanh thu, tóm tắt tài chính, đơn cần xử lý, Việc cần làm của Sắp lịch, giáo viên chưa có giờ dạy, `home_tasks`) | ✅ |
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
> | 4a. Cổng học viên: Tổng quan học viên (4 thẻ số, khóa học, lịch sắp tới, nhận xét, tiến độ, học phí, kết quả sát hạch, việc cần làm) + chọn lần ghi danh (`chon-ghi-danh`) | ✅ e2e + 1 bước DOM |
> | 4b. Học viên tự đặt giờ / đổi giờ thực hành ngay trên Lịch học của tôi (popup bảng giờ trống theo giáo viên, popup đổi giờ, danh sách đề nghị, nút rút), dùng nguyên `qldt-selfbook.js` | ✅ e2e + 1 bước DOM (bước DOM chỉ bấm đặt/rút khi tháng hiện tại có ô "+" và giờ trống) |
> | 4c. Chạy nền hằng ngày (nhắc lịch ngày mai, nhắc nợ thứ Hai, nhắc hạn đợt 3/0/-1/-7 ngày, quét giấy tờ hết hạn 30 ngày), gửi email (SMTP qua biến môi trường) và SMS eSMS thật theo Cài đặt thông báo, ghi IP vào nhật ký | ✅ e2e + jest (đường gửi ngoài kiểm bằng bản giả; chưa thử với SMTP/eSMS thật) |
> | 5. Chặn duyệt hồ sơ khi giấy tờ bắt buộc chưa hợp lệ (biz_document_checklist); dọn mã React cũ và endpoint `/payments`, `/exams` cũ; nháp biểu mẫu lưu ở API | ✅ |
> | 6a. Học phí: phiếu thu in mẫu C40-BB (A5 ngang, sửa chữ tại chỗ, dấu THU HỘ, số tiền bằng chữ có test), lập phiếu xong mở thẳng trang in | ✅ jest (`money-words`) + e2e + Chrome |
> | 6b. Lịch đóng: đóng đủ một lần / đóng trước một phần + N đợt (đợt cuối nhận phần dư) / đợt không ngày ("Chưa định ngày", không quá hạn, không nhắc hạn); tạo hồ sơ có đóng trước ≤ hôm nay tự lập phiếu thu; mật khẩu học viên tự sinh hiện một lần | ✅ jest (`planFeeSchedule`) + e2e + Chrome |
> | 6c. Công nợ: 5 ô tổng hợp, bộ lọc/sắp xếp/phân trang, lịch sử thu gộp phụ phí (UNION SQL), lọc theo ngày/hình thức/loại/người thu | ✅ e2e + Chrome |
> | 6d. Xóa phiếu thu nhập sai và xóa vĩnh viễn học viên nhập nhầm (chỉ quản trị, chặn khi có lịch sử, lưu bản sao vào lịch sử thay đổi trước) | ✅ e2e + Chrome |
> | 7. Chi nhánh: bảng `branches` + cột `branch_id` (migration 0003), chi nhánh mặc định tự tạo, phân quyền theo chi nhánh, bộ lọc trên menu, lọc ở tầng Prisma (middleware `$use`, cầu ngắt tự tắt khi lỗi), kế thừa chi nhánh cho buổi học/phiếu thu/kết quả sát hạch, form học viên/lớp/xe/nhân viên có ô Chi nhánh | ✅ jest (`branch-scope`) + e2e (cách ly dữ liệu 2 chi nhánh) + Chrome. **Cần chạy `prisma migrate deploy` trên DB chính (migration 0003).** |
> | 8. Form học viên gọn (mục thu gọn tự mở khi lỗi), Ghi chú, cột Chi nhánh/Ghi chú, lọc hạng dạng chọn, thanh gán hàng loạt ẩn; form lớp gọn + xếp học viên ngay trong form (kiểm tra hạng/khóa/chi nhánh/lớp/sĩ số) | ✅ e2e + Chrome |

Ký hiệu: ✅ có logic + giao diện **và đã test** · 🟡 có một phần / chưa test đủ · ❌ chưa làm.

**Kiểm chứng (giai đoạn 1, MySQL 8 thật qua DBngin):** 37 test e2e (`apps/api/test`) phủ đăng nhập/khóa, phân quyền vai trò + module, CRUD khóa/xe/lớp/học viên/nhân sự, lịch (xung đột, khóa `GET_LOCK` đồng thời, điểm danh, khung nghỉ thay GV/dời giờ), đặt/đổi/rút giờ của học viên, học phí, sát hạch, thông báo, Lịch tổng + xuất Excel. Giao diện: `scripts/ui-smoke.mjs` mở mọi trang của 4 vai trò (admin, giáo viên, sắp lịch, học viên) – 0 lỗi console/HTTP; ảnh ở `docs/screenshots/`. **Chưa kiểm chứng:** thao tác nhấp từng nút/biểu mẫu trên UI (script mới chỉ mở trang), hiển thị di động (đã phát hiện lỗi, xem dưới), so sánh giao diện với bản WordPress.

## Hiện trạng

- Toàn bộ trang trong menu (quản trị, giáo viên, Sắp lịch, học viên) đã có màn hình thật; không còn màn "Chưa chuyển sang bản mới" cho slug nào trong menu.
- Kiểm chứng: jest (logic thuần) + e2e trên MySQL thật (`npm run test:e2e -w apps/api`, DB `ttdtlx_test`) + Playwright trên giao diện (`scripts/ui-check.sh`).
- Dự án tách hoàn toàn khỏi WordPress: bản WP chỉ là tài liệu tham chiếu giao diện/logic, không có việc nhập dữ liệu từ WP.

## Chưa làm / hạn chế đã biết
- So sánh từng điểm ảnh các trang mới với 74 ảnh trong báo cáo chưa thực hiện; font chính xác của site gốc chưa có (cần tên font từ Customizer của site gốc).
- Gửi email cần cấu hình `SMTP_HOST/PORT/USER/PASS/FROM` trong `.env` của API và tick "đã xác nhận mailer" trong Cài đặt thông báo; SMS cần API key/secret eSMS. Zalo OA, nhập Google Sheet: hoãn theo yêu cầu.
- Trang website công khai (hồ sơ giáo viên, bài viết thuê xe) không thuộc phạm vi quản trị này.
- Ba dạng đề nghị lịch (đặt giờ, đổi giờ, đổi buổi cùng bài) dùng chung một định dạng lưu (`exchange_version` 5 + `kind`), một máy trạng thái duyệt và một bộ nhãn/quy tắc người duyệt (`common/proposal.ts`); chỉ bước ghi lịch chính thức khác nhau theo loại. Bản ghi kiểu cũ (2/3/4) vẫn đọc và duyệt được.
- Migration `0002_rental_vehicles` cần được áp lên DB đang dùng (`npm run prisma:deploy -w apps/api`), sau đó chạy `prisma generate` khi API đã dừng.

## Cải tiến dùng dễ — đợt tháng 11/2026 (không có ở bản gốc)
- **Thông báo đẩy PWA (Web Push)**: khóa VAPID tự sinh (lưu `data_versions`), đăng ký theo từng người (`push:<vai trò>:<id>`, tối đa 5 thiết bị), chỉ gửi tới dịch vụ đẩy của trình duyệt (allowlist chống SSRF), tự xóa địa chỉ 404/410; bật/tắt và chọn loại ở Cài đặt thông báo. Service worker xử lý `push`/`notificationclick`; hủy đăng ký thiết bị khi đăng xuất. Cần HTTPS. Biến `VAPID_SUBJECT`, `PUSH_ENDPOINT_ALLOW`.
- **Học viên**: nút nhanh (đường đi, gọi trung tâm, Zalo, xin đổi giờ), danh sách lịch sắp tới có "Xin đổi giờ", tiến độ dạng thanh % kèm "còn thiếu".
- **Giáo viên**: thẻ lớn "Việc hôm nay" với nút Điểm danh; điểm danh một chạm (nút Có mặt/Vắng lớn, +/− giờ và km, nút Lưu cố định ở đáy); **điểm danh khi mất mạng** lưu tạm mã hóa AES-GCM (khóa không xuất được, hết hạn 48 giờ, xóa khi đăng xuất/đăng nhập), tự gửi lại khi có mạng; thanh chuyển nhanh Lịch dạy / Xin nghỉ / Giờ dạy.
- **Sắp lịch**: gợi ý khi trùng lịch (3 khung giờ gần nhất + giáo viên rảnh, áp dụng một chạm); Hàng chờ duyệt có lọc và duyệt/từ chối hàng loạt; xếp lặp hằng tuần tới 12 tuần (buổi trùng bỏ qua và báo lại, học viên chỉ nhận một thông báo); cảnh báo sớm (xe, giấy phép giáo viên, giấy khám học viên hết hạn trong 30 ngày, buổi đã qua chưa điểm danh).
- **Chung**: chỉnh cỡ chữ A−/A+ (4 mức, nhớ theo máy), vùng bấm ≥ 44px trên cảm ứng, tiêu điểm bàn phím, liên kết bỏ qua đến nội dung, bảng thành thẻ trên điện thoại; trang Trợ giúp (liên hệ trung tâm nhập ở Cài đặt thông báo, hướng dẫn theo vai trò, câu hỏi thường gặp) và hướng dẫn lần đầu từng bước; "Ghi nhớ đăng nhập" 30 ngày (tự chọn); học viên tự đặt lại mật khẩu bằng mã 6 số gửi qua SMS/Zalo/email (hết hạn 10 phút, 5 lần thử, 3 mã/giờ, trả lời chung để không lộ tài khoản; nhân viên liên hệ quản trị); thông báo lỗi bằng lời thường; bật/tắt xe khỏi lịch học; chặn đổi lịch về quá khứ; điều chỉnh giờ buổi đã điểm danh có tùy chọn cập nhật tiến độ.
- Chưa làm: mã QR thanh toán (cần tài khoản ngân hàng/VietQR).
