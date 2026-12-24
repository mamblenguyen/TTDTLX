# BE trả lời: sân thô từ tuần học thứ 2, điểm danh sân thô, chọn lịch theo tuần, đổi / đặt buổi qua tin nhắn (24/12/2026)

File này gom **4 nội dung**, **tất cả đã lên production** ngày 24/12/2026:

| Phần | Nội dung | Yêu cầu gốc | PR |
|---|---|---|---|
| S1–S8 | Sân thô từ tuần học thứ 2 | `YEU-CAU-BE-SAN-THO-THEO-TUAN-2-24-12-2026` | #283, #285 |
| D | Công tắc "Sân thô cần điểm danh" | `YEU-CAU-BE-CONG-TAC-DIEM-DANH-SAN-THO-24-12-2026` | #287 |
| E | Chọn lịch sân thô / DAT / sa hình theo tuần (cấu hình riêng) + bổ sung theo `YEU-CAU-BE-CHON-LICH-THEO-TUAN-BO-SUNG-24-12-2026` (mục E6) | Trung tâm yêu cầu trực tiếp | #289, #291 |
| F | Đổi / đặt buổi ngay trong tin nhắn Zalo (API A, API B) | `YEU-CAU-BE-DOI-DAT-BUOI-QUA-TIN-NHAN-24-12-2026` | #289 |

Không đổi tên, không xóa trường API nào; chỉ thêm trường và API mới.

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

### E1. Cài đặt (riêng cho Sân thô, DAT và Sa hình)

| Cài đặt | Giá trị | Mặc định |
|---|---|---|
| Chọn lịch theo tuần | Bật / Tắt | Tắt |
| Tối đa buổi (ngày) mỗi tuần | 1–7 | 1 |
| Mỗi ngày tối đa 1 buổi | Bật / Tắt | Bật |
| Lần mời đầu gửi ngay khi đủ điều kiện | Bật / Tắt | Bật |
| Gửi tin mời chọn lịch vào | Tick một hoặc nhiều thứ (T2 … CN) | Thứ 6 |
| Lịch hiển thị trên trang chọn | Chỉ tuần sau / Tuần này và tuần sau / Số ngày tới (7, 10, 14, 21, 30) | Chỉ tuần sau |

Đang chạy trên production (24/12): **Sân thô và DAT bật**, 1 buổi/tuần, mời Thứ 6, chỉ tuần sau. **Sa hình tắt.**

Tuần tính từ **Thứ 2 → Chủ nhật**. Một "buổi" là một khối giờ (Sáng 7h30–11h / Chiều 13h–17h / Tối 17h30–20h30), như trước.

### E2. Trang chọn lịch (link)

- Chỉ hiện các ngày trong khoảng "Lịch hiển thị". Ví dụ "Chỉ tuần sau", mở link ngày Thứ 6 25/12 thì hiện **28/12 – 03/01**. Trang ghi rõ: "Chọn lịch cho 28/12 – 03/01: mỗi tuần tối đa N buổi".
- Mỗi tuần chọn tối đa **N buổi**, tính cả buổi **đã xếp** và buổi **đang chờ duyệt**. BE **kiểm tra lại khi lưu**: chọn quá thì buổi đó báo *"Tuần dd/mm–dd/mm bạn đã có đủ N buổi … (mỗi tuần tối đa N buổi)"*, các buổi hợp lệ vẫn được nhận.
- Chọn đủ thì trang báo *"Bạn đã chọn đủ N buổi … cho tuần …. Trung tâm sẽ mời bạn chọn lịch cho tuần tiếp theo."*
- **Hạn link:** tới hết ngày cuối của khoảng được chọn (link mời Thứ 6 dùng được hết tuần sau), không còn cố định 7 ngày.
- Hủy buổi (L2) thì tuần đó trống lại một chỗ, chọn lại được trên link. Đổi buổi (L3) chọn buổi mới trên link nên cũng theo giới hạn tuần. Đổi / đặt qua tin nhắn (API A, API B ở phần F) cũng theo giới hạn tuần; khi đổi, buổi cũ không bị tính vào tuần của nó.

### E3. Tin mời trong API 1 (`moi_san_tho`, `moi_dat`, `moi_sa_hinh` khi bật sa hình)

