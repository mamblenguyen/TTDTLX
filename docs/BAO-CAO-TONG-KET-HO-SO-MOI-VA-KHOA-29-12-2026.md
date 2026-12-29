# Báo cáo: đối chiếu yêu cầu n8n "hồ sơ mới" và mô hình khóa (29/12/2026)

Đã lên production ngày 29/12/2026 (PR #325, #327, #328 vào `dev`, PR #326 `dev` → `production`). Kiểm thử tự động (unit, e2e trên MySQL thật, build, smoke) đều đạt. Cả hai loại tin mới đang **TẮT**, chờ nhập webhook và bật ở CMS.

## 1. Yêu cầu n8n đã đủ thông tin chưa

**Đủ.** Yêu cầu có luồng, nội dung webhook, quy tắc, tiêu chí xong và 2 câu hỏi. Không thiếu gì để làm. Có 4 chỗ BE làm khác văn bản yêu cầu, đều đã ghi trong báo cáo gửi n8n:

| Mục trong yêu cầu | BE làm | Lý do |
|---|---|---|
| `job_id` dạng `HSM-000001` | `ho_so_moi:<hv_id>:1` (có thêm `ma_viec` cùng giá trị) | Cùng dạng mã việc hiện có nên n8n báo API 2 không phải đổi code |
| Gọi lỗi chỉ thử lại | Thử lại 3 lần, hết cách thì việc vào **API 1** (`loai: ho_so_moi`) | Học viên không mất tin |
| Lỗi không 2xx đều thử lại | Lỗi 4xx (sai khóa, sai địa chỉ) không thử lại, vào API 1 ngay | Thử lại vô ích |
| Môi trường thử chỉ gọi khi `ho_so_thu = true` | Môi trường thử bật: chỉ gọi hồ sơ thử (cờ hoặc nằm trong danh sách thử) | Cờ hồ sơ thử thường bấm sau khi tạo; body tạo hồ sơ nhận thêm `hoSoThu: true` |

## 2. Từng mục yêu cầu

| Yêu cầu | Kết quả |
|---|---|
| Tạo xong gọi webhook ngay, header `x-schedule-key` | Đạt (e2e) |
| Nội dung: su_kien, job_id, hv_id, ho_ten, sdt (0xxxxxxxxx), hang, khoa, zalo_id (null nếu chưa gắn), ho_so_thu, tao_luc (+07:00) | Đạt (e2e) |
| Gọi 1 lần mỗi hồ sơ, không gọi khi sửa | Đạt (e2e) |
| Hạng A, A1 không gọi | Đạt (e2e, theo cấu hình lý thuyết) |
| API 1 không mời lý thuyết lại hôm sau khi n8n báo `da_gui` | Đạt (e2e): ghi lần mời lý thuyết 1; chỉ nhắc lại sau 3 ngày nếu chưa chọn |
| Môi trường thử | Đạt, theo mục 1 |
| Câu hỏi 1 (đóng học phí lần 1) | Trả lời: chưa có; mời lý thuyết thật sự chỉ đủ điều kiện sau khi đóng đợt 1. Gọi lúc tạo hồ sơ theo yêu cầu; đổi sang lúc ghi nhận học phí được nếu cần |
| Câu hỏi 2 (khớp Zalo ID theo SĐT) | Trả lời và làm thêm: khi tạo hồ sơ, tự gắn liên hệ OA chưa gắn có tin nhắn chứa đúng SĐT (đạt, e2e) |
| Tiêu chí "xong khi": 0769628651 trong 1 phút n8n nhận | Đạt khi đã nhập webhook, bật loại tin và tạo hồ sơ thử (`hoSoThu: true`) hạng B |

## 3. Việc nằm ở phía n8n (BE không làm)
- Nhận webhook `lich-hoc-ho-so-moi`, gửi tin chào, mời quan tâm OA, mời chọn Online / Trực tiếp (OA hoặc ZBS), báo nhóm khi ZBS không gửi được.
- Báo kết quả API 2 (`POST /api/n8n/da-gui`) với `ma_viec = job_id`. Dùng `kenh`: `oa`, `zbs`, `gui_tay` hoặc `nhom`.
- Gắn Zalo ID khi học viên quan tâm hoặc nhắn OA (API 8 `POST /api/n8n/zalo-id`, không đổi).
- Với hồ sơ đã có `ly_thuyet_theo_khoa: true`: không mời chọn hình thức lý thuyết, chỉ chào và mời quan tâm OA.

## 4. Mô hình khóa đã làm (ngoài yêu cầu gốc)
- **Thông tin khóa trên lớp:** trường đào tạo, ngày lý thuyết online, ngày chạy DAT, tháng thi, ghi chú.
- **Tin khai giảng `thong_bao_khoa`:** nút "Gửi tin khai giảng"; gửi ngay qua webhook riêng hoặc vào API 1. Gồm ngày mốc, link trường, tài khoản (CCCD), mật khẩu.
- **Nhập danh sách từ Excel:** khớp hồ sơ, xem trước rồi xếp cả nhóm; ghi nhãn và ưu tiên.
- **Lớp có ngày lý thuyết online:** API 1 không còn `moi_ly_thuyet` cho học viên trong lớp.
- **Ngày chạy DAT của khóa:** chưa tới ngày thì chưa mời DAT.

## 5. Còn mở, cần chủ dự án quyết
1. Ý nghĩa TD, VT, BT, COL, LẬP và cột "ưu tiên", và nó có ảnh hưởng thứ tự xếp DAT hoặc thi không (hiện chỉ lưu và hiển thị).
2. Mở DAT ngày 30/01 có vẫn đòi đủ 120 giờ treo giờ không (hiện vẫn đòi).
3. Học viên vào khóa muộn học lý thuyết online theo ngày nào.
4. Học viên có lịch lý thuyết theo khóa chưa có cơ chế sinh tin mời sân thô riêng (luồng cũ dựa vào đăng ký lý thuyết cá nhân).
5. Giao diện trang Sửa lớp chưa được xem trên server thật; cần người dùng mở kiểm tra.
