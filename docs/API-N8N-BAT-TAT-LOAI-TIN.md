# n8n: bật/tắt từng loại tin, báo "bỏ qua", tình trạng tin (22/12)

Chỉ THÊM trường/giá trị; quy ước cũ giữ nguyên.

## B1. Công tắc từng loại tin
CMS → Cài đặt → Sân thô → n8n → "Loại việc n8n được nhận" (`GET/PUT /api/n8n-rules`, trường `loaiBat`).
Mã thêm so với bản trước: `hoi_tk_treo_gio`, `nhac_buoi_hoc`, `canh_bao_tien_do` (mặc định bật; hai loại có công tắc riêng thì phải bật cả hai).
- API 1 không trả việc của loại đang tắt và trả thêm `loai_tat: ["..."]`.
- API 6 trả `buoi: []` khi `nhac_buoi_hoc` tắt.
- Bật lại một loại KHÔNG gửi bù: tin `thong_bao`, `canh_bao_tien_do`, kết quả thi, nhận bằng tạo trước lúc bật bị bỏ; các việc theo tiến độ vốn tính theo điều kiện hiện tại nên chỉ xuất hiện khi học viên còn đúng điều kiện.
- Loại mới của đợt trước (sa hình, thi…) vẫn mặc định TẮT; các loại cũ mặc định BẬT.

## B2. API 2 nhận "bỏ qua"
```json
POST /api/n8n/da-gui
{ "request_id": "...", "ma_viec": "moi_san_tho:4t3h:1", "hv_id": "4t3h", "trang_thai": "bo_qua", "ly_do": "tat_trong_n8n" }
```
`ly_do`: `tat_trong_n8n` | `khong_quan_tam_oa` | `khong_co_zalo` (sai thì 400 `du_lieu_sai`). Không cần `kenh`, `ok`. Trả `{ "ok": true }`; gọi lại cùng `request_id` an toàn.
- Việc đó không trả lại trong `boQuaNgay` ngày (mặc định 7, chỉnh ở CMS, 1–60). Hết hạn mà học viên còn đúng điều kiện thì việc xuất hiện lại.
- Dùng được cho cả `ma_viec` của API 1 và `ma_buoi` của API 6.
- Việc đã báo gửi thành công thì `bo_qua` không đè lại.

## B3. Tình trạng tin theo ngày
`GET /api/n8n-tinh-trang?ngay=YYYY-MM-DD` (nhân viên văn phòng, đăng nhập CMS). Trả `tong_zbs` và từng loại: `ma`, `ten`, `tat`, `dem` và `ds` theo `da_oa`, `da_zbs`, `gui_tay`, `bo_qua`, `cho_gui`; mỗi dòng gồm `ten`, `ma_ho_so`, `sdt`, `ghi_chu` (tối đa 200 dòng mỗi ô). Giao diện: Cài đặt → n8n → "Tình trạng tin theo ngày".

## Bổ sung (yêu cầu hoàn thiện)
- `loaiBat` thêm `buoi_ly_thuyet`, `buoi_san_tho`, `buoi_dat` (API 6, mặc định BẬT). `hoi_tk_treo_gio` và `canh_bao_tien_do` cần bật ở CẢ `loaiBat` và công tắc cũ (`tkTreoGio.enabled`, `progressAlert`).
- `bo_qua`: học viên có việc bị bỏ qua thì việc xếp kế tiếp được chọn (không chặn các tin khác) trong `boQuaNgay` ngày. Việc báo một lần (thi, bằng): `bo_qua` = đã xử lý xong, không trả lại.
- `GET /api/n8n-rules` KHÔNG trả mật khẩu treo giờ (`tkTreoGio.matKhau` = `""`, `coMatKhau: true`); lưu để trống thì giữ mật khẩu cũ. `du_lieu.mat_khau` của việc `hoi_tk_treo_gio` giữ nguyên.
- `giaZbs` (đồng/tin, mặc định 400): `GET /api/n8n-tinh-trang` trả thêm `don_gia_zbs`, `tong_tien_zbs`.
- Lịch giáo viên: buổi có hồ sơ thử hiện nhãn "THỬ" (`thu: true`).
