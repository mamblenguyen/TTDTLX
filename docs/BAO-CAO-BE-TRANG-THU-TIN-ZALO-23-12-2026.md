# Báo cáo BE: trang "Thử tin Zalo" (23/12/2026)

Trả lời `YEU-CAU-BE-TRANG-THU-TIN-ZALO-23-12-2026.md`. Chỉ THÊM trang, API và một ô cài đặt; không đổi API n8n cũ.

## 1. Trang và quyền
- Đường dẫn: `/admin/thu-tin-zalo` (có liên kết "Mở trang thử tin" ở các tab Tin Zalo qua n8n). Có thể mở thẳng với mã: `/admin/thu-tin-zalo?hv=4t3i`.
- Chỉ quản trị cấp cao (SUPER_ADMIN). Người khác bị chặn (trang chuyển về cài đặt; API trả 403).
- Chỉ hồ sơ đã "Đánh dấu hồ sơ thử". Mã khác: báo "Hồ sơ này không phải hồ sơ thử…" và không gửi được.
- Bố cục: ô nhập hv_id + Tải; thẻ học viên (họ tên, SĐT, hạng, trạng thái, giai đoạn, đã gắn Zalo, quan tâm OA, hồ sơ thử, buổi sắp tới); 5 nhóm, 51 tình huống (A01–A23, B01–B08, C01–C04, D01–D10, E01–E06); mỗi dòng có nhãn "Chỉ gửi tin" / "Đổi dữ liệu thật" (đỏ), ô Kênh (Theo cài đặt / Chỉ OA / Ép gửi nhóm nhân viên, không có ép ZBS), nút Xem trước, Gửi thử, ô kết quả (nội dung tin + tên nút, kênh, ok/lỗi, và dữ liệu đã gửi để đối chiếu); nhật ký 20 lần gần nhất.
- Dòng "Đổi dữ liệu thật" (D01, D02, D04, D05, D06, D08, D09): bấm Gửi thử lần đầu hiện nút "Xác nhận gửi (đổi dữ liệu thật)", bấm lần nữa mới gửi. API cũng từ chối nếu thiếu xác nhận.
- D08, D09 chọn một buổi thật của học viên trong danh sách. D10 dùng mã buổi không tồn tại. E01–E05 có câu mẫu sửa được; E06 tự nhập.

## 2. Gọi sang n8n
`POST <địa chỉ webhook trang thử>` — địa chỉ NHẬP TRÊN TRANG (mục "Địa chỉ webhook n8n của trang thử", lưu ở `guiThuWebhook` trong `/api/n8n-rules`), ví dụ `https://n8n-dev.365home.vn/webhook/lich-hoc-gui-thu`. Header `x-schedule-key` (khóa n8n đã lưu ở "Kết nối n8n"). Hết 30 giây không trả lời thì báo lỗi.

Body đúng như yêu cầu:
```json
{ "request_id": "thu-4t3i-A03-1766475600000", "ma_tinh_huong": "A03", "hv_id": "4t3i", "zalo_id": "636838079347192888",
  "nhom": "viec", "xem_truoc": true, "kenh_ep": "", "viec": { "…": "1 phần tử viec[] đúng khuôn API 1" } }
```
- `nhom`: `viec` | `buoi_hoc` | `xac_nhan` | `nut` | `tin`; chỉ gửi trường của nhóm đó.
- `zalo_id`: Zalo ID đã gắn và còn quan tâm OA (rỗng nếu chưa có).
- `kenh_ep`: `""` | `chi_oa` | `nhom`.
- Trang hiện nguyên phản hồi n8n (`ok`, `da_gui`, `kenh`, `loi`, `tin[]` với `den`, `text`, `nut`). n8n trả lỗi HTTP thì trang hiện `loi` nếu có.

