# BE trả lời: sân thô từ tuần học thứ 2 và công tắc điểm danh sân thô (24/12/2026)

Trả lời hai yêu cầu:
- `YEU-CAU-BE-SAN-THO-THEO-TUAN-2-24-12-2026`, mục S1–S8: **đã lên production** (PR #283, #285).
- `YEU-CAU-BE-CONG-TAC-DIEM-DANH-SAN-THO-24-12-2026`, mục D1–D5: xem phần D bên dưới.

## Vì sao n8n không thấy `moi_san_tho` cho 4t3l

Luồng thật **đã đúng sheet**: mời và mở sân thô từ **buổi lý thuyết đầu + 7 ngày** (cài đặt "Lịch lý thuyết → học sớm sau 7 ngày"), không đòi điểm danh. n8n không thấy việc vì đã thử bằng tham số `ngay` ở tương lai (03/01–10/02). Tham số này đổi ngày tính các mốc nhắc, nhưng **trạng thái mở trang đăng ký sân thô vẫn tính theo ngày thật**. Hôm nay (24/12) chưa tới buổi lý thuyết đầu (27/12) nên trang báo "Cần học xong lý thuyết…". Câu "Cần 6 buổi (tối thiểu 4)…" chỉ là phần tiến độ ghi kèm.

## Kết quả từng mục

| Mã | Trạng thái | Chi tiết |
|---|---|---|
| S1 | **Đã đúng từ trước** | Lý thuyết theo lịch cố định tính "đã học" theo **ngày**: hết giờ buổi cuối là xong, không cần điểm danh. Áp cho tiến độ, mở DAT, hỏi 120 giờ, điều kiện dự thi. Cảnh báo tiến độ chỉ báo "vắng lý thuyết" khi buổi đó **được ghi vắng**; buổi không điểm danh không tính vắng |
| S2 | **Đã đúng từ trước** | `moi_san_tho` từ ngày buổi lý thuyết đầu + 7 ngày, nhắc lại sau 3 ngày, tối đa 5 lần |
| S3 | **Đã đúng, bổ sung phía nhân viên** | Trang học viên tự đặt sân thô đã mở từ buổi lý thuyết đầu + 7 ngày. **Đã sửa:** phần xếp lịch của nhân viên (Xếp trọn gói, xếp tay) trước đây chỉ mở khi bật "học sớm" bằng tay; nay cũng mở theo mốc 7 ngày, giống trang học viên. "Học sớm" bằng tay vẫn giữ để mở sớm hơn |
| S4 | **Làm cách khác (đã làm)** | Chưa làm "ngày giả lập", vì phải đổi mọi chỗ tính theo ngày trong hệ thống. **Đã bật "Cho học thực hành sớm" cho 4t3l** (HV-224337): từ hôm nay trang sân thô và sa hình của 4t3l mở và chọn được buổi thật. Thử mời sân thô qua API 1: vẫn đúng mốc, `ngay` ≥ 03/01 sẽ có `moi_san_tho` (trang đã mở nhờ học sớm). Các bước cần ngày thật (xong lý thuyết, hỏi 120 giờ, DAT) thì thử bằng trang Thử tin Zalo (mã A03, A06, A09…), hoặc chờ ngày thật |
| S5 | **Đã sửa** | Trước đây lệch: hỏi 120 giờ coi xong sân thô ở mốc **tối thiểu (4)**, link DAT đòi **tối đa (6)**. Nay cả hai cùng mốc **tối đa của khóa = 6 buổi**, đúng sheet. Lưu ý: học viên đã đăng ký sân thô thì phải học đủ 6 buổi mới mở DAT và mới được hỏi 120 giờ. Học viên báo không học sân thô thì không bị chặn |
| S6 | **Đã sửa** | Tự đề xuất lịch sân thô cho nhân viên duyệt: từ **buổi lý thuyết đầu + 7 ngày** (cùng mốc S2), không còn chờ "xong lý thuyết + 2 ngày". Học viên đã xong lý thuyết mà chưa có sân thô vẫn được đề xuất như cũ |
| S7 | **Đã khớp sheet** | Trang tự đặt dùng đúng 3 khung: Sáng 7h30–11h, Chiều 13h–17h, Tối 17h30–20h30 (tối chỉ thầy "Dạy tối"), hiện buổi trống trong **10 ngày** tới. **Hạn dùng link 7 ngày là cố ý**: mỗi lần mời / nhắc lại (3 ngày một lần) BE trả link mới nên học viên luôn có link còn hạn. Hạn link khác với số ngày hiển thị buổi trống |
| S8 | **Không phải lỗi, đã làm rõ trên CMS** | Ô mật khẩu trên CMS **luôn để trống để giấu mật khẩu đã lưu**. Chưa lưu mật khẩu riêng thì hệ thống dùng **mặc định 123456**, nên tin ghi 123456. **Đã thêm** dòng ghi rõ dưới ô: "Đang dùng mật khẩu mặc định 123456" hoặc "Đang dùng mật khẩu riêng đã lưu". Muốn đổi thì nhập mật khẩu mới rồi lưu |

## Phần D: công tắc "Sân thô cần điểm danh"

**Điều cần biết trước:** BE hiện **không** bắt điểm danh sân thô. Buổi sân thô đã qua giờ kết thúc, chưa có điểm danh, thì **đã được tự tính là đã học** (buổi bị ghi vắng hoặc bị hủy thì không tính). Vì vậy "quên điểm danh sân thô" **không** làm học viên kẹt ở 0/6 như yêu cầu mô tả. Nếu thấy 0/6 thì là do buổi chưa diễn ra, hoặc học viên chưa được xếp buổi sân thô nào. Công tắc mới vẫn được làm để trung tâm tự chọn chế độ.

| Mã | Trạng thái | Chi tiết |
|---|---|---|
| D1 | **Đã làm** | Công tắc **"Sân thô cần điểm danh"** ở **Cài đặt → Xếp lịch và tích hợp → Quy tắc xếp lịch → Buổi sân thô**, có ghi chú giải thích hai chế độ. Chỉ quản trị đổi được; lưu là có hiệu lực ngay |
| D2 | **Đã làm** | **Tắt:** buổi đã qua giờ kết thúc, không bị ghi vắng, không bị hủy thì tính là đã học. **Bật:** chỉ buổi điểm danh **có mặt** mới tính. Áp chung qua phần tính tiến độ: tiến độ trên hồ sơ, `da_hoc` trong `moi_san_tho` và link sân thô, mời sân thô lại, "xong sân thô" (đủ 6 buổi) cho `hoi_treo_gio` và mở link DAT / `moi_dat`, điều kiện dự thi, cảnh báo tiến độ |
| D3 | **Đã làm: việc mới cho n8n** | Loại việc mới **`san_tho_chua_diem_danh`** (công tắc riêng trong Loại tin, **mặc định tắt**). Chỉ phát sinh khi công tắc "Sân thô cần điểm danh" đang **Bật**. Mỗi sáng **một việc** cho nhóm nhân viên, liệt kê buổi sân thô **7 ngày gần nhất** đã qua giờ mà còn học viên chưa điểm danh. Chi tiết ở bảng dưới |
| D4 | **Đã làm (mặc định khác đề xuất)** | Mặc định **Tắt**, vì đây mới đúng là hành vi đang chạy. Nếu để mặc định Bật thì mọi buổi sân thô chưa điểm danh sẽ bị trừ khỏi tiến độ ngay. Mỗi lần đổi công tắc ghi nhật ký: "Bật / Tắt "Sân thô cần điểm danh"", kèm người đổi và thời điểm |
| D5 | **Đã làm** | `GET /api/n8n-rules` trả thêm trường **`sanThoCanDiemDanh`** (true/false). Chỉ thêm, không đổi trường cũ |

**Việc `san_tho_chua_diem_danh` trong API 1:**

| Trường | Giá trị |
|---|---|
| `ma_viec` | `san_tho_chua_diem_danh:all:<yyyymmdd>` (một việc mỗi ngày) |
| `loai` / `doi_tuong` | `san_tho_chua_diem_danh` / `nhom`; `hv_id` rỗng |
| `du_lieu.so_buoi` | Số buổi chưa điểm danh |
| `du_lieu.tin_nhan` | Tin soạn sẵn gửi nhóm (chế độ thử: có tiền tố "(THỬ)", chỉ gồm hồ sơ thử) |
| `du_lieu.cac_buoi[]` | `ngay`, `bat_dau`, `ket_thuc`, `giao_vien`, `hoc_vien[]` (tên + mã hồ sơ) |

Báo đã gửi bằng API 2 (`kenh: "nhom"`, `ok: true`) thì hôm đó không trả lại. Hôm sau còn buổi chưa điểm danh thì có việc mới.

**Sa hình, cảm ứng, DAT:** giữ như cũ (theo điểm danh / báo cáo của giáo viên), không thêm công tắc chung. Các mục này cần số giờ, km thật do giáo viên ghi, nên không tự tính được như sân thô.

## Kiểm thử

- e2e: khóa sân thô 2–3 buổi, học viên đã học 2 buổi (đủ tối thiểu) → chưa hỏi 120 giờ; học đủ 3 → hỏi 120 giờ. Tin mời sân thô ghi `can` = 3.
- e2e: cấu hình hỏi tài khoản trả thêm `laMacDinh`.
- e2e (D): công tắc tắt → buổi sân thô đã qua chưa điểm danh được tính, không có việc báo nhóm; bật → không tính, có `san_tho_chua_diem_danh` đúng buổi, giáo viên, học viên; báo đã gửi thì hết; điểm danh có mặt → tính; có nhật ký; `n8n-rules` trả `sanThoCanDiemDanh`.
- S6 (tự đề xuất lịch) chưa có kiểm thử tự động: việc này cần dựng đủ thầy, xe, lịch trống. Đã kiểm tra lại code.
- Toàn bộ unit và e2e đạt.

## n8n thử lại với 4t3l

1. Trang sân thô của 4t3l (lấy link qua API 4, `cat=san_tho`): mở, chọn được buổi từ hôm nay.
2. API 1 `ngay=2027-01-03`: có `moi_san_tho` cho 4t3l.
3. Sau khi 4t3l học đủ 6 buổi sân thô (ngày thật): 15 ngày sau có `hoi_treo_gio`.
4. Công tắc điểm danh: đọc `sanThoCanDiemDanh` ở `GET /api/n8n-rules`. Muốn nhận tin báo nhóm thì trung tâm bật cả công tắc "Sân thô cần điểm danh" và loại việc `san_tho_chua_diem_danh`.
