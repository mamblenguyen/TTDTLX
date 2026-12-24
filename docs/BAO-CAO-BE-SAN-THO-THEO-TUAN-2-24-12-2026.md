# BE trả lời: sân thô từ tuần học thứ 2, công tắc điểm danh sân thô, chọn lịch theo tuần (24/12/2026)

Trả lời hai yêu cầu:
- `YEU-CAU-BE-SAN-THO-THEO-TUAN-2-24-12-2026`, mục S1–S8: **đã lên production** (PR #283, #285).
- `YEU-CAU-BE-CONG-TAC-DIEM-DANH-SAN-THO-24-12-2026`, mục D1–D5: **đã lên production** (PR #287).
- Chọn lịch sân thô / DAT **theo tuần** (trung tâm yêu cầu, cấu hình riêng sân thô và DAT): xem phần E.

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

## Phần E: chọn lịch theo tuần (sân thô và DAT cấu hình riêng)

**Mặc định TẮT cho cả hai:** khi chưa bật, mọi thứ chạy như cũ. Trung tâm bật ở **Cài đặt → Xếp lịch và tích hợp → Quy tắc xếp lịch → "Chọn lịch theo tuần (link học viên tự đặt)"**.

### E1. Cài đặt (riêng cho Sân thô và DAT)

| Cài đặt | Giá trị | Mặc định |
|---|---|---|
| Chọn lịch theo tuần | Bật / Tắt | Tắt |
| Tối đa buổi mỗi tuần | 1–7 | 1 |
| Gửi tin mời chọn lịch vào | Tick một hoặc nhiều thứ (T2 … CN) | Thứ 6 |
| Lịch hiển thị trên trang chọn | Chỉ tuần sau / Tuần này và tuần sau / Số ngày tới (7, 10, 14, 21, 30) | Chỉ tuần sau |

Tuần tính từ **Thứ 2 → Chủ nhật**. Một "buổi" là một khối giờ (Sáng 7h30–11h / Chiều 13h–17h / Tối 17h30–20h30), như trước.

### E2. Trang chọn lịch (link)

- Chỉ hiện các ngày trong khoảng "Lịch hiển thị". Ví dụ "Chỉ tuần sau", mở link ngày Thứ 6 25/12 thì hiện **28/12 – 03/01**. Trang ghi rõ: "Chọn lịch cho 28/12 – 03/01: mỗi tuần tối đa N buổi".
- Mỗi tuần chọn tối đa **N buổi**, tính cả buổi **đã xếp** và buổi **đang chờ duyệt**. BE **kiểm tra lại khi lưu**: chọn quá thì buổi đó báo *"Tuần dd/mm–dd/mm bạn đã có đủ N buổi … (mỗi tuần tối đa N buổi)"*, các buổi hợp lệ vẫn được nhận.
- Chọn đủ thì trang báo *"Bạn đã chọn đủ N buổi … cho tuần …. Trung tâm sẽ mời bạn chọn lịch cho tuần tiếp theo."*
- **Hạn link:** tới hết ngày cuối của khoảng được chọn (link mời Thứ 6 dùng được hết tuần sau), không còn cố định 7 ngày.
- Hủy buổi (L2) thì tuần đó trống lại một chỗ, chọn lại được trên link. Đổi buổi (L3) chọn buổi mới trên link nên cũng theo giới hạn tuần.

### E3. Tin mời trong API 1 (`moi_san_tho`, `moi_dat`)

- Khi bật: chỉ có việc mời **vào các thứ đã tick**, và chỉ khi khoảng được chọn **còn chỗ** (tuần sau chưa đủ N buổi). Ngày khác thì không có việc mời.
- Nhắc lại: mỗi tuần một lần vào ngày mời (thay cho 3 ngày một lần). "Tối đa 5 lần" nay tương ứng **5 tuần liên tiếp** không chọn thì dừng mời.
- `du_lieu` **thêm** 3 trường (chỉ khi bật; không đổi trường cũ):

| Trường | Ý nghĩa |
|---|---|
| `tuan_tu` | Ngày đầu được chọn (YYYY-MM-DD), ví dụ Thứ 2 tuần sau |
| `tuan_den` | Ngày cuối được chọn, ví dụ Chủ nhật tuần sau |
| `so_buoi_toi_da_tuan` | Số buổi tối đa mỗi tuần |

➜ n8n soạn câu kiểu: "Mời bạn chọn lịch học **sân thô tuần sau (dd/mm – dd/mm)**, mỗi tuần **N buổi**. Link: …".

### E4. Giữ nguyên

- Điều kiện mở link: sân thô từ tuần học thứ 2 (hoặc học sớm); DAT khi xong lý thuyết, xong sân thô (nếu có đăng ký), đủ 120 giờ.
- DAT ghép tối đa 2 người; buổi tối chỉ thầy dạy tối; tối đa học viên mỗi buổi sân thô.
- **Nhân viên** xếp tay, Xếp trọn gói, tự đề xuất: **không bị giới hạn theo tuần** (để xếp bù, xếp gấp trước ngày thi).
- Sa hình, cảm ứng: không đổi.

### E5. Lưu ý thời gian khóa học

1 buổi/tuần làm khóa dài hơn. Ví dụ B số sàn: sân thô 6 tuần; DAT 20 giờ khoảng 6 buổi nếu học một mình, khoảng 12 buổi nếu ghép 2 người. Nên cài sân thô và DAT khác nhau, ví dụ sân thô 1, DAT 2 buổi/tuần.

## Kiểm thử

- e2e: khóa sân thô 2–3 buổi, học viên đã học 2 buổi (đủ tối thiểu) → chưa hỏi 120 giờ; học đủ 3 → hỏi 120 giờ. Tin mời sân thô ghi `can` = 3.
- e2e: cấu hình hỏi tài khoản trả thêm `laMacDinh`.
- e2e (D): công tắc tắt → buổi sân thô đã qua chưa điểm danh được tính, không có việc báo nhóm; bật → không tính, có `san_tho_chua_diem_danh` đúng buổi, giáo viên, học viên; báo đã gửi thì hết; điểm danh có mặt → tính; có nhật ký; `n8n-rules` trả `sanThoCanDiemDanh`.
- S6 (tự đề xuất lịch) chưa có kiểm thử tự động: việc này cần dựng đủ thầy, xe, lịch trống. Đã kiểm tra lại code.
- Toàn bộ unit và e2e đạt.

- e2e (E): bật chọn theo tuần cho DAT → trang chỉ hiện tuần sau, `maxPick` = 1; chọn 2 buổi cùng tuần thì nhận 1, buổi thứ 2 báo "đã có đủ 1 buổi"; đủ thì `maxReason` = `tuan`; tắt lại như cũ. API 1: bật cho sân thô → `moi_san_tho` chỉ có vào thứ đã tick, có `tuan_tu`, `tuan_den`, `so_buoi_toi_da_tuan`; thứ khác không có; tắt lại như cũ.
- Unit (E): tính thứ, đầu tuần, khoảng hiển thị, chuẩn hóa cấu hình.

## n8n thử lại với 4t3l

1. Trang sân thô của 4t3l (lấy link qua API 4, `cat=san_tho`): mở, chọn được buổi từ hôm nay.
2. API 1 `ngay=2027-01-03`: có `moi_san_tho` cho 4t3l.
3. Sau khi 4t3l học đủ 6 buổi sân thô (ngày thật): 15 ngày sau có `hoi_treo_gio`.
4. Công tắc điểm danh: đọc `sanThoCanDiemDanh` ở `GET /api/n8n-rules`. Muốn nhận tin báo nhóm thì trung tâm bật cả công tắc "Sân thô cần điểm danh" và loại việc `san_tho_chua_diem_danh`.
5. Chọn lịch theo tuần: khi trung tâm bật, đọc `tuan_tu`, `tuan_den`, `so_buoi_toi_da_tuan` trong `du_lieu` của `moi_san_tho` / `moi_dat` để soạn tin; tin mời chỉ có vào thứ đã cài.
