# Báo cáo BE: trả lời báo cáo luồng tin Zalo (22/12/2026)

Trả lời `BAO-CAO-LUONG-TIN-ZALO-CHO-BE-22-12-2026.md` (mục 6 và 8.1). Chỉ THÊM trường/endpoint; quy ước cũ giữ nguyên.
Kiểm thử: xem PR. Tài liệu endpoint mới: cuối file này.

## Kết quả theo việc (BE1–BE10)
| # | Trạng thái | Trả lời |
|---|---|---|
| BE1 | Đã xong (production từ 22/12) | API 1 trả `kenh_gui` mỗi việc; API 6 trả `kenh_gui` ở gốc (có cả khi `buoi` rỗng). `thong_bao`: mọi tin trong việc là "Nhắc tiến độ học" thì lấy kênh `thong_bao_tien_do`, có tin khác thì lấy `thong_bao_khac`. Việc báo nhóm nhân viên có `kenh_gui: ""`. n8n chuyển sang đọc từ BE được. |
| BE2 | Đã có sẵn | API 2 nhận `zalo_id` khi `ok: true` và lưu (không cướp Zalo ID của học viên khác). Lần sau API 1 và API 6 trả `zalo_id` cho học viên đó (chỉ khi còn "quan tâm OA"). Sửa thêm: việc `bo_sung_ho_so` của học viên "Chờ bổ sung / Đã duyệt hồ sơ" trước đây không kèm `zalo_id`, nay đã kèm. |
| BE3 | Xong | `POST /api/n8n/zalo-id` (mục dưới). |
| BE4 | Xong | `ngay_ly_thuyet_dau` có ở MỌI việc `hoi_treo_gio` (không riêng học viên không học sân thô). Đã thêm cờ `du_lieu.hoc_san_tho` (true/false) để n8n đổi câu mở đầu: false = không học sân thô (hỏi sau `treoGioSauLyThuyetNgay` ngày kể từ buổi lý thuyết đầu); true = hỏi sau khi xong sân thô. |
| BE5 | Trả lời | Ô Zalo nhân viên = "tắt" thì API 1 KHÔNG trả `canh_bao_tien_do`. Muốn có việc này cần đủ 3 điều kiện: `loaiBat.canh_bao_tien_do` bật, `progressAlert` bật, và "Báo nhân viên qua Zalo" chọn "mỗi người một tin" hoặc "một tin tổng hợp mỗi ngày" (kèm tên nhóm). |
| BE6 | Trả lời | `maxReminders` áp cho `hoi_tk_treo_gio` trong MỘT chu kỳ hỏi: hỏi tối đa `maxReminders` lần, cách nhau `remindEveryDays` ngày, rồi dừng. Khi học viên trả lời "chưa có", hỏi lại một lần sau `hoiLaiTkDays` ngày và mở chu kỳ mới (lại tối đa `maxReminders` lần); số chu kỳ KHÔNG giới hạn cho tới khi học viên có tài khoản, hoặc nhân viên đánh dấu "đã cấp". Đổi `maxReminders` 5 → 3 thì mỗi chu kỳ chỉ còn 3 lần. |
| BE7 | Xong | Màn "Xem trước khi chạy thật" (CMS) và `GET /api/n8n-tinh-trang/xem-truoc` (mục dưới). Chỉ đọc, không gửi, không ghi. |
| BE8 | Xong (cảnh báo) | Nhân viên xếp buổi thực hành cho hồ sơ thử: thông báo kết quả có thêm "Lưu ý: đây là HỒ SƠ THỬ, buổi này là buổi thật trên lịch giáo viên (có nhãn THỬ)". Chưa chặn đặt buổi; học viên tự đặt qua link không bị cảnh báo vì n8n cần thử luồng này. |
| BE9 | Xong | Đã có e2e cho `du_dieu_kien_thi` (đủ điều kiện mới có việc; một lần; báo gửi xong thì không trả lại; công tắc tắt thì không trả). |
| BE10 | Đã xong | Tiền ZBS ở "Tình trạng tin theo ngày" tính theo giá từng loại (`giaZbsLoai`); loại không có giá riêng dùng `giaZbs` chung. Nên đối chiếu với số dư thật trên trang ZBS sau vài ngày. |

