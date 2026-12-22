# n8n: kênh gửi từng loại tin do CMS quyết định (22/12)

Chỉ THÊM trường. CMS là nơi chỉnh chính: Cài đặt → Sân thô → tab n8n → "Loại việc n8n được nhận" (mỗi loại có ô bật/tắt và ô chọn kênh).

## Giá trị kênh (`kenh_gui`)
| Giá trị | Ý nghĩa |
|---|---|
| `oa_zbs` | OA miễn phí; không gửi được thì ZBS theo SĐT (tốn phí, chỉ loại có mẫu ZBS); vẫn không được thì nhân viên gửi tay |
| `chi_oa` | Chỉ OA miễn phí; không gửi được thì nhân viên gửi tay |
| `chi_oa_bo_qua` | Chỉ OA miễn phí; không gửi được thì bỏ qua (báo API 2 `trang_thai: "bo_qua"`) |

"Tắt" không phải một kênh: tắt là bỏ công tắc loại tin (`loaiBat`), khi đó API không trả loại đó.

## API 1 và API 6
- API 1 `GET /api/n8n/viec-can-nhan`: mỗi việc có `kenh_gui`. `thong_bao`: nếu mọi tin trong việc là tin tiến độ ("Nhắc tiến độ học") thì lấy kênh `thong_bao_tien_do`, có bất kỳ tin khác thì lấy `thong_bao_khac`. Việc báo nhóm nhân viên (`het_han_giay_to`, `canh_bao_tien_do`) có `kenh_gui: ""`.
- API 6 `GET /api/n8n/buoi-hoc`: `kenh_gui` ở cấp gốc, lấy theo `nhac_buoi_hoc` (có cả khi `buoi` rỗng).
- n8n ưu tiên `kenh_gui` của BE; chỉ khi không có trường này mới đọc sheet.

## Cài đặt (`GET/PUT /api/n8n-rules`, quản trị)
- `kenhGui`: `{ "<khóa>": "oa_zbs|chi_oa|chi_oa_bo_qua" }`. PUT gửi từng phần được, thiếu khóa thì giữ giá trị đang lưu, giá trị lạ bị bỏ qua. Khóa: moi_ly_thuyet, moi_san_tho, moi_dat, moi_sa_hinh, moi_cam_ung, hoi_treo_gio, hoi_tk_treo_gio, bo_sung_ho_so, kham_suc_khoe_het_han, du_dieu_kien_thi, bao_lich_thi, ket_qua_thi, nhan_bang, thong_bao_tien_do, thong_bao_khac, nhac_buoi_hoc.
- Mặc định: `oa_zbs` cho moi_ly_thuyet, moi_san_tho, moi_dat; `chi_oa` cho các khóa còn lại.
- `giaZbsLoai` (đồng/tin, 0–5000, gửi từng phần được): moi_ly_thuyet 500, moi_san_tho 400, moi_dat 400, nhac_buoi_hoc 300, thong_bao_tien_do 300, hoi_tk_treo_gio 500. Chỉ để ước tính chi phí ở "Tình trạng tin theo ngày" (`tong_tien_zbs` tính theo giá từng loại, loại không có giá riêng dùng `giaZbs` chung).

## Giao diện
Nút "Tất cả chỉ OA (không tốn phí)" (bấm xong nhớ Lưu). Trang Cài đặt → Thông báo → Lịch gửi tự động có liên kết sang tab n8n; tab n8n hiện trạng thái Môi trường thử (bật cho hồ sơ nào) và liên kết sang nơi bật/tắt.