- Khi bật: chỉ có việc mời **vào các thứ đã tick**, và chỉ khi khoảng được chọn **còn chỗ** (tuần sau chưa đủ N buổi). Ngày khác thì không có việc mời.
- Nhắc lại: mỗi tuần một lần vào ngày mời (thay cho 3 ngày một lần). Dừng mời khi đã mời **5 lần liên tiếp** mà học viên không chọn (xem E6, mục 2.7).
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

### E5. Mời sa hình chỉ khi đã xong sân thô (PR #291)

Khi bật chọn theo tuần, các ngày không phải ngày mời sân thô không còn việc `moi_san_tho`, nên học viên chuyển sang việc kế tiếp là **mời sa hình** dù chưa xong sân thô. Trung tâm chốt: **`moi_sa_hinh` chỉ có khi học viên đã xong sân thô** (đủ số buổi tối đa của khóa).

Vẫn mời sa hình khi: khóa **không có** sân thô; học viên **báo không học** sân thô; hoặc đã **mời sân thô đủ số lần tối đa** (5) mà học viên không đăng ký, để không kẹt mãi. Trang đăng ký sa hình không đổi.

### E6. Bổ sung theo yêu cầu 24/12 (PR #291)

| Mục | Kết quả |
|---|---|
| 2.1 Ngày hay buổi | **Đã làm.** Ô **"Mỗi ngày tối đa 1 buổi"** (mặc định Bật), nhãn đổi thành "Tối đa buổi (ngày) mỗi tuần". Áp ở trang chọn lịch (chọn buổi khác cùng ngày thì thay buổi đã chọn; BE chặn khi lưu: *"Ngày dd/mm bạn đã có 1 buổi … (mỗi ngày tối đa 1 buổi)"*), API A (không trả ngày đã có buổi), API B |
| 2.2 Ghi chú mâu thuẫn | **Đã sửa.** Tuần đã đủ: dòng chính ghi *"Tuần dd/mm – dd/mm bạn đã có đủ N buổi …. Trung tâm sẽ mời bạn chọn lịch cho tuần tiếp theo vào Thứ 6."* Tiến độ khóa tách riêng: *"Tiến độ khóa học: Cần 6 buổi …"* |
| 2.3 Khoảng ngày theo tin mời | **Trước đây tính theo ngày mở link; đã sửa.** Link mời nay hết hạn đúng Chủ nhật cuối khoảng, BE suy ra khoảng từ hạn link. Tin Thứ 6 25/12 ("28/12 – 03/01"), mở Thứ 2 28/12 vẫn hiện 28/12 – 03/01 (ngày đã qua bị bỏ). Link cũ, link không theo mẫu này: như trước |
| 2.4 API A rỗng không lý do | **Đã sửa.** Mọi tuần trong khoảng hỏi đã đủ và không còn ngày nào: `duoc_chon: false`, **`ma_ly_do: "tuan_du"`**, `ly_do_khong`: *"Tuần dd/mm – dd/mm Quý học viên đã có đủ N buổi … (mỗi tuần tối đa N buổi)."* |
| 2.5 Đổi trong cùng tuần | **Đã làm.** Đổi sang ngày khác **cùng tuần** với buổi cũ: không kiểm tra giới hạn tuần (kể cả tuần đang vượt do xếp sẵn); sang **tuần khác**: kiểm tra tuần mới. Áp cho API A, API B và L3 (đổi qua link). Khi đổi, khoảng chọn tính từ hôm nay tới hết khoảng mời |
| 2.6 Đã xếp sẵn vượt giới hạn | **Xác nhận.** Các buổi đã xếp vẫn học bình thường. Tin mời Thứ 6 chỉ có khi tuần sau còn chỗ. Đã xếp đủ số buổi của khóa (ví dụ 6 buổi sân thô): không mời nữa |
| 2.7 Nhắc lại và dừng mời | **Trước đây bộ đếm cộng dồn cả khóa (lỗi); đã sửa.** Bật theo tuần: đếm số lần mời **liên tiếp kể từ lần học viên chọn / được xếp buổi gần nhất**. Có chọn thì **đếm lại từ 0**, chọn đều mỗi tuần thì không bao giờ bị dừng. Đủ 5 lần liên tiếp không chọn: dừng mời, và **cảnh báo tiến độ** báo nhân viên *"N tuần không chọn lịch sân thô / DAT / sa hình (đã dừng mời, cần gọi học viên)"*. `lan` trong `ma_viec` vẫn tăng dần (không trùng mã cũ) |
| 2.8 Lần mời đầu | **Đã làm.** Ô **"Lần mời đầu gửi ngay khi đủ điều kiện"** (mặc định Bật): học viên chưa từng được mời loại đó thì mời ngay, không chờ Thứ 6; các lần sau theo thứ đã tick |
| 2.9 Sa hình | **Đã thêm cấu hình riêng cho sa hình** (mặc định Tắt), giống sân thô và DAT. Sa hình chỉ được mời khi đã xong sân thô (E5) |

