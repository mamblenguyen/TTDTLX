# Báo cáo BE: học viên tự hủy và đổi lịch qua Zalo (22/12/2026)

Trả lời `YEU-CAU-BE-HOC-VIEN-TU-HUY-DOI-LICH-22-12-2026.md` (L1–L4), làm đủ 3 đợt theo `BAO-CAO-KHA-THI-...`. Quy ước: n8n lo nhắn tin và gọi API, BE chỉ xử lý logic. Chi tiết API: `API-N8N-TU-HUY-LICH.md`. Chỉ THÊM endpoint và trường; không đổi API cũ.
Tính năng mặc định TẮT, chỉ áp cho hồ sơ 4t3h cho tới khi quản trị đổi.

## Kết quả
| Mục | Trạng thái | Nội dung |
|---|---|---|
| L1 `GET /api/n8n/hoc-vien` | Xong | Tra theo `zalo_id` hoặc `sdt`; trả buổi trong 14 ngày tới (gồm buổi thi), `duoc_huy`, `duoc_doi`, `han_huy`, `ly_do_khong`, `ly_do_khong_doi`, `con_lai`, `da_xac_thuc_zalo`, `tinh_nang_bat`, `ho_so_thu` |
| L2 `POST /api/n8n/huy-buoi` | Xong | Hủy theo quy tắc; buổi nhóm chỉ bỏ học viên hủy; rút đề nghị liên kết; báo giáo viên; không báo thừa học viên; ghi lượt; cập nhật sheet; chống gọi lại bằng `request_id` |
| L3 `POST /api/n8n/doi-buoi` | Xong | Hủy buổi cũ + trả link chọn lịch cùng loại; kiểm tra còn khung trống trước khi hủy (không còn thì không hủy); trừ lượt đổi riêng |
| Mở link ép (đợt 3) | Xong | Sau khi đổi, link loại buổi đó được mở trong `doiTrongNgay` ngày kể cả khi quy tắc điều kiện đang khóa; hết hạn tự khóa lại |
| L4 cài đặt CMS | Xong | `tuHuyDoi` trong `GET/PUT /api/n8n-rules` + mục "Học viên tự hủy lịch" ở tab n8n; thống kê tự hủy/đổi trong ngày ở "Tình trạng tin theo ngày" |

## Quy tắc đã chốt (thay đổi so với bản yêu cầu)
1. **Xác thực:** chỉ học viên có Zalo ID đã gắn ĐÚNG với hồ sơ mới tự hủy hoặc đổi được (BE tự kiểm tra, không tin `hv_id` của n8n). Tra bằng SĐT chỉ để xem; `da_xac_thuc_zalo: false` và mọi `duoc_huy`, `duoc_doi` = false. Học viên chưa gắn Zalo ID: n8n chuyển nhân viên xác minh rồi gắn (API 2 hoặc `POST /api/n8n/zalo-id`).
2. **Mã buổi** dùng đúng định dạng API 6 (`dat-<hv_id>-<yyyymmdd>-<hhmm>`), không dùng `dat-123`.
3. **Buổi nhóm** (sân thô, DAT ghép): một người hủy chỉ bỏ người đó khỏi buổi; người còn lại giữ nguyên buổi. Người cuối cùng hủy thì buổi mất.
4. **Không báo thừa học viên:** BE chỉ báo giáo viên; học viên nhận câu trả lời của n8n.
5. **Phạt:** hệ thống không có quy định phạt; chỉ có hạn mức lượt. Giờ học tính theo điểm danh nên hủy buổi chưa học không trừ giờ đã học.
6. Lịch giáo viên và xe trống ngay sau khi hủy (không có bước duyệt, như khi nhân viên hủy).

## Cài đặt (`tuHuyDoi`, mặc định)
`bat` false; `loaiDuocHuy` `dat`, `san_tho`, `sa_hinh`, `cam_ung` (lý thuyết và thi không tự hủy); `huyTruocGio` 12 (0–168); `soLanHuy` 3; `soLanDoi` 3; `doiTrongNgay` 7 (1–30; thực tế khung trống còn bị giới hạn bởi số ngày link cho đăng ký trước); `chiHoSo` `4t3h` (trống = mọi học viên).

## Luồng n8n gợi ý
1. Học viên nhắn OA → n8n gọi L1 theo `zalo_id`. Không tìm được hoặc `da_xac_thuc_zalo: false` → hỏi SĐT, gọi L1 theo `sdt` để xem, rồi chuyển nhân viên xác minh.
2. Gửi tin liệt kê buổi, nút "Hủy" nếu `duoc_huy`, "Đổi" nếu `duoc_doi`; không được thì dùng `ly_do_khong` hoặc `ly_do_khong_doi` làm câu trả lời.
3. Học viên bấm nút xác nhận → gọi L2 hoặc L3 với `request_id` mới cho mỗi lần bấm (gọi lại cùng `request_id` an toàn).
4. Trả lời học viên bằng `message` (đã viết sẵn, xưng "Quý học viên"); L3 kèm `link_chon_lich`. Lỗi 409: trả `message` và chuyển nhân viên.
5. `trang_thai_link: "closed"` sau khi đổi: dùng `ghi_chu_link` nói lý do, chuyển nhân viên xếp giúp.

## Việc chưa có
- Học viên chọn buổi mới ngay trong Zalo (không qua link): chưa làm, theo thống nhất là dùng link.
- Chưa kiểm thử với học viên thật: mới có e2e (12 kịch bản) và dữ liệu thử. Nên thử với 4t3h: gắn Zalo ID, bật `bat`, thử hủy rồi đổi một buổi thật.

## Lưu ý vận hành
- Cần bật tính năng ở CMS (Cài đặt → Xếp lịch và tích hợp → Tin Zalo qua n8n → Loại tin, kênh gửi và mốc nhắc → Học viên tự hủy lịch).
- Bản phát hành thêm bảng `student_self_actions` (đếm lượt, chống trùng); không đổi bảng cũ.
