# BE trả lời: gỡ Zalo ID khi xóa hồ sơ (24/12/2026)

Trả lời yêu cầu `YEU-CAU-BE-GO-ZALO-ID-KHI-XOA-HO-SO-24-12-2026`.

| Mã | Trạng thái | Chi tiết |
|---|---|---|
| Z1 | **Đã làm trên production** | Đã gỡ Zalo ID `636838079347192888` khỏi hồ sơ đã xóa 224334 (liên hệ #1, nay chưa gắn hồ sơ nào). Đã rà toàn bộ: đây là **liên kết mồ côi duy nhất**. Bước tiếp theo: n8n gọi lại `POST /api/n8n/zalo-id` `{hv_id: "4t3j", zalo_id: "636838079347192888"}`, kỳ vọng 200; sau đó `GET hoc-vien?zalo_id=…` trả 4t3j |
| Z2 | Đã code, kiểm thử đạt (lên production theo PR ghi bên dưới) | Xóa vĩnh viễn hồ sơ: Zalo ID của hồ sơ đó được gỡ trong cùng giao dịch xóa. Liên hệ Zalo vẫn giữ (chưa gắn ai), hồ sơ mới cùng người gắn lại được ngay |
| Z3 | Đã code, kiểm thử đạt | `POST /api/n8n/zalo-id` và API 2 (khi n8n gửi kèm `zalo_id`): Zalo ID đang gắn hồ sơ khác vẫn **được chuyển** sang hồ sơ mới khi: (a) hồ sơ cũ **đã bị xóa**; hoặc (b) hồ sơ cũ đang **Lưu trữ** hoặc **Nghỉ** và **cùng 9 số cuối SĐT** với hồ sơ mới. Mỗi lần chuyển ghi nhật ký trên hồ sơ mới ("Chuyển Zalo ID sang hồ sơ này (lý do)") |

**Vẫn trả `409 zalo_id_da_gan`** khi hồ sơ cũ **đang hoạt động** (Đang học, Chờ thi, Bảo lưu…), hoặc Lưu trữ/Nghỉ nhưng **khác số điện thoại**.

API **không đổi** trường nào: body và câu trả lời của `POST /api/n8n/zalo-id` như cũ.

## Kiểm thử

- e2e mới: xóa hồ sơ có Zalo ID rồi tạo lại cùng SĐT → gắn được (200); Zalo ID dính hồ sơ đã xóa → chuyển được, có nhật ký; hồ sơ cũ Lưu trữ cùng SĐT → chuyển; hồ sơ cũ Nghỉ khác SĐT → 409; hồ sơ cũ đang học → 409.
- Toàn bộ unit và e2e đạt.

## Kèm theo

- Đã bấm "Gửi thử cảnh báo tiến độ" cho hồ sơ thử **4t3j**: tạo tin cho học viên và tin cho người phụ trách (về quản trị), mã nguồn `prog-test-my0vgx3o1`. Báo nhóm Zalo nhân viên đang bật kiểu **gộp 1 tin mỗi ngày**: lần lấy việc 8h05 kế tiếp, API 1 sẽ có việc `canh_bao_tien_do` (`doi_tuong: "nhom"`). Tên nhóm Zalo trên CMS để trống, n8n gửi vào nhóm đã cấu hình bên mình.
