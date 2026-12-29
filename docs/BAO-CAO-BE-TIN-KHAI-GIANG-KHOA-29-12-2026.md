# BE trả lời n8n: yêu cầu tổng hợp 29/12/2026, tin hồ sơ mới và tin khai giảng khóa

Trả lời `YEU-CAU-BE-TONG-HOP-29-12-2026` (12 mục và 5 câu hỏi), gộp với báo cáo tin hồ sơ mới (`ho_so_moi`) và tin khai giảng khóa (`thong_bao_khoa`) làm trong cùng ngày. Đọc file này là đủ, các file báo cáo BE trước đó trong ngày bỏ qua.

**Trạng thái chung:** đã code và kiểm thử tự động (unit + e2e trên MySQL thật). Hai loại tin mới (`ho_so_moi`, `thong_bao_khoa`) **mặc định TẮT**; bật ở CMS → Mốc nhắc việc cho n8n. Chỗ nào chưa làm hoặc làm khác văn bản yêu cầu đều ghi rõ ở mục "Khác với yêu cầu" cuối từng mục.

## 0. Tóm tắt từng mục

| Mục | Việc | Kết quả |
|---|---|---|
| 1 | Link `localhost` trong tin | **Đã làm**: link luôn lấy địa chỉ công khai; tin cũ trong hàng chờ được thay link lúc gửi |
| 2 | Không ghi nguyên số CCCD | **Đã làm**: chỉ ghi 4 số cuối; thêm trường `tai_khoan` cho n8n |
| 3 | Tin học phí tính số nợ lúc gửi | **Đã làm**, kèm quy tắc đủ nợ / chưa tới hạn / hồ sơ mới |
| 4 | Tin lịch lấy lịch lúc gửi | **Đã làm**: chỉ buổi chưa diễn ra, giờ đúng giờ buổi; hết buổi thì tự Bỏ qua |
| 5 | Không gửi dồn tin cũ khi chạy thật | **Đã làm** (tự động + nút) cho việc trong hàng chờ và việc gửi ngay; xem giới hạn |
| 6 | Đổi lịch lý thuyết tạo tin báo, ghi sheet đúng B1–B6 | **Đã làm** (tin báo là `xac_nhan_lich` kiểu `doi`); xem giới hạn |
| 7 | Ghi buổi lý thuyết đã học trước khi duyệt | **Đã làm**: ô "Buổi đầu (nếu đã học)" ở trang Duyệt lịch |
| 8 | Tiến độ lý thuyết theo buổi đã qua, `san_tho.mo_tu` | **Đã làm** |
| 9 | Nút "Đã cấp tài khoản", ngày bắt đầu treo giờ | **Đã làm** ngày bắt đầu; nút: xem ghi chú |
| 10 | Tin chào là tin đầu tiên | **Đã làm** (webhook + giữ các việc khác tới khi chào) |
| 11 | Xem trước theo từng học viên | **Đã làm** |
| 12 | Đọc ngược từ sheet hồ sơ | **Đã làm** dạng "So sánh với sheet" (chỉ đọc, bấm cập nhật); chưa đọc được màu ô |
| – | Tin khai giảng khóa, nhập danh sách Excel, nhãn | **Đã làm** (mục B) |

## A. Chi tiết từng mục

### 1. Link localhost
- Địa chỉ gốc trong mọi link (xác nhận lý thuyết, đăng ký sân thô, sa hình, DAT, ghép rước…) lấy theo thứ tự: biến `PUBLIC_ORIGIN`, rồi địa chỉ đầu tiên không phải localhost trong `WEB_ORIGIN`. Production mà chỉ có localhost hoặc thiếu biến thì dùng `https://admin.trungtamdaylaixe.vn`. Ngoài production giữ nguyên để thử.
- Tin đã nằm trong hàng chờ có chữ `localhost` / `127.0.0.1` được **thay bằng địa chỉ công khai lúc n8n lấy việc, lúc bấm Sao chép và lúc bấm Gửi ngay** (không sửa dữ liệu gốc).
- `tin_nhan` của việc `thong_bao` ở API 1 cũng đã qua bước này.

