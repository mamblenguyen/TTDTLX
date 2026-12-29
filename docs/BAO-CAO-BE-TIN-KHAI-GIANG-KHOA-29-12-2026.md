# BE: tin khai giảng của khóa (29/12/2026)

Loại việc mới `thong_bao_khoa` trong API 1. Mặc định **TẮT** (CMS → Mốc nhắc việc cho n8n → bật "Tin khai giảng khóa").

## Luồng

1. Nhân viên mở **Lớp học → Sửa lớp**, mục "Thông tin khóa": chọn trường đào tạo của khóa, ngày học lý thuyết online, ngày bắt đầu chạy DAT, tháng dự kiến thi, ghi chú. Bấm **Lưu lớp**.
2. Bấm **Gửi tin khai giảng**. Mỗi lần bấm là một **đợt** mới; học viên đang học trong lớp (không tính Nghỉ, Bảo lưu, Lưu trữ) mỗi người có một việc.
3. n8n nhận việc theo một trong hai đường:
   - **Webhook (gửi ngay):** nếu CMS đã nhập "Địa chỉ webhook n8n nhận tin khai giảng khóa" và bật loại tin, BE gọi ngay cho từng học viên (POST, header `x-schedule-key`, nội dung bên dưới kèm `su_kien: "khai_giang"`, `job_id` = `ma_viec`). Lỗi thì thử lại 3 lần cách 1 phút, hết cách thì việc vào API 1.
   - **API 1:** không nhập webhook thì n8n lấy ở `GET /api/n8n/viec-can-nhan` (8h05).
   Cả hai đường n8n đều báo API 2 (`POST /api/n8n/da-gui`) như các việc khác. Việc đã gửi webhook hoặc đã báo `ok: true` không trả lại ở API 1; bấm gửi lần nữa (đợt mới) thì học viên nhận lại.

## Việc trong API 1

```json
{
  "ma_viec": "thong_bao_khoa:4t3j:12-1",
  "loai": "thong_bao_khoa",
  "doi_tuong": "hoc_vien",
  "hv_id": "4t3j", "ho_ten": "…", "sdt": "…", "zalo_id": "…", "hang": "C1",
  "lan": 1,
  "kenh_gui": "oa_zbs",
  "du_lieu": {
    "khoa": "C1K46 BXT",
    "ngay_ly_thuyet_online": "2026-12-29",
    "ngay_chay_dat": "2027-01-30",
    "thang_thi": "2027-04",
    "ghi_chu": "",
    "truong": "Cần Thơ (BXT)",
    "link": "https://shlxcgdbcantho.huelms.com",
    "ten_dang_nhap": "<số CCCD>",
    "mat_khau": "123456",
    "tin_nhan": "Chào …, trung tâm thông báo lịch khóa C1K46 BXT: …"
  }
}
```

- `ma_viec` = `thong_bao_khoa:<hv_id>:<mã lớp>-<đợt>`; `lan` = số đợt.
- Ngày để trống (`""`) nếu khóa không nhập mốc đó. `tin_nhan` là câu gợi ý BE soạn sẵn, n8n dùng nguyên văn hoặc tự soạn từ `du_lieu`.
- Link lấy theo trường của **khóa**; khóa không chọn trường thì theo trường của từng hồ sơ; không có thì link chung đang dùng.
- `kenh_gui` mặc định `oa_zbs` (chỉnh ở CMS như các loại khác).
- Việc này không trả khi môi trường thử đang bật mà hồ sơ không thuộc danh sách thử.

## Khác đi kèm

- **`ho_so_moi` biết khóa:** nếu hồ sơ vừa tạo đã nằm trong lớp có ngày lý thuyết online, webhook `ho_so_moi` có thêm `ly_thuyet_theo_khoa: true` và `ngay_ly_thuyet_online`. n8n **không mời chọn** hình thức lý thuyết cho học viên này (đã có lịch theo khóa), chỉ chào và mời quan tâm OA. Không thuộc lớp hoặc lớp chưa có ngày: `ly_thuyet_theo_khoa: false`, mời như cũ.
- **API 1 không còn việc `moi_ly_thuyet`** cho học viên thuộc lớp đã có ngày lý thuyết online.
- **Ngày chạy DAT của khóa:** chưa tới ngày đó thì API 1 chưa trả `moi_dat` cho học viên trong lớp (các điều kiện cũ như xong lý thuyết, đủ 120 giờ treo giờ vẫn giữ nguyên; ngày này chỉ làm chậm thêm, không thay điều kiện).
