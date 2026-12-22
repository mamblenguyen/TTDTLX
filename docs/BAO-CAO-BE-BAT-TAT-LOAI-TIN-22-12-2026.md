# Báo cáo BE: bật/tắt từng loại tin và chuẩn bị chạy thật (22/12/2026)

Trả lời hai yêu cầu `YEU-CAU-BE-BAT-TAT-LOAI-TIN-22-12-2026.md` (B1–B3) và `YEU-CAU-BE-HOAN-THIEN-BAT-TAT-22-12-2026.md` (C1–C7).
Phát hành: PR #255 (gộp vào `dev`), phát hành `production` bằng PR #256. Quy ước cũ giữ nguyên (`x-schedule-key`, API 1/2/6). Chỉ THÊM trường và giá trị.
Kiểm thử: unit 533, e2e 466 (13 bộ, có `n8n-bat-tat.e2e-spec.ts`), web 33, `next build` đạt.

## 1. Phân vai
- BE (`loaiBat` ở CMS) quyết định loại tin nào được tạo. n8n (sheet CẤU HÌNH, mục 5) quyết định kênh gửi của tin đã tạo.
- Tắt một loại thì API 1/6 không trả loại đó và loại đó không tham gia quy tắc "một việc mỗi học viên mỗi ngày".

## 2. Công tắc từng loại tin (B1, C1)
CMS: Cài đặt → Sân thô → tab n8n → "Loại việc n8n được nhận". API: `GET/PUT /api/n8n-rules`, trường `loaiBat` (PUT gửi từng phần được, thiếu khóa thì giữ giá trị đang lưu).

| Mã | Mặc định | Ghi chú |
|---|---|---|
| moi_ly_thuyet, moi_san_tho, hoi_treo_gio, moi_dat, het_han_giay_to, thong_bao | BẬT | |
| hoi_tk_treo_gio | BẬT | cần cả `tkTreoGio.enabled` (và link) |
| canh_bao_tien_do | BẬT | cần cả `progressAlert` + gửi nhóm nhân viên qua Zalo |
| nhac_buoi_hoc | BẬT | tắt thì API 6 trả `buoi: []` |
| buoi_ly_thuyet, buoi_san_tho, buoi_dat | BẬT | tắt từng loại buổi ở API 6 |
| moi_sa_hinh, moi_cam_ung, bo_sung_ho_so, kham_suc_khoe_het_han | TẮT | |
| du_dieu_kien_thi, bao_lich_thi, ket_qua_thi, nhan_bang | TẮT | |
| buoi_sa_hinh, buoi_cam_ung, buoi_thi | TẮT | |

- Một việc chỉ được tạo khi CẢ HAI công tắc (nếu có công tắc cũ) đều bật.
- API 1 trả thêm `loai_tat: ["..."]` (mọi loại đang tắt) để n8n ghi log.
- Thứ tự ưu tiên khi một học viên có nhiều việc cùng ngày: bo_sung_ho_so > kham_suc_khoe_het_han > moi_ly_thuyet > moi_san_tho > moi_sa_hinh > hoi_tk_treo_gio > hoi_treo_gio > moi_cam_ung > moi_dat. Việc thi, bằng, giấy tờ, thông báo là việc riêng, không nằm trong quy tắc này.

**Hiện trạng `hoi_tk_treo_gio` (câu hỏi cho n8n):** đang chạy cho MỌI học viên đủ điều kiện vì ô "Chỉ áp cho hồ sơ" để trống (do người khác bật; báo cáo cũ ghi tắt là sai).

## 3. Bật lại một loại không gửi bù (B1, C2)
Khi một loại chuyển TẮT → BẬT, hệ thống ghi mốc `batTu`. Từ đó:
- `thong_bao`, `canh_bao_tien_do`: chỉ tin tạo sau mốc bật.
- `ket_qua_thi`: chỉ kết quả cập nhật sau mốc bật và trong 3 ngày gần nhất.
- `nhan_bang`: chỉ bằng được đánh dấu "đã về" sau mốc bật.
- `bao_lich_thi`: chỉ đợt thi từ hôm nay trở đi (đợt đã qua không bao giờ trả).
- Các việc theo tiến độ (mời lý thuyết, sân thô, sa hình, DAT, treo giờ, bổ sung hồ sơ, giấy khám, đủ điều kiện thi) tính theo điều kiện TẠI THỜI ĐIỂM gọi, không có việc tích lũy; mỗi học viên tối đa một việc mỗi ngày. Nên tắt 3 ngày rồi bật lại, mỗi học viên đủ điều kiện nhận đúng 1 việc.
- Tắt một loại thì xóa mốc của loại đó.

## 4. API 2 nhận `bo_qua` (B2, C3)
```json
POST /api/n8n/da-gui
{ "request_id": "req-123456", "ma_viec": "moi_san_tho:4t3h:1", "hv_id": "4t3h", "trang_thai": "bo_qua", "ly_do": "khong_quan_tam_oa" }
```
- `ly_do`: `tat_trong_n8n` | `khong_quan_tam_oa` | `khong_co_zalo`. Sai `ly_do` hoặc `trang_thai` khác `bo_qua` → 400 `du_lieu_sai`. Không cần `kenh`, `ok`. Trả `{ "ok": true }`; gọi lại cùng `request_id` an toàn.
- Dùng được cho `ma_viec` (API 1) và `ma_buoi` (API 6).
- Trong `boQuaNgay` ngày (mặc định 7; chỉnh ở CMS, 1–60): việc đó không trả lại, và với việc theo tiến độ của học viên thì LOẠI việc đó bị bỏ qua để việc xếp kế tiếp được chọn (không chặn các tin khác). Hết hạn mà học viên còn đúng điều kiện thì việc xuất hiện lại.
- Việc báo một lần (`du_dieu_kien_thi`, `bao_lich_thi`, `ket_qua_thi`, `nhan_bang`): `bo_qua` = đã xử lý xong, không trả lại sau 7 ngày.
- Việc đã báo gửi thành công thì `bo_qua` không đè lại. Báo gửi lại sau đó (ok=true) vẫn ghi nhận bình thường.
- CMS hiển thị trạng thái "Bỏ qua" kèm lý do.