### 2. Số CCCD
- Dòng tài khoản trong tin lịch lý thuyết và tin "Gửi link học và tài khoản" nay là `Tài khoản: số CCCD của bạn (…1234)` (4 số cuối).
- Tin đã tạo từ trước: mọi chuỗi đúng 12 chữ số được đổi thành `…1234` lúc gửi / sao chép / xem trước.
- **Việc cho n8n:** việc `hoi_tk_treo_gio` và `thong_bao_khoa` có thêm `tai_khoan` (đã che, dùng nguyên văn trong tin) và `cccd_4_so_cuoi`. **Khi soạn tin, dùng `tai_khoan`, không in `ten_dang_nhap`** (trường này của `hoi_tk_treo_gio` vẫn là số CCCD đầy đủ để n8n tương thích với luồng cũ; riêng `thong_bao_khoa` không còn trường này).

### 3. Tin học phí
Áp dụng cho tin do hệ thống tạo (khóa `debt-…`, `installment-…`) lúc n8n lấy việc / Sao chép / Gửi ngay:
- Tính lại số nợ (tổng học phí trừ đã đóng). Đã đóng đủ thì bỏ tin.
- Nhắc tổng nợ chỉ khi có đợt đã tới hạn hoặc quá hạn còn nợ. Hồ sơ có lịch đóng mà chưa tới hạn đợt nào thì bỏ tin. Hồ sơ chưa có ngày đợt nào thì giữ nhắc tổng nợ như trước.
- Nhắc hạn đợt: tính lại số còn lại của đúng đợt đó; hết nợ đợt đó thì bỏ tin.
- Hồ sơ "Mới tiếp nhận": không nhắc học phí (cả lúc tạo tin lẫn lúc gửi).
- Việc chỉ còn tin đã bỏ thì tự chuyển **Bỏ qua** (ghi lý do), không còn trong API 1.
- Tin nhân viên bấm tay (khóa `debt-manual-…`) chỉ tính lại số nợ và bỏ khi đã đóng đủ, không áp quy tắc hạn.

### 4. Tin lịch lý thuyết
- Với tin lịch lý thuyết (tiêu đề "Lịch học lý thuyết…" hoặc nội dung "N buổi lý thuyết, mỗi tuần một buổi"), BE soạn lại từ lịch thật của học viên: chỉ buổi **chưa diễn ra**, đánh số thật (`Buổi 3`, `Buổi 4`…), đầu tin ghi `Còn N buổi lý thuyết:`.
- Giờ lấy đúng giờ của từng buổi trên hệ thống.
- Học viên có lịch mà mọi buổi đã qua: tin bị bỏ, việc tự Bỏ qua. Học viên không có lịch trong hệ thống: giữ tin cũ.
- **Trả lời câu hỏi 1 (giờ 18:00):** giờ trong tin cũ lấy từ cấu hình giờ bắt đầu của hình thức học (Cài đặt → Lịch lý thuyết) **tại lúc tạo tin** rồi lưu cứng vào tin; lớp online thật chạy 19:00 trên hệ thống. Cấu hình lịch sử không tra lại được từ mã, nên đây là kết luận từ cách code tạo tin. Từ nay tin được dựng lại từ buổi thật nên không còn lệch.

### 5. Không gửi dồn tin cũ
- **Tự động:** khi tắt môi trường thử, hoặc khi thêm mã vào ô "Hồ sơ thử" lúc môi trường thử **đã đang bật** (bật môi trường thử lần đầu thì không bỏ qua gì), hệ thống chuyển mọi việc "Cần báo Zalo" đang chờ (không có hoạt động sau thời điểm đó) sang **Bỏ qua** với ghi chú `Bỏ qua (tạo khi đang thử)`, và đóng các việc gửi ngay (xác nhận lịch, hồ sơ mới, khai giảng, ghép rước) chưa gửi. Đồng thời đặt mốc "bật từ" của mọi loại tin để tin tạo trước mốc không gửi bù.
- **Thủ công:** nút "Bỏ qua tất cả việc tạo trước một ngày" ở trang Báo khách qua Zalo (chỉ quản trị), tương ứng `POST /api/test-env/bo-qua-truoc {"truoc": "yyyy-mm-dd"}` (trống = ngay bây giờ).
- **Giới hạn:** các việc API 1 tính tại chỗ theo quy tắc (mời lý thuyết, sân thô, DAT…) không có "ngày tạo" nên không bị bỏ qua; chúng vẫn theo mốc nhắc riêng như trước.