### E7. Lưu ý thời gian khóa học

1 buổi/tuần làm khóa dài hơn. Ví dụ B số sàn: sân thô 6 tuần; DAT 20 giờ khoảng 6 buổi nếu học một mình, khoảng 12 buổi nếu ghép 2 người. Nên cài sân thô và DAT khác nhau, ví dụ sân thô 1, DAT 2 buổi/tuần.

## Phần F: đổi / đặt buổi ngay trong tin nhắn Zalo (API A, API B)

Học viên đổi xong ngay trong Zalo, không cần mở link. Hai API dùng **đúng luật của trang chọn lịch**: khung giờ, khoảng ngày (10 ngày hoặc theo tuần nếu bật phần E), học sớm, hạng / khóa, số buổi còn được đặt, trùng lịch, còn thầy / xe, giới hạn mỗi tuần.

**Trả lời 3 câu hỏi của n8n:**
1. **Gộp mỗi khối giờ một dòng, BE tự xếp thầy / xe** (buổi nhóm có sẵn trước, rồi thầy đang ít buổi hơn). `giao_vien` là thầy được xếp nếu đặt ngay. Nếu thầy đó vừa bị người khác chiếm, BE thử thầy / xe khác cùng khối; thầy thật nằm trong kết quả API B.
2. **Sân thô, sa hình, DAT** đổi / đặt được. **Cảm ứng không tự đặt** (buổi mô phỏng do trung tâm xếp): API A trả `duoc_chon: false` kèm lý do.
3. **Dùng chung luật tự đổi hiện có**: công tắc "Học viên tự hủy lịch", hạn trước giờ học `huyTruocGio` (12 giờ), số lần đổi `soLanDoi` (3), loại buổi được tự đổi.

### F1. API A: `GET /api/n8n/lich-hoc/buoi-trong`

Header `x-schedule-key`.

| Tham số | Bắt buộc | Ý nghĩa |
|---|---|---|
| `hv_id` | có | Mã học viên |
| `loai` | có | `san_tho`, `sa_hinh`, `cam_ung`, `dat` |
| `tu_ngay` | có | YYYY-MM-DD |
| `den_ngay` | không | Mặc định bằng `tu_ngay`; tối đa 10 ngày một lần |
| `khung` | không | `sang`, `chieu`, `toi` |
| `ma_buoi_doi` | không | Mã buổi muốn đổi (như `ma_buoi` của L1). Có thì kiểm tra quyền đổi buổi đó, và **không tính buổi đó** vào số buổi đã xếp |
| `zalo_id` | **có khi có `ma_buoi_doi`** | Để xác minh đúng học viên, như L2/L3 |

Trả về:

```json
{
  "ok": true, "hv_id": "4t3l", "loai": "san_tho",
  "duoc_chon": true, "ly_do_khong": "", "con_lai_doi": 3,
  "buoi_trong": [
    { "ma_slot": "st-20261229-chieu", "ngay": "2026-12-29", "khung": "chieu", "bat_dau": "13:00", "ket_thuc": "17:00",
      "giao_vien": "Thầy An", "xe": "65C-186.65", "con_cho": 2, "ghep_nhom": false }
  ],
  "ngay_gan_nhat_con_trong": []
}
```

- `ma_slot`: `<st|sh|dat>-<yyyymmdd>-<sang|chieu|toi>`, gửi nguyên cho API B.
- `con_cho`: số phương án thầy / xe còn trống của khối đó (từ 1 trở lên).
- `ghep_nhom`: true khi khối đó là buổi nhóm sẵn có (sân thô) hoặc DAT ghép.
- Không được chọn: `duoc_chon: false`, `buoi_trong: []`, `ly_do_khong` là câu ngắn để gửi thẳng cho học viên (chưa xong lý thuyết, đã xếp đủ, quá hạn đổi, hết lượt đổi, chưa xác minh Zalo, cảm ứng…).
- Ngày đã kín: `buoi_trong` rỗng, `ngay_gan_nhat_con_trong` liệt kê tối đa 3 ngày còn trống tính từ `tu_ngay` (trong khoảng được chọn).
- Bật chọn theo tuần (phần E): có thêm `tuan_tu`, `tuan_den`, `so_buoi_toi_da_tuan`; tuần đã đủ buổi thì không trả ngày của tuần đó.

