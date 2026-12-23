# Báo cáo kiểm tra toàn bộ luồng gửi Zalo (BE ↔ n8n), 23/12/2026

Đối chiếu với tài liệu "Kịch bản luồng học viên từ đăng ký đến nhận bằng (Nguyễn Minh Quang 4t3i)", 7 kịch bản.

**Cách kiểm tra:** đọc mã nguồn BE; mô phỏng theo từng ngày hàm chọn việc 8h05 cho các kịch bản 1, 3, 4, 6; đọc dữ liệu production (chỉ đọc: cài đặt, thẻ trang thử của 4t3i, bản xem trước việc 8h05); chạy toàn bộ kiểm thử tự động (unit 540, e2e 509, đều đạt). **Không gửi tin nhắn nào, không đổi dữ liệu production.**

## 1. Kết luận nhanh

- Phần lớn luồng **khớp tài liệu**: mốc ngày, số lần nhắc, thứ tự ưu tiên, điều kiện mời DAT, tự hủy/đổi, tin xác nhận đổi/hủy, kênh gửi.
- Có **3 lỗi BE** cần sửa (mục 3: B1, B2, B5) và **1 việc cài đặt** cần nhập ngay (mục 4: địa chỉ lớp lý thuyết trực tiếp đang trống).
- Tài liệu kịch bản có **vài mốc ngày lệch 1 ngày** so với cách BE chạy thật (mục 6).
- Trước khi tắt chế độ thử cần làm các việc ở mục 7: hiện BE mới biết Zalo ID của 1/103 học viên.

## 2. Cài đặt đang chạy trên production (đọc lúc kiểm tra)

| Mục | Giá trị |
|---|---|
| Chế độ thử | **Bật**: chỉ gửi cho hồ sơ thử 4t3i |
| Nhắc lại / tối đa | 3 ngày / 5 lần |
| Mời sân thô sau buổi lý thuyết đầu | 7 ngày |
| Hỏi tài khoản online | 7 ngày sau buổi lý thuyết đầu; trả lời "chưa có" thì hỏi lại sau 3 ngày. Đang bật, **chỉ cho 4t3i** |
| Hỏi 120 giờ | 15 ngày sau khi xong sân thô; 30 ngày sau buổi lý thuyết đầu nếu không học sân thô |
| Tin thông báo quá bao lâu thì không gửi | 36 giờ |
| Nhắc buổi học | 19h hôm trước (API 6) |
| Tự hủy/đổi | Bật, **chỉ 4t3i**; trước 12 tiếng; 3 lần hủy, 3 lần đổi; loại: sân thô, DAT, sa hình, cảm ứng |
| Tin xác nhận đăng ký/đổi/hủy | Bật cả 3, đã có webhook |
| Công tắc loại việc | Tất cả bật, trừ "Nhắc bổ sung hồ sơ" (tắt) |
| Kênh gửi | Mời lý thuyết, sân thô, DAT: OA + ZBS. Xác nhận: Chỉ OA, bỏ qua. Còn lại: Chỉ OA |
| Webhook nút "Gửi ngay" | Đã nhập |

## 3. Lỗi / thiếu phía BE