### 6. Đổi lịch lý thuyết và sheet
- Đổi hình thức hoặc xếp lại lịch lý thuyết **đã có buổi sắp tới** thì BE phát tin xác nhận loại `xac_nhan_lich`, `su_kien: "doi"`, có `buoi_cu` (buổi sắp tới cũ) và `buoi_moi` (buổi đầu mới chưa qua). Cần bật loại tin `xac_nhan_lich` (như mọi tin xác nhận lịch khác). Tin "Lịch học lý thuyết" bình thường vẫn được tạo như cũ (vào `thong_bao`), nên học viên có thể có cả tin này lẫn tin xác nhận `doi`; n8n nên ưu tiên tin xác nhận nếu không muốn gửi hai lần.
- Lần đầu xếp lịch (chưa có buổi cũ) không phát tin `doi`.
- **Sheet:** mỗi khi lịch lý thuyết của học viên được xếp lại (mốc `enrolledAt` đổi), lần ghi kế tiếp **ghi đè đủ B1–B6 theo đúng các buổi trên hệ thống, kể cả ô nhân viên đã gõ tay**. Các lần ghi sau vẫn tôn trọng ô gõ tay như cũ. Lần ghi đầu tiên sau khi nâng cấp chỉ ghi nhớ mốc, không ghi đè.
- **Khác với yêu cầu:** văn bản gọi là việc `doi_lich`; BE dùng loại có sẵn `xac_nhan_lich` + `su_kien: "doi"` để n8n không phải thêm luồng mới.

### 7. Buổi đầu
- Trang Duyệt lịch lý thuyết có cột **Buổi đầu (nếu đã học)**: chọn ngày buổi đã học (đúng thứ của lịch hình thức đó, trong khoảng 90 ngày quanh hôm nay). BE xếp đủ số buổi liên tiếp từ ngày đó; buổi đã qua tính là đã học.
- API: `POST /api/theory/students/:id/enroll {"mode": "online", "batDau": "2026-12-24"}` và `batDau` trong từng phần tử của `/api/theory/approve`. Chọn ngày sai thứ báo lỗi rõ.

### 8. Tiến độ lý thuyết
- Học viên có lịch lý thuyết cố định: số buổi đã học = số buổi đã qua giờ kết thúc, **không cần điểm danh, không cần học bù**. Buổi lý thuyết theo lịch không còn bị liệt kê "chưa điểm danh" ở cảnh báo của Tổng quan.
- `tom-tat`: thêm `tien_do.san_tho.mo_tu` = ngày sớm hơn giữa (buổi lý thuyết đầu + ô "Mở đăng ký và mời sân thô sau buổi lý thuyết đầu (ngày)") và (ngày sau buổi lý thuyết cuối trong lịch). Ví dụ HV-224273 với ô 36 ngày: `2027-01-08`. `null` nếu chưa có lịch.
- Học viên mở link sân thô / sa hình khi chưa tới mốc thấy: `Anh/chị học xong N buổi lý thuyết thì mới đăng ký sân thô, dự kiến từ ngày dd/mm.` (trường `ly_do_chua_mo` và `message` của link; `ngay_mo` như cũ).
- **Khác với yêu cầu:** mốc mở vẫn tính theo ô cài đặt (không đổi cách mở link); `mo_tu` lấy ngày sớm hơn của hai cách, nên khi lịch bị xếp lại giữa chừng sẽ theo buổi cuối của lịch mới.