### F2. API B: `POST /api/n8n/lich-hoc/doi-buoi`

```json
{ "hv_id": "4t3l", "ma_buoi_cu": "st-4t3l-20261226-1730", "ma_slot_moi": "st-20261229-chieu", "zalo_id": "636838079347192888", "request_id": "doi-4t3l-1798097405428" }
```

- `ma_buoi_cu` bỏ trống = **đặt thêm buổi**.
- `zalo_id` **bắt buộc** cả khi đổi lẫn khi đặt thêm (phải là Zalo đã gắn đúng hồ sơ), và hồ sơ phải nằm trong phạm vi công tắc "Học viên tự hủy lịch".
- `request_id` bắt buộc (6–100 ký tự). Gửi lại cùng `request_id` thì trả **đúng kết quả lần đầu**, không đổi lần 2.
- Luôn trả **HTTP 200**, xem `ok`.

Thành công:

```json
{ "ok": true, "ket_qua": "da_doi", "ma_buoi_cu": "st-4t3l-20261226-1730",
  "buoi_moi": { "ma_buoi": "st-4t3l-20261229-1300", "loai": "san_tho", "ngay": "2026-12-29", "bat_dau": "13:00", "ket_thuc": "17:00",
                "giao_vien": "Thầy An", "xe": "65C-186.65", "dia_diem": "Sân tập ...", "hoc_cung": 1 },
  "con_lai_doi": 2, "con_lai_huy": 3 }
```

`ket_qua`: `da_doi` hoặc `da_dat`. `hoc_cung`: số bạn học cùng buổi (buổi nhóm / ghép).

Không làm được: `{ "ok": false, "ma_loi": "...", "ly_do": "..." }`.

| `ma_loi` | Khi nào |
|---|---|
| `het_cho` | Khối giờ vừa hết chỗ (người khác đặt trước) |
| `qua_han_doi` | Quá hạn đổi (dưới 12 giờ trước buổi cũ) hoặc buổi cũ đã diễn ra |
| `het_luot_doi` | Hết số lần tự đổi |
| `khong_duoc_chon` | Khối mới không được chọn theo luật (ngoài khoảng ngày, đã xếp đủ, tuần đủ buổi, khác loại với buổi cũ, chưa xác minh Zalo, tính năng chưa áp dụng…) |
| `trung_lich` | Trùng giờ với buổi khác của học viên |
| `khong_tim_thay` | Sai `ma_buoi_cu`, hoặc buổi cũ không còn |

Mã `ma_slot_moi` sai dạng: HTTP 400 `du_lieu_sai`. Thiếu `request_id`: HTTP 400 `thieu_request_id`.

### F3. Cách BE xử lý

- **Nguyên khối:** BE **đặt buổi mới trước** (xếp luôn, không chờ duyệt), đặt được mới **bỏ buổi cũ**. Đặt lỗi thì buổi cũ giữ nguyên. Nếu đặt xong mà không bỏ được buổi cũ (ví dụ vừa điểm danh), BE gỡ buổi mới và trả `ok: false`.
- **Tính 1 lần đổi** (không tính 1 hủy + 1 đặt). Đặt thêm buổi không trừ lượt.
- Buổi nhóm: chỉ bỏ học viên này khỏi buổi cũ, người còn lại giữ buổi.
- **Ghi sheet LLV** và **báo giáo viên** như khi đổi trên web. Thầy buổi cũ nhận "… đã đổi buổi … sang … (qua tin nhắn Zalo)"; thầy buổi mới nhận "Có buổi thực hành mới".
- **Không gửi webhook xác nhận (WF13)** cho đổi / đặt qua tin nhắn; **không gửi tin "Giờ học đã được xếp"** cho học viên (để học viên không nhận 2 tin, và tin không vào hàng đợi 8h05). ➜ n8n nhắn kết quả cho học viên.
- **Khi thử với 4t3l:** công tắc "Học viên tự hủy lịch" đang **bật**, ô "Chỉ áp cho hồ sơ" đang là **4t3l** (đọc trên production 24/12), nên 4t3l thử API B được ngay. Hồ sơ khác cần thêm vào ô này, hoặc để trống để áp cho mọi học viên.
- Luồng cũ L3 (`POST /api/n8n/doi-buoi`: hủy buổi cũ rồi mở link) **vẫn giữ nguyên**. n8n chọn dùng API B khi học viên đã nói rõ ngày mới.