| # | Mức | Vấn đề | Ảnh hưởng (bước trong tài liệu) |
|---|---|---|---|
| B1 | **Cao** | Buổi lý thuyết theo lịch cố định gắn học viên theo kiểu khác (`guest`). Ba chỗ chỉ tìm buổi gắn trực tiếp nên **không thấy buổi lý thuyết** của học viên: trang thử (`n8n-gui-thu.service.ts:103`), "Lịch học sắp tới" của L1/L2/L3 (`n8n-tu-huy.service.ts:86`, `:149`), danh sách buổi còn tồn tại để gỡ tin cũ (`n8n-xac-nhan.service.ts:48`) | **Trang thử B02** dùng buổi mẫu thay cho buổi thật 27/12 09:30, Thầy Tùng: đúng lỗi tài liệu đã nêu (thẻ 4t3i hiện "buổi sắp tới: 0"). **KB7-5 / E02**: học viên nhắn xin nghỉ buổi lý thuyết thì danh sách không có buổi lý thuyết. Tin "Lịch học mới / đã thay đổi" về buổi lý thuyết có thể bị hệ thống tự gỡ khỏi hàng đợi. API 6 (nhắc 19h) **không bị**: nhắc lý thuyết thật vẫn đúng |
| B2 | Trung bình | API 3 (đăng ký lý thuyết) không phát tin xác nhận. API 3 đã trả `cac_buoi` (6 buổi) và `dia_chi` / `link_hoc` ngay trong câu trả lời | Bước 3 mọi kịch bản: "chưa có tin xác nhận". Đề xuất ở mục 5 (N1) |
| B3 | Thấp | Nhân viên đổi giờ một buổi lý thuyết trên CMS: tin xác nhận "đổi" chỉ gửi cho học viên gắn trực tiếp, không gửi cho học viên lịch lý thuyết cố định (`sessions.service.ts:241`) | Ngoài 7 kịch bản; xảy ra khi trung tâm dời buổi lý thuyết |
| B4 | Thấp | BE tính "còn trong khung nhắn OA" là **24 giờ**; tài liệu ghi **48 giờ** | Ước tính chi phí và trạng thái trên trang Báo khách qua Zalo. Cần thống nhất một con số theo thực tế Zalo |
| B5 | Trung bình | Trang "Báo khách qua Zalo": (a) tin nhắc buổi **đã qua ngày** vẫn nằm chờ (ví dụ tin nhắc buổi 17/12); (b) tin "Nhắc tiến độ thực hành" và "Hoàn thành lý thuyết, chuẩn bị học thực hành" (nhân viên bấm hoặc hệ thống tự gửi qua app) vào hàng đợi nhưng **n8n không bao giờ gửi**, và bị gắn nhãn "Nhắc buổi học"; (c) hai nút OA/ZBS dễ nhầm | Nhân viên có thể gửi tin cũ hoặc gửi trùng với tin mời sân thô/DAT của n8n. Đã có PR #269 (nhãn nhóm tin); còn cần: tự hết hạn tin đã qua, nhãn đúng cho 2 tin trên, gộp thành 1 nút "Gửi ngay" (thử OA trước, OA lỗi mới hỏi gửi ZBS) |

**Đã kiểm, đúng:** điều kiện mời lý thuyết (đóng đủ đợt 1); mời DAT chỉ khi xong lý thuyết, xong sân thô (nếu có đăng ký), và nhân viên đã tick 120 giờ (KB3 không học sân thô vẫn mời DAT được); hỏi 120 giờ khi không học sân thô; hỏi lại tài khoản sau "chưa có"; tự hủy/đổi đúng loại buổi, 12 tiếng, số lượt; tin xác nhận đổi/hủy khi nhân viên sửa trên CMS (KB7-19, 20); tin lịch mới do nhân viên xếp (buổi bù, KB6-16, KB7-21) đi qua tin thông báo 8h05; tin xác nhận đã gửi thì 8h05 không gửi lặp; tin nhắc 19h đã gửi OA thì tự đóng việc trên trang Báo khách qua Zalo.

## 4. Cài đặt cần nhập (không cần sửa mã)

| # | Việc | Ai làm |
|---|---|---|
| C1 | **Cài đặt → Lịch lý thuyết → địa điểm học trực tiếp đang TRỐNG.** Vì vậy tin nhắc 19h lý thuyết trực tiếp (B02) không có địa chỉ, và API 3 trả `dia_chi` rỗng | Quản trị nhập địa chỉ lớp |
| C2 | Mục 4 của tài liệu (sheet CÁC HẠNG: học phí 8.000.000 và Zalo ID của Quang): BE tự ghi sheet chỉ các cột lịch lý thuyết, sân thô, phiên DAT, giờ DAT. Cột **học phí đang tắt** trong cài đặt ghi sheet; **Zalo ID BE không ghi** vào sheet | Bật cột học phí ở "Ghi sheet hồ sơ" nếu muốn BE ghi; Zalo ID do n8n hoặc nhân viên ghi |

## 5. Việc n8n cần làm / kiểm tra