### 9. Treo giờ
- **Ngày bắt đầu học treo giờ:** trang Tiến độ có ô "Ngày bắt đầu học treo giờ" (lưu / xóa). API `POST /api/students/:id/treo-gio-bat-dau {"ngay": "yyyy-mm-dd"}`. `tom-tat.treo_gio.ngay_bat_dau` trả ngày này (`null` nếu chưa ghi). Ghi vào nhật ký hồ sơ.
- **Nút "✓ Đã cấp tài khoản":** logic phía BE ghi `data.tkTreoGio = da_cap` và nhật ký. **Chưa tái hiện được lỗi bạn báo** từ mã; đã thêm kiểm thử e2e cho đường API (đánh dấu → trang Tiến độ trả `da_cap` → nhật ký ghi). Nếu sau khi lên bản mới nút vẫn không ghi, gửi giúp giờ bấm và tài khoản đang đăng nhập để tra nhật ký máy chủ.
- Sheet cột 120H › NGÀY HỌC: dùng chức năng "So sánh với sheet" (mục 12) để nhập ngày hàng loạt từng dòng.

### 10. Tin chào là tin đầu tiên
Loại tin `ho_so_moi`, bật ở CMS (công tắc "Chào học viên mới…" + địa chỉ webhook).
- **Gọi ngay khi tạo hồ sơ:** `POST <webhook>` (header `x-schedule-key`), JSON mẫu:

```json
{
  "request_id": "hsm-4t3v",
  "su_kien": "ho_so_moi",
  "job_id": "ho_so_moi:4t3v:1",
  "ma_viec": "ho_so_moi:4t3v:1",
  "loai": "ho_so_moi",
  "kenh_gui": "oa_zbs",
  "hv_id": "4t3v",
  "ho_ten": "Nguyễn Văn A",
  "sdt": "0901234567",
  "hang": "B",
  "khoa": "K12-2026",
  "ly_thuyet_theo_khoa": false,
  "zalo_id": null,
  "ho_so_thu": true,
  "tao_luc": "2026-12-29T09:00:00+07:00"
}
```
- `job_id` là `ho_so_moi:<hv_id>:1` (khác ví dụ `HSM-000001` để dùng chung dạng mã việc và API 2 `da-gui` không phải đổi code). `ly_thuyet_theo_khoa: true` kèm `ngay_ly_thuyet_online` khi hồ sơ nằm trong lớp có ngày lý thuyết online: **không mời chọn hình thức lý thuyết**, chỉ chào và mời quan tâm OA.
- Chỉ khi tạo mới; không gọi khi sửa; không gọi hạng không học lý thuyết theo lịch (A, A1…) hoặc hồ sơ không có SĐT; một lần mỗi hồ sơ. Lỗi mạng, quá 8 giây, 5xx, 429: thử tối đa 3 lần cách 1 phút. Lỗi 4xx khác (sai khóa, sai địa chỉ): không thử lại. Hết cách hoặc chưa nhập webhook: việc vào API 1 (`loai: "ho_so_moi"`, cùng `ma_viec`, `du_lieu: {khoa, tao_luc, ly_thuyet_theo_khoa…}`).
- Môi trường thử bật: chỉ hồ sơ thử (cờ `hoSoThu` hoặc nằm trong danh sách thử). Body tạo hồ sơ nhận thêm `hoSoThu: true`.
- Có `zalo_id` ngay trong webhook nếu hồ sơ đã gắn, hoặc nếu có đúng một liên hệ OA chưa gắn có tin nhắn chứa đúng SĐT (BE gắn luôn).
- **Giữ các việc khác tới khi chào:** với hồ sơ đủ điều kiện (xem dưới), API 1 **chỉ trả việc `ho_so_moi`**, giữ lại mọi việc khác của học viên đó (học phí, tiến độ, mời lý thuyết, sân thô, khai giảng…) cho tới khi n8n báo API 2 `ho_so_moi:<hv_id>:1` với `ok: true` hoặc `trang_thai: "bo_qua"` (BE không có trường `da_chao` riêng; trạng thái "đã chào" suy từ việc `ho_so_moi` đã báo xong hoặc bỏ qua). Ngoại lệ không bị giữ: tin xác nhận lịch (`xac_nhan_lich`) và ghép rước. Điều kiện: loại tin `ho_so_moi` đang bật; hồ sơ tạo từ ngày đặt ở ô "Tin chào học viên mới: áp dụng cho hồ sơ tạo từ ngày" (trống = chỉ hồ sơ tạo sau lúc bật loại tin); hạng có học lý thuyết theo lịch; có SĐT. **Cho 28 hồ sơ từ 01/12: đặt ô này là `2026-12-01`.** Hồ sơ đủ điều kiện mà chưa từng có dòng gửi webhook (tạo trước khi bật) thì BE đưa việc chào vào API 1 (`du_lieu.tu_api1: true`).
- Báo `da_gui` `ok: true` cũng ghi là đã mời lý thuyết lần 1: API 1 không mời lý thuyết lại ngay hôm sau (nhắc lại sau 3 ngày nếu chưa chọn).
- **Trả lời câu hỏi 3:** loại này đã làm xong và gửi được theo đường webhook ở trên, có API 1 dự phòng. Mẫu ZBS là việc phía n8n; BE chỉ đặt `kenh_gui` mặc định `oa_zbs` (giá ước tính 500đ/tin, chỉnh ở CMS).

