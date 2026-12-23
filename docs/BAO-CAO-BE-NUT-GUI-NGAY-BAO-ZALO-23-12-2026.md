# BE báo n8n: nút "Gửi ngay" ở trang Báo khách qua Zalo (23/12/2026)

Trạng thái: **đã code, đã kiểm thử, CHƯA lên production**. Khi lên production BE sẽ báo lại.

## 1. Tóm tắt cho n8n

| # | Thay đổi | n8n cần làm |
|---|---|---|
| 1 | Webhook mới **"Gửi ngay"**: nhân viên bấm 1 nút trên trang Báo khách qua Zalo → BE gọi webhook của n8n để gửi tin ngay | **Dựng workflow mới** nhận webhook này (mục 2) và gửi lại link cho BE |
| 2 | `GET/PUT /api/n8n-rules` thêm trường `guiNhanhWebhook` (chuỗi, mặc định rỗng) | Không bắt buộc. Chỉ THÊM trường, không đổi trường cũ |
| 3 | API 2 (`POST /api/n8n/da-gui`) cho việc `thong_bao`: nếu `kenh` là `gui_tay` hoặc `nhom`, BE ghi "n8n đã chuyển nhóm nhân viên gửi tay", **không** ghi "đã báo khách" | Gửi đúng `kenh` thật đã dùng (`oa`, `zbs`, `gui_tay`, `nhom`) |
| 4 | API 1, API 2, API 6, API 8, L1–L3 | **Không đổi** trường nào |

## 2. Webhook "Gửi ngay": BE gọi n8n

- Địa chỉ: n8n tạo, quản trị dán vào ô **"Webhook n8n cho nút Gửi ngay"** ở đầu trang **Báo khách qua Zalo** (chỉ tài khoản quản trị thấy). Gợi ý tên: `…/webhook/bao-zalo-gui-nhanh`. Chưa nhập thì nút Gửi ngay ẩn, nhân viên vẫn gửi tay như cũ.
- Phương thức: `POST`, `Content-Type: application/json`.
- Header: `x-schedule-key` = khóa n8n đang dùng (cùng khóa các API khác). **n8n phải kiểm khóa này.**
- BE chờ tối đa **30 giây**. Không chuyển hướng (redirect).

### Body BE gửi

```json
{
  "request_id": "gn-123-1766460000000",
  "nguon": "bao_zalo",
  "id": 123,
  "hv_id": "4t3i",
  "ho_ten": "Nguyễn Văn A",
  "sdt": "09xxxxxxxx",
  "zalo_id": "42031734656904xxxxx",
  "loai": "thong_bao",
  "ma_viec": "bao_zalo:4t3i:123",
  "kenh": "oa",
  "noi_dung": "Chào Nguyễn Văn A, … (nội dung đã soạn sẵn, giống ô nội dung trên trang)",
  "cac_tin": [
    { "loai": "schedule", "nhom": "lich_moi", "tieu_de": "Lịch học mới", "noi_dung": "…", "luc": "2026-12-23T01:00:00.000Z" }
  ],
  "zbs": { "mau": "thong_bao_tien_do", "gia": 300 }
}
```

| Trường | Ý nghĩa |
|---|---|
| `request_id` | Mỗi lần bấm một mã mới |
| `id` | Mã việc trong hàng đợi "Cần báo Zalo" |
| `ma_viec` | `bao_zalo:<hv_id>:<id>`. Dùng để chống gửi trùng (gợi ý: cùng `ma_viec` trong 5 phút thì không gửi lại) |
| `zalo_id` | Zalo ID học viên đã quan tâm OA; rỗng nếu chưa có |
| `kenh` | `oa` (miễn phí) hoặc `zbs` (tốn phí) do nhân viên chọn |
| `noi_dung` | Toàn bộ tin, gửi nguyên văn qua OA |
| `cac_tin[]` | Từng tin con. `nhom`: `lich_moi`, `doi_lich`, `huy_lich`, `nhac_buoi`, `hoc_phi`, `tien_do`, `khac` |
| `zbs` | **Chỉ có khi `kenh` = `zbs`**. `mau`: `thong_bao_tien_do` hoặc `nhac_buoi_hoc`; `gia`: giá (đồng) theo cài đặt "Giá ZBS từng loại" |

