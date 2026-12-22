# n8n: việc mới và thay đổi (yêu cầu BE 22/12)

Quy ước cũ giữ nguyên: `GET /api/n8n/viec-can-nhan` (API 1), `GET /api/n8n/buoi-hoc` (API 6), `POST /api/n8n/da-gui` (API 2), khóa `x-schedule-key`. Chỉ THÊM trường/loại, không đổi trường cũ.

## Công tắc loại việc (R9)
CMS → Cài đặt → Sân thô → "Mốc nhắc việc cho n8n" → "Loại việc n8n được nhận". Tắt thì n8n không nhận loại đó. Loại cũ mặc định BẬT, loại mới mặc định TẮT. `GET /api/n8n-rules` trả thêm `loaiBat` và `treoGioSauLyThuyetNgay` (mặc định 30).

Mỗi học viên mỗi ngày chỉ có MỘT việc mời/nhắc, theo thứ tự: bo_sung_ho_so > kham_suc_khoe_het_han > moi_ly_thuyet > moi_san_tho > moi_sa_hinh > hoi_tk_treo_gio > hoi_treo_gio > moi_cam_ung > moi_dat. Chỉ học viên Đang học / Chờ thi (việc thi và bằng: trừ Bảo lưu, Nghỉ, Lưu trữ).

Mọi việc có học viên đều có `ho_so_thu` (true/false).

## Việc mới (`loai`, `ma_viec`, `du_lieu`)
| loai | ma_viec | du_lieu |
|---|---|---|
| moi_sa_hinh | `moi_sa_hinh:<hv>:<lan>` | da_hoc, da_xep, can, link, han_link |
| moi_cam_ung | `moi_cam_ung:<hv>:<lan>` | gio_da_hoc, gio_can, link, han_link (dùng chung link sa hình) |
| bo_sung_ho_so | `bo_sung_ho_so:<hv>:<lan>` | giay_to_thieu[] |
| kham_suc_khoe_het_han | `kham_suc_khoe_het_han:<hv>:<lan>` | han |
| du_dieu_kien_thi | `du_dieu_kien_thi:<hv>:1` | giấy tờ mang theo mặc định |
| bao_lich_thi | `bao_lich_thi:<hv>:e<id>-<hash>` | loai_thi, ngay, gio, dia_diem, diem_don, giay_to_mang_theo[] |
| ket_qua_thi | `ket_qua_thi:<hv>:r<id>` | loai_thi, lan_thi, ket_qua (dat/khong_dat), noi_dung_rot[], huong_dan_thi_lai |
| nhan_bang | `nhan_bang:<hv>:1` | ngay_nhan_tu, dia_diem, giay_to_mang_theo[] |

Việc thi và bằng báo MỘT lần (báo đã gửi thì không trả lại). Kết quả thi chỉ trong 3 ngày.

## Chỉnh sửa việc cũ
- `hoi_treo_gio`: học viên KHÔNG học sân thô được hỏi sau `treoGioSauLyThuyetNgay` ngày kể từ buổi lý thuyết đầu; thêm `ngay_ly_thuyet_dau`.
- `moi_dat`: `du_lieu` thêm km_da_chay, gio_da_hoc, gio_dem_da_hoc, gio_so_tu_dong_da_hoc, gio_so_tu_dong_can.
- `thong_bao`: tin lịch đã qua giờ bắt đầu, hoặc tin "đã xếp" của buổi đã hủy, không còn được gộp vào việc.

## API 6 (buổi học)
Thêm `loai`: `sa_hinh`, `cam_ung`, `thi` (mã buổi `sh-`, `cu-`, `thi-`); thêm trường `da_nhac_qua_app` (học viên đã được nhắc qua ứng dụng) và `ho_so_thu`. Buổi thi có `loai_thi`, `giay_to_mang_theo`.

## Điều kiện mở link (R1, R7)
- Hồ sơ chưa có lịch lý thuyết: link thực hành ĐÓNG (`state: closed`). Cài đặt → Sân thô → "Hồ sơ chưa có lịch lý thuyết" cho phép về "Vẫn mở như trước".
- Link DAT (và `moi_dat`) chỉ mở khi: xong lý thuyết; nếu đã đăng ký sân thô thì xong sân thô (có thể tắt ở cài đặt); mục học online treo giờ (nếu có) đã được nhân viên xác nhận.

## Hồ sơ thử (R6)
`POST /api/students/ho-so-thu {ids:[…], on:true|false}` (nhân viên văn phòng); nút "Đánh dấu hồ sơ thử" ở hồ sơ học viên. Hồ sơ thử không tính vào Tổng quan và tổng Học phí.

## Dữ liệu thi và bằng (R13)
- Tạo đợt sát hạch: thêm ô tùy chọn loại kỳ thi, giờ, điểm đón, giấy tờ mang theo.
- `POST /api/students/:id/bang-ve {on, nhanTu:'YYYY-MM-DD', diaDiem, giayTo}`: ghi nhận bằng đã về (nút "Bằng đã về" ở hồ sơ học viên); `on:false` để bỏ.