### 11. Xem trước theo từng học viên
`GET /api/n8n-tinh-trang/xem-truoc?ngay=yyyy-mm-dd&hv_ids=4t1s,4t1t` (đăng nhập CMS). Kết quả giữ nguyên các trường cũ và thêm:
- `chi_tiet[]`: mỗi dòng `hv_id`, `ho_ten`, `loai`, `ten_loai`, `kenh_gui`, `co_zalo_id`, `ma_viec`, `doi_tuong`, `noi_dung_du_kien` (câu BE đã soạn, `null` nếu n8n tự soạn), `du_lieu` (đã che số CCCD). Tối đa 1000 dòng.
- `loc_theo_hv`: danh sách mã đã lọc (hoặc `null`). Khi lọc, các tổng cũng theo danh sách đó.
- Xem trước tính như thể môi trường thử đã tắt.

### 12. Đọc ngược từ sheet hồ sơ
CMS → Cài đặt → Sân thô → tab Hồ sơ: thẻ **So sánh sheet hồ sơ với hệ thống** (`POST /api/profile-sheet/so-sanh`). Đọc tab hồ sơ, khớp theo mã HV hoặc tên + SĐT, liệt kê chỗ lệch:
- **Nơi đăng ký** (cột ĐỊA ĐIỂM) ↔ `province`; **SĐT**; **Ngày bắt đầu treo giờ** (cột 120H › NGÀY HỌC) ↔ mục 9; **Hình thức lý thuyết** (cột chữ HÌNH THỨC LT).
- Nút "Cập nhật vào hệ thống" từng dòng cho nơi đăng ký, SĐT, ngày treo giờ (`POST /api/profile-sheet/so-sanh/ap-dung`, đọc lại sheet để chắc giá trị chưa đổi). Hình thức lý thuyết chỉ hiển thị, đổi ở trang Lý thuyết (vì kéo theo xếp lại lịch).
- **Chưa làm được:** đọc **màu ô LT B1** (xanh = Online): dịch vụ đọc sheet hiện tại chỉ lấy chữ, không lấy màu. Nếu sheet có cột chữ HÌNH THỨC LT thì so theo cột đó.

## B. Tin khai giảng của khóa và mô hình khóa

### B.1 Nhập thông tin khóa và gửi tin
1. Lớp học → Sửa lớp, mục "Thông tin khóa": trường đào tạo của khóa, ngày học lý thuyết online, ngày bắt đầu chạy DAT, tháng dự kiến thi, ghi chú. Lưu lớp.
2. Bấm **Gửi tin khai giảng**: mỗi lần bấm là một **đợt**; mỗi học viên đang học trong lớp (không tính Nghỉ, Bảo lưu, Lưu trữ) có một việc `thong_bao_khoa`. Bấm lần nữa thì học viên nhận lại (mã việc có số đợt).
3. Có điền "Địa chỉ webhook n8n nhận tin khai giảng khóa" ở CMS và bật loại tin: BE gọi webhook **ngay** cho từng học viên (`su_kien: "khai_giang"`, `job_id` = `ma_viec`). Lỗi thì thử lại 3 lần cách 1 phút, hết cách thì vào API 1. Không nhập webhook: n8n lấy việc ở API 1.
4. n8n báo API 2 (`da-gui`) như các việc khác. Việc đã gửi webhook hoặc đã báo `ok: true` không trả lại trong cùng đợt.