## Điểm cần chú ý khi sửa báo cáo của n8n
- Phiếu thu thử PT-20261221-172446-9284fd (hồ sơ 4t3h): không cần xóa. Khi 4t3h được đánh dấu hồ sơ thử, phiếu này đã bị loại khỏi Tổng quan và tổng Học phí. Xóa phiếu thu là xóa vĩnh viễn dữ liệu thu tiền, nên giữ lại.
- Một Zalo ID chỉ gắn được cho MỘT học viên (ràng buộc dữ liệu). Với SĐT trùng nhiều hồ sơ, BE không ghi cho tất cả mà báo 409 kèm danh sách hv_id để n8n chọn.
- `chi_oa_bo_qua` của `thong_bao_khac`: tin học phí/đổi lịch vẫn nằm ở hàng đợi "Cần báo Zalo" cho nhân viên xem. Tin học phí nên để `chi_oa` thay vì "bỏ qua".

## API 8: ghi Zalo ID
```json
POST /api/n8n/zalo-id        (header x-schedule-key)
{ "request_id": "req-123456", "sdt": "0955 000 003", "hv_id": "4t3h", "zalo_id": "4203173465690424111", "quan_tam": true, "luc": "2026-12-22T14:55:00+07:00" }
```
- Cần `zalo_id` (dãy số 5–30) và `hv_id` hoặc `sdt`. Khớp theo `hv_id` trước, nếu không có thì 9 số cuối SĐT (ưu tiên học viên đang học). `luc` và `quan_tam` không bắt buộc (mặc định: bây giờ, true).
- Thành công: `200 {"ok": true, "hv_id": "..."}`; gọi lại cùng `request_id` an toàn. Ghi nhận "học viên vừa tương tác OA" (đúng điều kiện cửa sổ 48 giờ).
- `quan_tam: false`: học viên đã bỏ quan tâm OA; API 1/6 ngừng trả `zalo_id` của người đó.
- Lỗi: `400 du_lieu_sai` (zalo_id sai, thiếu hv_id/sdt, quan_tam sai kiểu); `404 khong_thay_hoc_vien`; `409 nhieu_hoc_vien` (SĐT trùng, `message` liệt kê hv_id cần chọn); `409 zalo_id_da_gan` (Zalo ID đã gắn cho học viên khác); `401 sai_khoa`.

## Xem trước khi chạy thật (BE7)
CMS: Cài đặt → Xếp lịch và tích hợp → Tin Zalo qua n8n → Tình trạng tin theo ngày → "Xem trước hôm nay". API (đăng nhập CMS): `GET /api/n8n-tinh-trang/xem-truoc?ngay=YYYY-MM-DD`.
Trả `tong_viec`, `tong_hoc_vien`, `uoc_tinh_zbs_toi_da`, `loai_tat`, `che_do_thu_dang_bat` và `loai[]` gồm `ma`, `ten`, `so_viec`, `so_hoc_vien`, `kenh_gui`, `uoc_tinh_zbs_toi_da`.
- Đếm như khi Môi trường thử đã TẮT (không lọc hồ sơ thử), theo công tắc, kênh và việc `bo_qua` đang có hiệu lực.
- `uoc_tinh_zbs_toi_da`: giả sử MỌI việc đặt `oa_zbs` đều không gửi được qua OA; loại không có giá ZBS thì tính 0.
- Dùng để trả lời Q3/BE7 (số học viên nhận `hoi_tk_treo_gio` và từng loại mời ngày đầu). Nên chạy lại ngay trước ngày chạy thật vì số liệu đổi theo ngày.

## Việc còn lại (không thuộc BE)
- Quản trị: Q2 (áp cấu hình mục 7, `maxReminders` 3), Q3, Q4 (đánh dấu hồ sơ thử), Q5, Q7, Q8, Q9.
- n8n: N1 làm được ngay; N2 dùng endpoint `zalo-id` ở trên; N5 sau khi Q4 xong.