## 5. Tình trạng tin theo ngày (B3, C7)
CMS: Cài đặt → n8n → "Tình trạng tin theo ngày". API (đăng nhập CMS, nhân viên văn phòng): `GET /api/n8n-tinh-trang?ngay=YYYY-MM-DD` (mặc định hôm nay, sai định dạng → 400).
Trả `ngay`, `tong_zbs`, `don_gia_zbs`, `tong_tien_zbs`, `loai[]`. Mỗi loại: `ma`, `ten`, `tat`, `dem` và `ds` theo 5 trạng thái:
- `da_oa`, `da_zbs` (tính phí), `gui_tay` (kênh `gui_tay` hoặc `nhom`), `bo_qua` (kèm lý do ở `ghi_chu`), `cho_gui` (việc đang chờ n8n, kể cả học viên chưa nhận được tin).
- Mỗi dòng: `ten`, `ma_ho_so`, `sdt`, `ghi_chu`; tối đa 200 dòng mỗi ô. Loại đang tắt hiện nhãn "Đang tắt".
- Đơn giá ZBS cấu hình ở `giaZbs` (đồng/tin, 0–5000, mặc định 400) trong `/api/n8n-rules`; số tiền chỉ là ước tính.

## 6. Hồ sơ thử và chế độ thử (C4)
1. Chế độ thử của BE là "Môi trường thử" (`test_env`), đang BẬT, giới hạn hồ sơ 4t3h. Khi bật, API 1 và 6 chỉ trả hồ sơ thử (`che_do_thu: true`). Tắt ở Cài đặt → Lịch gửi thông báo thì trả cho mọi học viên.
2. Cờ `ho_so_thu` có ở mọi việc có học viên (API 1) và mọi buổi (API 6). Đánh dấu bằng nút "Đánh dấu hồ sơ thử" trong hồ sơ học viên, hoặc `POST /api/students/ho-so-thu {ids:[...], on:true}`. **Chưa đánh dấu 4t3h, 4t35 và hồ sơ "Test"** (ghi dữ liệu thật; chờ nhân viên bấm nút hoặc yêu cầu BE làm).
3. Hồ sơ thử bị loại khỏi Tổng quan (doanh thu, đếm hồ sơ mới, nợ trễ) và tổng Học phí. Lịch giáo viên hiện nhãn "THỬ" (trường `thu: true`). **Chưa làm:** chặn hoặc cảnh báo khi hồ sơ thử đặt buổi học thật.

## 7. Bảo mật (C5)
`GET /api/n8n-rules` không còn trả mật khẩu treo giờ: `tkTreoGio.matKhau` luôn `""`, kèm `coMatKhau: true`. Lưu để trống thì giữ mật khẩu đang lưu; nhập giá trị mới thì đổi. Ô mật khẩu ở CMS là ô ẩn. `du_lieu.mat_khau` của việc `hoi_tk_treo_gio` (API 1) giữ nguyên vì tin gửi học viên cần.

## 8. Kiểm thử (C6)
Đã có e2e: `da_nhac_qua_app` (đúng buổi, đúng học viên), `moi_sa_hinh`, `moi_cam_ung` (kèm chuyển sang việc kế tiếp khi `bo_qua`), `ket_qua_thi` (không gửi bù, chỉ trong 3 ngày, `bo_qua` xong luôn), `nhan_bang`, `bao_lich_thi`, `bo_sung_ho_so`, công tắc từng loại (tắt thì không trả, bật lại không gửi bù), `bo_qua` (hợp lệ, sai, hết hạn, đè), tình trạng theo ngày, ẩn mật khẩu.
**Chưa có e2e riêng:** `du_dieu_kien_thi` (dựng học viên đủ điều kiện thi phức tạp) — nên thử bằng hồ sơ thật khi bật.

## 9. Trả lời câu hỏi mở của n8n
1. Công tắc đặt ở CMS (đã làm), không đọc từ sheet.
2. Tin đẩy qua app (push 18:00): CHƯA có công tắc riêng. Để tránh trùng tin Zalo 19h, n8n dùng trường `da_nhac_qua_app` của API 6 (true = học viên đã được nhắc qua app cho đúng buổi đó) để quyết định bỏ qua hay gửi.
3. `muc_uu_tien`: chưa làm. Hiện thứ tự ưu tiên cố định như mục 2; nếu cần chỉnh theo từng loại, báo BE.

## 10. Việc cần làm tiếp
- n8n: gọi API 2 với `trang_thai: "bo_qua"` cho việc không gửi; đọc `loai_tat` để ghi log; dùng `ho_so_thu` thay lọc theo SĐT sau khi nhân viên đánh dấu hồ sơ.
- Nhân viên/BE: đánh dấu hồ sơ thử cho 4t3h, 4t35 và hồ sơ "Test"; quyết định có giới hạn `hoi_tk_treo_gio` bằng "Chỉ áp cho hồ sơ" hay không.
- Bật từng loại mới ở CMS khi n8n sẵn sàng; tắt "Môi trường thử" khi chạy thật.