Quy tắc phía BE trước khi gọi n8n:
- ZBS chỉ cho việc mà **mọi tin đều là tin tiến độ** (mẫu `thong_bao_tien_do`) **hoặc mọi tin đều là nhắc buổi học** (mẫu `nhac_buoi_hoc`). Loại khác chỉ gửi được qua OA.
- ZBS bắt buộc học viên có SĐT và nhân viên đã bấm xác nhận phí trên hộp hỏi lại (có ghi giá).
- Việc phải còn "Đang chờ". Bấm lại việc đã báo bị từ chối.

### n8n trả về

```json
{ "ok": true, "kenh": "oa" }
{ "ok": false, "loi": "Hết hạn tương tác OA" }
```

| n8n trả | BE làm |
|---|---|
| HTTP 2xx, `ok` khác `false`, `kenh` là `oa` hoặc `zbs` | Việc chuyển **Đã báo**, ghi "Đã gửi qua OA/ZBS bằng nút Gửi ngay" (ZBS ghi kèm giá) |
| `ok: false` | Việc giữ **Đang chờ**, ghi "Gửi OA lỗi lúc HH:MM: `<loi>`" lên thẻ |
| HTTP không phải 2xx, hết 30 giây, không kết nối được | Như lỗi (ghi "n8n trả HTTP 500", "n8n không trả lời trong 30 giây"…) |
| `ok: true` nhưng `kenh` là `gui_tay` hoặc `nhom` | **Không tính là đã gửi**: giữ Đang chờ, ghi "n8n không gửi tự động được, đã chuyển nhóm nhân viên gửi tay" |

Lưu ý:
- `kenh` trả về nên là kênh **thật** đã gửi (ví dụ nhân viên chọn OA nhưng n8n chuyển ZBS thì trả `zbs`; BE ghi theo đó). Nhưng chỉ chuyển sang ZBS khi body có `zbs`, vì chỉ khi đó nhân viên đã đồng ý trả phí.
- **Không gọi API 2** cho `ma_viec` `bao_zalo:…`. BE đã tự ghi kết quả từ câu trả lời webhook.
- Việc đã báo bằng nút này sẽ không còn xuất hiện ở API 1 (`thong_bao`), nên 8h05 n8n không gửi lặp.

## 3. Trang Báo khách qua Zalo (để n8n biết nhân viên thấy gì)

- Mỗi thẻ có **Tình trạng gửi**:
  - **"n8n sẽ gửi lúc 8h05"** / **"n8n nhắc lúc 19h"**: nhân viên không cần gửi tay.
  - **"Cần gửi tay"** kèm lý do: môi trường thử chặn; học viên không ở trạng thái Đang học/Chờ thi; n8n báo `bo_qua` (ghi lý do `tat_trong_n8n`, `khong_quan_tam_oa`, `khong_co_zalo`); n8n báo lỗi; tin quá `noticeMaxAgeHours` (36 giờ); loại "Tin thông báo khác" đang tắt; nhắc buổi đã qua lượt 19h.
- BE đọc kết quả n8n qua `ma_viec` của API 1/API 2. Vì vậy **báo `bo_qua` và lỗi qua API 2 cho đúng** thì nhân viên mới thấy việc cần gửi tay.
- Huy hiệu menu và việc trên Tổng quan chỉ đếm việc **cần gửi tay**.
- Có bộ lọc: loại tin, Cần gửi tay / n8n sẽ gửi, Quá hạn, Sắp đến giờ học, người phụ trách, tìm tên/SĐT/mã hồ sơ.

## 4. Việc n8n cần làm

1. Dựng workflow webhook "Gửi ngay" theo mục 2: kiểm `x-schedule-key`; gửi OA bằng `zalo_id` + `noi_dung`; nếu `kenh` = `zbs` thì gửi mẫu `zbs.mau` theo `sdt`; trả `{ok, kenh, loi}` trong 30 giây.
2. Gửi link webhook cho BE. Quản trị dán vào trang Báo khách qua Zalo.
3. Thử với hồ sơ thử **4t3i** trước (tạo một việc Cần báo Zalo cho 4t3i rồi bấm Gửi ngay).
4. API 2 cho `thong_bao`: gửi đúng `kenh` (`nhom`/`gui_tay` khi chỉ chuyển nhóm nhân viên).