## 3. Dữ liệu từng nhóm
**A (`viec`)**: đúng khuôn phần tử `viec[]` của API 1 (`ma_viec`, `loai`, `doi_tuong`, `hv_id`, `ho_ten`, `sdt`, `zalo_id`, `hang`, `lan`, `du_lieu`, `ho_so_thu`, `kenh_gui` theo cài đặt). `ma_viec` dạng `<loai>:<hv>:thu-a03-<5 ký tự>` (không cần báo API 2).
- Dữ liệu thật của hồ sơ: link chọn lịch và hạn link thật (A03 sân thô, A04 sa hình, A05 cảm ứng dùng link sa hình, A06 DAT kèm km/giờ thật), tên đăng nhập CCCD và mật khẩu như API 1 (A07; A08 thêm `hoi_lai: true`, `tra_loi_truoc: "chua_co"`, `lan: 2`), `hoc_san_tho` (A09 true, A10 false + `ngay_ly_thuyet_dau`), giấy tờ thiếu thật (A15, đủ thì danh sách mẫu), hạn giấy khám thật hoặc +20 ngày (A16), lịch thi thật hoặc mẫu (A18), thông tin bằng thật hoặc mẫu (A21), số tiền còn nợ thật (A14), buổi thật sắp tới (A13, có `ma_buoi`).
- A01 `lan: 1`, A02 `lan: 3` (theo khuôn API 1 dùng trường `lan`).
- A11/A12: `thong_bao` với `cac_tin[].tieu_de = "Nhắc tiến độ học"`, kèm `tinh_trang` (`vang_buoi` / `cham_tien_do`) và `con_thieu` (mục học còn thiếu thật).
- A19/A20: `ket_qua` là `dat` / `khong_dat` (đúng khuôn API 1; yêu cầu ghi `chua_dat`), A20 `noi_dung_rot: ["Sa hình"]`.
- A22/A23: `doi_tuong: "nhom"`; A23 khuôn `canh_bao_tien_do` (`kenh_gui` rỗng như API 1).

**B (`buoi_hoc`)**: `{ ngay, kenh_gui (theo nhac_buoi_hoc), buoi: [...] }`, mỗi buổi đúng khuôn phần tử `buoi[]` của API 6 (có `tin_nhan` soạn sẵn). Dùng buổi thật sắp tới cùng loại nếu có, không thì buổi mẫu ngày mai (không lưu vào lịch); có thêm trường `buoi_mau` (true = mẫu). B02 có địa chỉ lớp (địa điểm lý thuyết trực tiếp ở cài đặt), B01 có link lớp, B07 có giấy tờ mang theo, B08 gồm 2 buổi (lý thuyết online + DAT).

**C (`xac_nhan`)**: đúng body webhook `lich-hoc-xac-nhan` đang chạy (C01 `dang_ky`/`link`, C02 `doi`/`link` có `buoi_cu` và `buoi_moi`, C03 `huy`/`nhan_vien`, C04 `huy`/`zalo`). Dùng buổi thật nếu có, không thì buổi mẫu. Không tạo hoặc đổi buổi thật.

**D (`nut`)**: chuỗi nút: `#LH LT ONLINE <hv>`, `#LH LT TRUCTIEP <hv>`, `#LH TK DACO <hv>`, `#LH TK CHUACO <hv>`, `#LH TG XONG <hv>`, `#LH TG HOTRO <hv>`, `#LH HUY <ma_buoi> <hv>`, `#LH DOI <ma_buoi> <hv>`, D10 `#LH HUY dat-<hv>-20000101-0000 <hv>`. D03 gửi lại `#LH LT ONLINE <hv>`. Thay đổi dữ liệu (nếu có) do n8n thực hiện qua WF8 như thật.

**E (`tin`)**: câu chữ học viên nhắn (tối đa 1000 ký tự).

## 4. Quy tắc đã đảm bảo
- Trang thử không gọi API 2, không ghi "đã gửi", không đổi bộ đếm nhắc lại (đã kiểm: bảng việc đã gửi không thay đổi).
- Bỏ qua mốc ngày, thứ tự ưu tiên và công tắc loại tin; chỉ chặn hồ sơ không phải hồ sơ thử.
- Không lưu buổi mẫu, link mẫu vào lịch thật. Không in khóa ra trang.
- Nhật ký: mỗi lần bấm ghi thời gian, người bấm, hv_id, mã tình huống, xem trước/gửi thử, kênh ép, ok/lỗi, kênh n8n trả, lỗi (nhật ký hoạt động, mục `thu-tin-zalo`).

## 5. Việc cần làm để dùng
1. n8n dựng workflow "[LỊCH HỌC] 14. Gửi thử từ trang BE" nhận webhook trên và trả JSON như mục 2.
2. Quản trị cấp cao mở `/admin/thu-tin-zalo`, nhập địa chỉ webhook ở mục "Địa chỉ webhook n8n của trang thử", Lưu.
3. Đánh dấu "hồ sơ thử" cho 4t3i nếu chưa (nút trên hồ sơ), rồi nhập `4t3i` → Tải → Xem trước từng dòng.
