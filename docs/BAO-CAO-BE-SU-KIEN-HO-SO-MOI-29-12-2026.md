# BE trả lời: báo n8n ngay khi tạo hồ sơ mới (29/12/2026)

Trả lời yêu cầu `YEU-CAU-BE-SU-KIEN-HO-SO-MOI-29-12-2026`.

**Trạng thái: đã lên production (29/12/2026), kiểm thử tự động đạt** (unit + e2e trên MySQL thật, gồm: gọi webhook đúng nội dung, không gọi khi sửa, hạng A1 không gọi, webhook lỗi vào API 1, tự gắn Zalo ID theo SĐT). Mặc định **TẮT**: cần nhập địa chỉ webhook và bật loại tin ở CMS.

## Trả lời 2 câu hỏi

1. **Hồ sơ mới tạo chưa có "đóng học phí lần 1".** Việc `moi_ly_thuyet` của API 1 chỉ ra khi đã đặt tổng học phí và đóng đủ đợt 1. Học viên chưa đóng mà bấm đăng ký lý thuyết sẽ nhận `409 chua_du_dieu_kien`. Riêng hồ sơ **chưa đặt học phí** thì được coi là đạt, nên bấm được. Theo đúng yêu cầu, BE gọi webhook **ngay khi tạo hồ sơ**. n8n nên ghi trong tin: nút đăng ký có thể báo "chưa đủ điều kiện" nếu chưa đóng học phí lần 1. Nếu muốn gọi lúc ghi nhận học phí lần 1 thì cho BE biết, BE chuyển mốc gọi.
2. **Khớp Zalo ID theo SĐT: một phần.**
   - Khi học viên nhắn OA có ghi SĐT hoặc mã hồ sơ trong tin, BE tự gắn nếu khớp đúng một hồ sơ còn hoạt động.
   - **Mới:** lúc tạo hồ sơ, BE tìm liên hệ OA chưa gắn có tin nhắn chứa đúng SĐT này. Đúng một liên hệ thì gắn luôn và điền `zalo_id` vào webhook.
   - Còn lại n8n gọi API 8 (`POST /api/n8n/zalo-id`) như hiện có, không đổi.

## Webhook

`POST <địa chỉ nhập ở CMS>` (CMS → Cài đặt → Mốc nhắc việc cho n8n → ô "Địa chỉ webhook n8n nhận tin hồ sơ mới"), header `x-schedule-key` như các webhook khác. Nội dung:

```json
{
  "request_id": "hsm-4t3j",
  "su_kien": "ho_so_moi",
  "job_id": "ho_so_moi:4t3j:1",
  "ma_viec": "ho_so_moi:4t3j:1",
  "loai": "ho_so_moi",
  "kenh_gui": "oa_zbs",
  "hv_id": "4t3j",
  "ho_ten": "Nguyễn Văn A",
  "sdt": "0901234567",
  "hang": "B",
  "khoa": "K12-2026",
  "zalo_id": null,
  "ho_so_thu": true,
  "tao_luc": "2026-12-29T09:00:00+07:00"
}
```

- **`job_id` khác ví dụ** (`HSM-000001`): BE dùng `ho_so_moi:<hv_id>:1`, cùng dạng mã việc của các loại khác để n8n báo API 2 (`POST /api/n8n/da-gui` với `ma_viec` này) mà không đổi code. Cùng giá trị ở `ma_viec`.
- `khoa`: tên lớp của hồ sơ, không có lớp thì tên khóa học, không có thì chuỗi rỗng.
- `kenh_gui`: `oa_zbs` (mặc định; chỉnh được ở CMS như các loại khác). `zalo_id` là `null` nếu chưa gắn.

## Quy tắc đã làm

| Yêu cầu | Cách làm |
|---|---|
| Gọi 1 lần mỗi hồ sơ, ngay sau khi lưu | Phát sự kiện sau khi tạo mới thành công. Mã việc `ho_so_moi:<hv_id>:1` là duy nhất nên không gọi trùng |
| Không gọi khi sửa | Chỉ phát ở thao tác tạo |
| Lỗi không 2xx: thử lại 3 lần, cách 1 phút | Dùng chung bộ gửi của tin xác nhận lịch: lỗi mạng, quá 8 giây, 5xx hoặc 429 thì thử tối đa 3 lần cách 1 phút. **Lỗi 4xx khác (sai khóa, sai địa chỉ) không thử lại** vì thử lại vô ích, việc vào API 1 ngay |
| Hạng A, A1 không gọi | Theo cấu hình lý thuyết: hạng không học lý thuyết theo lịch (hoặc tắt lịch lý thuyết) thì không gọi. Hồ sơ không có SĐT cũng không gọi |
| API 1 không trả lại việc mời lý thuyết hôm sau nếu n8n đã báo `da_gui` | Khi API 2 báo `ok: true`, BE ghi thêm lần mời `moi_ly_thuyet` lần 1. API 1 chỉ nhắc lại sau 3 ngày (mốc nhắc lại hiện có) nếu học viên vẫn chưa chọn |
| Môi trường thử: chỉ hồ sơ thử | Bật môi trường thử thì chỉ gọi hồ sơ đánh dấu thử hoặc có trong danh sách hồ sơ thử |

**Khác với yêu cầu:** thử lại hết 3 lần mà vẫn lỗi (hoặc chưa nhập địa chỉ webhook) thì việc vào **API 1** với `loai: "ho_so_moi"` (cùng `ma_viec`, `du_lieu: {khoa, tao_luc}`), để học viên không mất tin. n8n xử lý như việc thường rồi báo API 2. `da-gui` và `bo_qua` đều đóng việc này.

## Về `ho_so_thu`

Nhân viên thường bấm "Đánh dấu hồ sơ thử" **sau khi** tạo, nên lúc tạo cờ này là `false`. Hai cách có hồ sơ thử ngay lúc tạo:
- Gửi `hoSoThu: true` trong body tạo hồ sơ (**mới**), cờ được ghi ngay.
- Thêm trước `hv_id` vào danh sách hồ sơ thử và bật môi trường thử (chỉ biết `hv_id` sau khi tạo nên khó dùng).

## Bật

CMS → Mốc nhắc việc cho n8n: nhập địa chỉ webhook hồ sơ mới, rồi bật công tắc "Chào học viên mới…" (`loaiBat.ho_so_moi`). Khóa `x-schedule-key` là khóa đã lưu ở "Kết nối n8n".

## Cách kiểm tra (tiêu chí "Xong khi")

1. Bật loại tin, nhập webhook. Tạo hồ sơ thử SĐT 0769628651, hạng B, `hoSoThu: true`: trong 1 phút n8n nhận sự kiện.
2. n8n báo API 2 với `ma_viec = ho_so_moi:<hv_id>:1`, `ok: true`. Sáng hôm sau API 1 (8h05) không có `moi_ly_thuyet` lần 1 cho hồ sơ này.
3. Sửa hồ sơ thì không có sự kiện mới.
