# Báo cáo BE: chỉ gửi lịch mới và tin xác nhận đăng ký / đổi / hủy (23/12/2026)

Trả lời `YEU-CAU-BE-TIN-LICH-MOI-VA-XAC-NHAN-23-12-2026.md` (X1, X2). Chỉ THÊM trường và loại việc; quy ước cũ giữ nguyên. Tính năng X2 mặc định TẮT.
Kiểm thử: unit 537, e2e 496 (16 bộ, có `n8n-xac-nhan.e2e-spec.ts` 8 kịch bản), web 33, `next build` đạt.

## X1. Chỉ gửi lịch mới, gỡ tin của buổi cũ (đã làm)
Áp ở hai lớp:
1. **Lúc lấy việc (API 1, `thong_bao`):** BE đối chiếu từng tin lịch với các buổi còn tồn tại của học viên (buổi cá nhân, buổi ghép, buổi lý thuyết của lớp, buổi thi) từ hôm nay.
   - Tin "Lịch học mới / Lịch học thực hành mới / Giờ học đã được xếp / Lịch học đã thay đổi / Đổi lịch thực hành / Thầy-xe buổi học đã đổi" của buổi KHÔNG còn tồn tại thì bỏ.
   - Tin "Lịch học đã hủy": bỏ khi học viên chưa từng nhận tin của buổi đó (tin "mới" của buổi đó còn nằm trong hàng đợi), hoặc khi đã có buổi mới CÙNG LOẠI thay thế trong hàng đợi (đổi buổi chỉ gửi lịch mới, không gửi "đã hủy lịch cũ"). Hủy không có buổi thay thế vẫn báo.
   - Tin tiến độ, học phí, tin không nêu giờ luôn giữ.
2. **Lúc hủy/đổi:** mọi lần hủy hoặc đổi giờ (học viên qua Zalo L2/L3, qua link, hoặc nhân viên trên web) gỡ ngay tin cũ khỏi hàng đợi "Cần báo Zalo" của học viên (đánh dấu `skipped`, ghi chú "hệ thống tự gỡ").
- Mỗi tin trong `du_lieu.cac_tin` của `thong_bao` có thêm `ma_buoi` (mã API 6, `dat-<hv>-<yyyymmdd>-<hhmm>`; rỗng nếu tin không nêu giờ hoặc không rõ loại buổi).
- API 6 chỉ lấy buổi còn tồn tại nên không bao giờ trả buổi đã hủy hoặc đã đổi (đã có từ trước, đã kiểm lại).

## X2. Tin xác nhận đăng ký / đổi / hủy (đã làm)
### Cài đặt (CMS: Cài đặt → Xếp lịch và tích hợp → Tin Zalo qua n8n → Loại tin, kênh gửi và mốc nhắc)
| Cài đặt | Mặc định |
|---|---|
| `loaiBat.xac_nhan_lich` | TẮT |
| `kenhGui.xac_nhan_lich` | `chi_oa_bo_qua` |
| `xacNhanLich.dangKy`, `.doi`, `.huy` | bật cả ba (khi `xac_nhan_lich` bật) |
| `xacNhanLich.webhook` | trống. NHẬP địa chỉ webhook n8n ở CMS (https), ví dụ địa chỉ `…/webhook/lich-hoc-xac-nhan`. Địa chỉ không nằm trong mã. |
Khóa `x-schedule-key` gửi kèm là khóa n8n đã lưu ở "Kết nối n8n". Có trong `GET/PUT /api/n8n-rules`.

### Khi nào BE gửi
| Sự kiện | `su_kien` | `nguon` | Ghi chú |
|---|---|---|---|
| Học viên chọn buổi trên link (sân thô, DAT, sa hình, cảm ứng) | `dang_ky` | `link` | gửi sau khi buổi thành chính thức |
| Học viên đổi qua Zalo (L3) rồi chọn buổi mới trên link | `doi` | `link` | GOM thành MỘT tin có cả `buoi_cu` và `buoi_moi`; không gửi hủy rồi đăng ký. Mốc đổi hết hạn theo `doiTrongNgay` |
| Nhân viên đổi ngày/giờ buổi trên web hoặc duyệt đổi giờ | `doi` | `nhan_vien` | |
| Nhân viên hủy buổi trên web | `huy` | `nhan_vien` | |
| Học viên hủy/đổi qua Zalo (L2/L3) | — | `zalo` | KHÔNG gọi webhook (n8n tự trả lời ngay); chỉ gỡ tin cũ khỏi hàng đợi |
Chưa có: nhân viên TẠO buổi mới trên web cho học viên chưa gửi `dang_ky` qua webhook (vẫn đi qua `thong_bao` lúc 8h05, đã áp X1). Đăng ký lý thuyết cũng chưa phát tin xác nhận.