### B.2 Việc `thong_bao_khoa`

```json
{
  "ma_viec": "thong_bao_khoa:4t3j:12-1",
  "loai": "thong_bao_khoa",
  "doi_tuong": "hoc_vien",
  "hv_id": "4t3j", "ho_ten": "…", "sdt": "…", "zalo_id": "…", "hang": "C1",
  "lan": 1,
  "kenh_gui": "oa_zbs",
  "du_lieu": {
    "khoa": "C1K46 BXT",
    "ngay_ly_thuyet_online": "2026-12-29",
    "ngay_chay_dat": "2027-01-30",
    "thang_thi": "2027-04",
    "ghi_chu": "",
    "truong": "Cần Thơ (BXT)",
    "link": "https://shlxcgdbcantho.huelms.com",
    "ten_dang_nhap_kieu": "so_cccd",
    "tai_khoan": "số CCCD của bạn (…1234)",
    "cccd_4_so_cuoi": "…1234",
    "mat_khau": "123456",
    "tin_nhan": "Chào …, trung tâm thông báo lịch khóa C1K46 BXT: …"
  }
}
```
- `ma_viec` = `thong_bao_khoa:<hv_id>:<mã lớp>-<đợt>`; `lan` = số đợt. Ngày để `""` nếu khóa không nhập mốc đó. `tin_nhan` là câu BE soạn sẵn (n8n dùng nguyên văn hoặc tự soạn từ `du_lieu`).
- Link lấy theo trường của khóa; khóa không chọn trường thì theo trường của hồ sơ; không có thì link chung đang dùng.
- Việc không trả khi môi trường thử bật mà hồ sơ không thuộc danh sách thử.

### B.3 Liên quan tới khóa
- **Nhập danh sách từ Excel:** Sửa lớp → "Nhập danh sách học viên từ Excel": dán các dòng, hệ thống khớp hồ sơ theo CCCD > SĐT > họ tên + ngày sinh, cho xem trước rồi xếp cả nhóm vào lớp. Cột ghi chú như TD, VT, BT, COL, LẬP được lưu thành **nhãn** của hồ sơ; chữ "ưu tiên" bật cờ ưu tiên. Hồ sơ trùng, ở lớp khác, khác hạng hoặc không tìm thấy được báo riêng từng dòng. Nhãn và cờ hiện ở danh sách lớp, sửa được từng người. **Hiện nhãn và ưu tiên chỉ lưu và hiển thị, chưa ảnh hưởng thứ tự xếp lịch.**
- **Lớp có ngày lý thuyết online:** API 1 không còn việc `moi_ly_thuyet` cho học viên trong lớp đó.
- **Ngày chạy DAT của khóa:** chưa tới ngày thì API 1 chưa trả `moi_dat` cho học viên trong lớp. Các điều kiện cũ (xong lý thuyết, đủ 120 giờ treo giờ…) vẫn giữ nguyên.

## C. Trả lời 5 câu hỏi