## Kiểm thử

| Phần | Kiểm thử tự động |
|---|---|
| S | e2e: khóa sân thô 2–3 buổi, học viên đã học 2 buổi (đủ tối thiểu) → chưa hỏi 120 giờ; đủ 3 → hỏi 120 giờ; tin mời sân thô ghi `can` = 3. Cấu hình hỏi tài khoản trả thêm `laMacDinh`. S6 (tự đề xuất lịch) chưa có kiểm thử tự động (cần dựng đủ thầy, xe, lịch trống); đã kiểm tra lại code |
| D | e2e: công tắc tắt → buổi sân thô đã qua chưa điểm danh được tính, không có việc báo nhóm; bật → không tính, có `san_tho_chua_diem_danh` đúng buổi, giáo viên, học viên; báo đã gửi thì hết; điểm danh có mặt → tính; có nhật ký; `n8n-rules` trả `sanThoCanDiemDanh` |
| E | e2e (bổ sung): bộ đếm mời liên tiếp đủ 5 → dừng; có buổi mới → mời lại, `lan` > 5; mỗi ngày 1 buổi (2 khối cùng ngày nhận 1); tuần đã vượt → API A `tuan_du`; đổi sang ngày khác cùng tuần → API A có buổi, API B `da_doi`. Unit: khoảng ngày theo link mời; cảnh báo "không chọn lịch". Unit: đang học sân thô chưa xong thì không mời sa hình; xong hoặc không học sân thô thì mời. Unit: tính thứ, đầu tuần, khoảng hiển thị, chuẩn hóa cấu hình. e2e: bật cho DAT → trang chỉ hiện tuần sau, `maxPick` = 1; chọn 2 buổi cùng tuần thì nhận 1, buổi thứ 2 báo "đã có đủ 1 buổi"; đủ thì `maxReason` = `tuan`; tắt lại như cũ. API 1: bật cho sân thô → `moi_san_tho` chỉ có vào thứ đã tick, có `tuan_tu`, `tuan_den`, `so_buoi_toi_da_tuan`; thứ khác không có |
| F | e2e: API A trả khối giờ đúng khoảng ngày, đúng mã slot, lọc theo khung; cảm ứng / chưa xác minh Zalo → không được chọn; dữ liệu sai → 400. API B đổi: buổi mới có, buổi cũ mất, trừ 1 lượt đổi, không gửi tin "Giờ học đã được xếp", L1 thấy buổi mới; gửi lại cùng `request_id` không đổi lần 2. API B lỗi (ngoài khoảng ngày, khác loại, sai mã buổi cũ): giữ nguyên buổi cũ, không trừ lượt. Đặt thêm: cần Zalo đã xác minh, trả `da_dat`. L2/L3 cũ vẫn đạt |

Kết quả lần chạy cuối (trước khi release #290): **unit 545/545, e2e 523/523, web 33/33, build đạt**; CI của PR và release đều xanh.

## n8n thử lại với 4t3l

1. Trang sân thô của 4t3l (lấy link qua API 4, `cat=san_tho`): mở, chọn được buổi từ hôm nay.
2. API 1 `ngay=2027-01-03`: có `moi_san_tho` cho 4t3l.
3. Sau khi 4t3l học đủ 6 buổi sân thô (ngày thật): 15 ngày sau có `hoi_treo_gio`.
4. Công tắc điểm danh: đọc `sanThoCanDiemDanh` ở `GET /api/n8n-rules`. Muốn nhận tin báo nhóm thì trung tâm bật cả công tắc "Sân thô cần điểm danh" và loại việc `san_tho_chua_diem_danh`.
5. Chọn lịch theo tuần: khi trung tâm bật, đọc `tuan_tu`, `tuan_den`, `so_buoi_toi_da_tuan` trong `du_lieu` của `moi_san_tho` / `moi_dat` để soạn tin; tin mời chỉ có vào thứ đã cài.
6. Đổi qua tin nhắn: gọi API A (`hv_id=4t3l&loai=san_tho&tu_ngay=…`, kèm `ma_buoi_doi` và `zalo_id` khi đổi), rồi API B với `ma_slot` học viên chọn. Kiểm tra buổi mới trong L1, buổi cũ mất, `con_lai_doi` giảm 1; gửi lại cùng `request_id` không đổi lần 2.