### Webhook (POST, header `x-schedule-key`)
Nội dung đúng như yêu cầu: `request_id`, `ma_viec`, `loai: "xac_nhan_lich"`, `su_kien`, `nguon`, `kenh_gui`, `hv_id`, `ho_ten`, `hang`, `sdt`, `zalo_id`, `ho_so_thu`, `buoi_moi` (có với `dang_ky`, `doi`), `buoi_cu` (có với `doi`, `huy`); mỗi buổi gồm `ma_buoi`, `loai`, `ten_loai`, `ngay`, `bat_dau`, `ket_thuc`, `dia_diem`, `giao_vien`, `xe`.
**Khác yêu cầu (cần lưu ý):** `ma_viec` có dạng `xac_nhan_lich:<hv_id>:<su_kien>-<ma_buoi>-<5 ký tự>` (dùng dấu `-`, không dùng thêm dấu `:` vì API 2 chỉ nhận 3 phần cách nhau `:`; 5 ký tự cuối để cùng một buổi đăng ký lại sau khi hủy vẫn là sự kiện mới). `request_id` = `xn-<su_kien>-<hv_id>-<ma_buoi>-<5 ký tự>`. Ví dụ: `xac_nhan_lich:4t3h:doi-dat-4t3h-20261229-1300-k3f9a`.
- n8n trả `2xx` là đã nhận. `5xx`, quá thời gian hoặc `429`: thử lại, mỗi lần cách 1 phút, tối đa 3 lần. `4xx` (trừ 429): không thử lại.
- Hết 3 lần (hoặc webhook/khóa chưa nhập): việc vào API 1 (`viec[]` có `loai: "xac_nhan_lich"`, cùng `ma_viec`, `du_lieu`: `su_kien`, `nguon`, `buoi_moi`, `buoi_cu`; `kenh_gui` như cài đặt) trong 3 ngày.
- n8n báo kết quả như mọi việc: `POST /api/n8n/da-gui` (`kenh` oa, zbs, gui_tay, nhom; hoặc `trang_thai: "bo_qua"`). Báo rồi thì BE không trả lại.
- Môi trường thử bật: chỉ hồ sơ thử. Tắt `loaiBat.xac_nhan_lich` hoặc công tắc con thì không gọi webhook.

### Không gửi trùng
`xac_nhan_lich` bật: tin lịch (kể cả "Giờ học đã được xếp", "Lịch học mới", "đã hủy") của đúng buổi đã có tin xác nhận (3 ngày gần nhất) KHÔNG đưa vào `thong_bao` nữa. Tắt: giữ như trước, áp X1.

### L2 và L3: `gui_xac_nhan`
Phản hồi `huy-buoi` và `doi-buoi` có thêm `gui_xac_nhan` (true khi `loaiBat.xac_nhan_lich` bật). n8n chỉ gửi tin xác nhận đầy đủ khi `true`; `false` thì trả câu ngắn "Trung tâm đã nhận yêu cầu." (như thống nhất).

## Chi phí
Mặc định `chi_oa_bo_qua`: học viên đã quan tâm OA nhận miễn phí; chưa quan tâm thì n8n báo `bo_qua`, không tốn ZBS và không chuyển nhân viên. Chưa có mẫu ZBS cho loại này.

## Việc cần làm tiếp
- Quản trị: nhập địa chỉ webhook ở CMS và bật `xac_nhan_lich` khi n8n dựng xong WF13; thử với hồ sơ 4t3h.
- n8n: dựng webhook nhận tin, đọc `kenh_gui`, báo API 2; WF8 tôn trọng `gui_xac_nhan`; xử lý `ma_viec` có hậu tố.
- Chưa làm: tin xác nhận cho nhân viên tạo buổi mới và cho đăng ký lý thuyết; nếu cần, báo BE.