1. **Giờ 18:00 trong tin lý thuyết:** xem mục 4.
2. **HV-224325 ghi nợ 14,000,000 sau khi đã đóng đợt 2 ngày 20/12:** BE không tái hiện được từ mã: số nợ của tin `debt-…` được tính lúc tạo tin bằng tổng học phí trừ tổng đã thu (tính cả khoản đầu kỳ ghi sẵn trên hồ sơ), nên tin 21/12 chỉ sai nếu lúc tạo tin khoản đợt 2 **chưa được ghi nhận** (ví dụ phiếu thu nhập sau, hoặc ghi ở hồ sơ khác). Cần kiểm tra ngày ghi nhận phiếu thu đó trong trang Học phí. Dù nguyên nhân nào, từ nay số nợ được tính lại lúc gửi (mục 3) nên tin cũ không còn ghi sai số.
3. **Loại "Chào học viên mới" đã gửi được chưa:** xem mục 10 (webhook ngay khi tạo hồ sơ, API 1 dự phòng).
4. **SĐT 0355927447 (sheet: Trần Anh Vũ, hệ thống: Trầm Chí Công, HV-224272):** đây là dữ liệu nhập, BE không quyết được tên nào đúng. Cách xử lý: xác minh theo giấy tờ, rồi sửa tên ở hồ sơ hoặc dòng sheet; "So sánh với sheet" sẽ báo các dòng khớp mã mà SĐT lệch, dòng không khớp đúng một hồ sơ cũng được liệt kê trong "Cần xem lại".
5. **Dán mã học viên tháng 12 vào ô "Hồ sơ thử" của môi trường thử có ảnh hưởng gì khác không:** chỉ lọc **người nhận tin ra ngoài** (Zalo, email, SMS, hàng chờ "Cần báo Zalo", việc n8n; thông báo đẩy trong app chỉ bị chặn nếu bật "chặn cả thông báo đẩy"). Không ảnh hưởng xếp lịch, thống kê, hay ghi sheet. Khác với cờ "Đánh dấu hồ sơ thử" (loại hồ sơ khỏi Tổng quan và Học phí). **Điểm mới cần lưu ý:** khi thêm mã vào ô này lúc môi trường thử đang bật, hệ thống tự Bỏ qua mọi việc báo Zalo đang chờ tạo trước thời điểm đó (mục 5), kể cả của học viên khác.

## D. Việc phía n8n

1. Nhận webhook `ho_so_moi` và `khai_giang`; xử lý việc `ho_so_moi`, `thong_bao_khoa` ở API 1; báo API 2 với `ma_viec` (`kenh`: `oa`, `zbs`, `gui_tay`, `nhom`; hoặc `trang_thai: "bo_qua"`).
2. Dùng `tai_khoan` (không dùng `ten_dang_nhap`) khi soạn tin treo giờ.
3. Với `ly_thuyet_theo_khoa: true`: không mời chọn Online / Trực tiếp.
4. Tin xác nhận `su_kien: "doi"` từ việc xếp lại lịch lý thuyết: dùng luồng xác nhận đổi lịch sẵn có.
5. Từ `tom-tat`: dùng `tien_do.san_tho.mo_tu` để trả lời học viên xin học sân thô sớm; `treo_gio.ngay_bat_dau` khi cần.

## E. Cấu hình cần bật ở CMS (Mốc nhắc việc cho n8n)

| Việc | Cài đặt |
|---|---|
| Tin chào hồ sơ mới | Công tắc "Chào học viên mới…" + địa chỉ webhook hồ sơ mới + ô "áp dụng cho hồ sơ tạo từ ngày" (`2026-12-01` cho 28 hồ sơ) |
| Tin khai giảng | Công tắc "Tin khai giảng khóa" (+ địa chỉ webhook khai giảng nếu muốn gửi ngay) |
| Tin xác nhận đổi lịch lý thuyết | Công tắc "Xác nhận đăng ký / đổi / hủy buổi học" + địa chỉ webhook xác nhận |
| Chạy thật | Tắt môi trường thử (tự Bỏ qua việc cũ), hoặc nút "Bỏ qua tất cả việc tạo trước một ngày" |
| Địa chỉ website | `WEB_ORIGIN` / `PUBLIC_ORIGIN` trên server phải là địa chỉ công khai (nếu không BE dùng mặc định `https://admin.trungtamdaylaixe.vn`) |

## F. Chưa làm hoặc làm khác

- Màu ô LT B1 trên sheet (mục 12) chưa đọc được.
- Nhãn TD, VT, BT, COL, LẬP và cờ ưu tiên chỉ lưu và hiển thị; chưa quyết cách ảnh hưởng xếp lịch.
- Nút "Đã cấp tài khoản" (mục 9): chưa tái hiện được lỗi.
- Mục 6: dùng `xac_nhan_lich` kiểu `doi`, không có loại `doi_lich` riêng.
- Mục 5: việc API 1 tính tại chỗ theo quy tắc không có "ngày tạo" nên không nằm trong phạm vi Bỏ qua tự động.