| # | Việc |
|---|---|
| N1 | **Tin xác nhận đăng ký lý thuyết (bước 3):** đề xuất n8n soạn tin xác nhận ngay từ câu trả lời của API 3 (`cac_buoi`, `dia_chi` hoặc `link_hoc`). Tin đi ngay khi học viên vừa bấm nút nên vẫn trong khung OA, 0đ. Cần thêm tên giáo viên hay muốn BE tự phát qua webhook xác nhận thì báo BE (đây là thay đổi BE, sẽ làm theo yêu cầu) |
| N2 | **Đồng bộ Zalo ID:** BE hiện chỉ biết Zalo ID của **1/103** học viên (4t3i). Khi n8n tìm được Zalo ID theo SĐT, gọi **API 8** (`POST /api/n8n/zalo-id`) để BE biết. Nếu không, trang Báo khách qua Zalo luôn coi học viên là "chưa quan tâm OA" |
| N3 | API 2 cho `thong_bao`: báo đúng `kenh` (`nhom` / `gui_tay` khi chỉ chuyển nhóm nhân viên) và báo `bo_qua` kèm lý do. Nhân viên dựa vào đó để biết việc nào phải gửi tay |
| N4 | Webhook nút "Gửi ngay": đã thông. Lần bấm thật 16:16 hôm nay n8n trả "đang chạy thử, chỉ gửi cho hồ sơ thử": đúng thiết kế. Khi bỏ chế độ thử, nhớ cho webhook này gửi cho mọi học viên |
| N5 | Sau khi BE sửa B1: thử lại B02 và E02 trên trang thử với 4t3i (buổi lý thuyết thật 27/12 09:30) |

## 6. Tài liệu kịch bản cần sửa cho khớp BE

Mô phỏng hàm chọn việc của BE (mỗi sáng 1 việc, n8n gửi thành công):

| Kịch bản | Tài liệu ghi | BE chạy thật | Lý do |
|---|---|---|---|
| KB1, 2, 4, 5, 7 | 03/01 hỏi tài khoản, ~04/01 mời sân thô | **03/01 mời sân thô, 04/01 hỏi tài khoản** | Cả hai cùng đến hạn ngày 03/01 (7 ngày sau 27/12); BE ưu tiên mời sân thô trước hỏi tài khoản |
| KB4 | 06/01 hỏi lại tài khoản | **07/01** | Trả lời "chưa có" ngày 04/01, cộng 3 ngày |
| KB3 | Mời sân thô 04, 07, 10, 13, 16/01 | **03, 06, 09, 12, 15/01** (xen 04/01 hỏi tài khoản); hỏi 120 giờ 26/01 (đúng) | Như trên |
| KB6 | 10/01 hỏi tài khoản, ~12/01 mời sân thô, ~15/01 lần 2 | **10/01 mời sân thô, 11/01 hỏi tài khoản** (cùng ngày với tin tiến độ), **13/01 mời sân thô lần 2** | Như trên. Tin tiến độ là tin thông báo, không tính vào giới hạn 1 việc/ngày |

Muốn hỏi tài khoản **trước** mời sân thô như tài liệu thì báo BE đổi thứ tự ưu tiên.

## 7. Trước khi tắt chế độ thử

- Bản xem trước 8h05 ngày 24/12 nếu tắt chế độ thử: **58 việc cho 41 học viên**: 27 mời sân thô, 21 nhắc buổi, 7 hỏi 120 giờ, 3 mời lý thuyết. ZBS tối đa ước tính **12.300đ**.
- Hỏi tài khoản online và tự hủy/đổi đang **chỉ áp cho 4t3i**: xóa giới hạn này khi muốn áp cho mọi học viên.
- Trang Báo khách qua Zalo đang có hơn 50 việc chờ, nhiều việc từ 30/11 (tin cũ). Nên dọn (Bỏ qua) trước khi đi thật, hoặc chờ bản sửa B5 tự hết hạn tin đã qua.
- Nhập địa chỉ lớp lý thuyết (C1).

## 8. Đề xuất thứ tự xử lý

1. Quản trị nhập địa chỉ lớp lý thuyết (C1).
2. BE sửa B1 (buổi lý thuyết theo lịch cố định) và B5 (hàng đợi Báo khách qua Zalo), gộp cùng PR #269. Mở PR, chạy kiểm thử, rồi release.
3. n8n làm N1, N2; thử lại B02, E02 với 4t3i.
4. Thống nhất khung OA 24 hay 48 giờ (B4); sửa tài liệu theo mục 6.
