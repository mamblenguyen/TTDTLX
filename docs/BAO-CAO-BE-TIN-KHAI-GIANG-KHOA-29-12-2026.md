# BE: tin khai giảng của khóa (29/12/2026)

Loại việc mới `thong_bao_khoa` trong API 1. Mặc định **TẮT** (CMS → Mốc nhắc việc cho n8n → bật "Tin khai giảng khóa").

## Luồng

1. Nhân viên mở **Lớp học → Sửa lớp**, mục "Thông tin khóa": chọn trường đào tạo của khóa, ngày học lý thuyết online, ngày bắt đầu chạy DAT, tháng dự kiến thi, ghi chú. Bấm **Lưu lớp**.
2. Bấm **Gửi tin khai giảng**. Mỗi lần bấm là một **đợt** mới; học viên đang học trong lớp (không tính Nghỉ, Bảo lưu, Lưu trữ) mỗi người có một việc.
3. n8n lấy việc ở API 1 (`GET /api/n8n/viec-can-nhan`), gửi tin, báo API 2 (`POST /api/n8n/da-gui`) như các việc khác. Việc đã báo `ok: true` không trả lại; bấm gửi lần nữa (đợt mới) thì học viên nhận lại.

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
