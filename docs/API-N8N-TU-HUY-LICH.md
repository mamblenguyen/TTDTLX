# n8n: học viên tự hủy và đổi buổi qua Zalo (L1–L4)

Tiền tố `/api/n8n/`, header `x-schedule-key`. Mặc định TẮT.

## Điều kiện tự hủy
- Bật ở CMS: Cài đặt → Xếp lịch và tích hợp → Tin Zalo qua n8n → "Loại tin, kênh gửi và mốc nhắc" → mục "Học viên tự hủy lịch" (`GET/PUT /api/n8n-rules`, khóa `tuHuyDoi`, gửi từng phần được).
- `tuHuyDoi`: `bat` (false), `loaiDuocHuy` (`dat`, `san_tho`, `sa_hinh`, `cam_ung`), `huyTruocGio` (12), `soLanHuy` (3), `soLanDoi` (3, dùng cho L3), `doiTrongNgay` (7, dùng cho L3), `chiHoSo` (mặc định `4t3h`; để trống = mọi học viên).
- Học viên phải có Zalo ID đã gắn ĐÚNG với hồ sơ (API 2 hoặc `POST /api/n8n/zalo-id`). Tra bằng SĐT chỉ để xem, không tự hủy được.
- Buổi thi và lý thuyết không tự hủy. Buổi đã điểm danh hoặc đã bắt đầu không hủy được.

## L1. Tra học viên và buổi sắp tới
`GET /api/n8n/hoc-vien?zalo_id=...` hoặc `?sdt=...` (có cả hai thì ưu tiên `zalo_id`; SĐT trùng nhiều hồ sơ → `409 nhieu_hoc_vien` kèm danh sách hv_id; không có → `404 khong_thay_hoc_vien`; thiếu cả hai → `400 du_lieu_sai`). Chỉ học viên Đang học hoặc Chờ thi. Môi trường thử bật thì chỉ hồ sơ thử.
```json
{ "hv_id": "4t3h", "ho_ten": "...", "hang": "B", "ho_so_thu": true, "da_xac_thuc_zalo": true, "tinh_nang_bat": true,
  "con_lai": { "huy": 2, "doi": 3 },
  "buoi": [ { "ma_buoi": "dat-4t3h-20261224-0700", "loai": "dat", "ten_loai": "DAT", "ngay": "2026-12-24", "bat_dau": "07:00", "ket_thuc": "08:00",
    "dia_diem": "...", "giao_vien": "...", "xe": "...", "duoc_huy": true, "duoc_doi": false,
    "han_huy": "2026-12-23T19:00:00+07:00", "ly_do_khong": "", "ly_do_khong_doi": "Tính năng đổi lịch qua Zalo chưa mở. ..." } ] }
```
- `buoi`: các buổi từ bây giờ đến 14 ngày tới, sắp theo thời gian (gồm cả buổi thi). `ma_buoi` cùng định dạng API 6 (`dat-`, `st-`, `sh-`, `cu-`, `lt-`, `thi-`).
- `ly_do_khong`: câu gửi thẳng cho học viên khi `duoc_huy = false`.

## L2. Hủy một buổi
```json
POST /api/n8n/huy-buoi
{ "request_id": "huy-...", "hv_id": "4t3h", "ma_buoi": "dat-4t3h-20261224-0700", "zalo_id": "636838079347192888", "ly_do": "bận việc riêng", "nguon": "zalo" }
```
`200`: `{ ok, ma_buoi, con_lai, link_chon_lich, trang_thai_link ("open"|"closed"|""), ghi_chu_link, message }`. Gọi lại cùng `request_id` trả lại kết quả cũ, không hủy lần hai. `link_chon_lich` là link đăng ký cùng loại; `trang_thai_link: "closed"` thì `ghi_chu_link` nêu lý do (chuyển nhân viên xếp giúp).
Lỗi (`{code, message}`, `message` gửi thẳng được cho học viên; đều 409 trừ ghi chú): `tinh_nang_tat`, `chua_xac_thuc` (Zalo ID chưa gắn đúng hồ sơ), `loai_khong_duoc_huy`, `qua_han_huy`, `het_luot`, `da_dien_ra`, `da_huy`; `404 khong_thay_buoi`, `404 khong_thay_hoc_vien`; `400 du_lieu_sai`.

BE làm khi hủy: xóa buổi (buổi NHÓM chỉ bỏ học viên này, người còn lại giữ nguyên buổi); rút đề nghị liên kết (buổi tự xếp qua link, đề nghị đổi giờ đang chờ); trả lịch giáo viên và xe; cập nhật sheet LLV; báo giáo viên qua ứng dụng; ghi nhật ký và bảng lượt. KHÔNG báo thừa học viên (học viên nhận câu trả lời của n8n).

## L3. Đổi một buổi
```json
POST /api/n8n/doi-buoi
{ "request_id": "doi-...", "hv_id": "4t3h", "ma_buoi": "dat-4t3h-20261224-0700", "zalo_id": "636838079347192888", "ly_do": "", "nguon": "zalo" }
```
Đổi = hủy buổi cũ + học viên tự chọn buổi mới bằng link. Giống L2 (cùng điều kiện, cùng lỗi), khác:
- Trừ lượt `doi` (không trừ lượt `huy`); L1 trả `duoc_doi` theo lượt đổi còn lại, `ly_do_khong_doi` là câu gửi học viên khi không đổi được.
- Trước khi hủy, BE kiểm tra còn khung trống cùng loại trong `doiTrongNgay` ngày tới. Không còn → `409 khong_co_lich_trong` và KHÔNG hủy buổi cũ, không trừ lượt.
- `link_chon_lich` dùng được `doiTrongNgay` ngày (`han_link`). Link được MỞ cho loại buổi vừa đổi kể cả khi quy tắc điều kiện đang khóa (ví dụ DAT do nhân viên xếp khi học viên chưa xong lý thuyết); hết `doiTrongNgay` ngày thì khóa lại như cũ. Số buổi chọn được vẫn bị giới hạn bởi số buổi còn thiếu của chương trình học.
- Nếu link vẫn đóng (`trang_thai_link: "closed"`) thì `ghi_chu_link` nêu lý do; n8n chuyển nhân viên xếp giúp.

`200`: `{ ok, ma_buoi, con_lai, link_chon_lich, han_link, trang_thai_link, ghi_chu_link, message }`.

## CMS
"Tình trạng tin theo ngày" có dòng đếm số buổi học viên tự hủy/đổi trong ngày (`tu_huy_doi` ở `GET /api/n8n-tinh-trang`).
