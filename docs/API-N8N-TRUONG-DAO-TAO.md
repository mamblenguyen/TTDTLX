# Link treo giờ theo trường đào tạo (thay đổi cho n8n, 26/12/2026)

Mỗi trường có một link học online 120 giờ (treo giờ) riêng. Người quản lý chọn **Trường đào tạo** cho từng học viên ở Thêm / Sửa hồ sơ; danh sách trường quản lý ở **Cài đặt → Trường đào tạo** (thêm, sửa, xóa). Có sẵn 3 trường:

| Trường | Link |
|---|---|
| Cần Thơ (BXT) | https://shlxcgdbcantho.huelms.com |
| Vị Thanh | https://ttdtvithanh.huelms.com |
| Tây Đô | https://shlxcgdbtaydo.huelms.com |

Tài khoản (số CCCD) và mật khẩu mặc định **dùng chung** cho mọi trường như trước.

## Việc `hoi_tk_treo_gio` (API 1 – việc cần nhắn)

`du_lieu` giữ nguyên các khóa cũ, thêm `truong`:

```json
"du_lieu": { "link": "https://ttdtvithanh.huelms.com", "link_khac": "", "truong": "Vị Thanh", "ten_dang_nhap": "<CCCD>", "mat_khau": "123456", "tra_loi_truoc": "" }
```

| Khóa | Ý nghĩa |
|---|---|
| `link` | Link gửi học viên. **Học viên đã chọn trường**: link của trường đó. **Chưa chọn trường**: link chung đang dùng ở CMS (như trước). |
| `link_khac` | Chỉ có khi học viên **chưa chọn trường** (link chung còn lại); đã chọn trường thì rỗng. |
| `truong` | Tên trường của học viên; rỗng nếu chưa chọn. Có thể đưa vào tin cho rõ ("Link học của trường …"). |

Tin **gửi thử** mẫu A07 / A08 (trang Thử tin Zalo) có cùng các khóa này, lấy theo trường của hồ sơ thử.

n8n **không cần đổi gì** nếu tin chỉ dùng `link`. Học viên không có link nào (chưa chọn trường và CMS chưa nhập link chung) thì không phát sinh việc này.

## Tin lịch lý thuyết

Phần "Học online 120 giờ tại trung tâm" trong tin lịch lý thuyết (và nút "Gửi thông tin học online" ở hồ sơ) cũng dùng link theo trường của học viên; chưa chọn trường thì dùng link ở Cài đặt → Lịch lý thuyết.

## API tóm tắt học viên – `GET /api/n8n/hoc-vien/tom-tat` (mục mới `treo_gio`)

Để n8n trả lời câu hỏi kiểu "gửi lại tài khoản treo giờ", "em học trường nào". Mục `treo_gio` nằm ở cấp ngoài cùng (khác `tien_do.treo_gio` đã có):

```json
"treo_gio": {
  "ap_dung": true,
  "truong": "Vị Thanh",
  "link_hoc": "https://ttdtvithanh.huelms.com",
  "ten_dang_nhap_kieu": "so_cccd",
  "co_cccd": true,
  "mat_khau_mac_dinh": "123456",
  "trang_thai_tk": "chua_co",
  "gio_da_hoc": 35.5,
  "gio_can": 120
}
```

| Khóa | Ý nghĩa |
|---|---|
| `ap_dung` | Chương trình học của học viên có mục treo giờ (120 giờ) không. `false` thì `gio_da_hoc`, `gio_can` = `null`. |
| `truong` | Tên trường đào tạo; `""` nếu chưa chọn. |
| `link_hoc` | Link trang học của trường (đặt tên `link_hoc`, không phải `link`: API tóm tắt cố ý không có khóa `link`/`url`/`token` để không lộ link cá nhân có mã); chưa chọn trường → link chung đang dùng (Mốc nhắc việc cho n8n); CMS chưa nhập → link ở Cài đặt → Lịch lý thuyết. |
| `ten_dang_nhap_kieu` | Kiểu tên đăng nhập, hiện luôn `so_cccd`. **Không trả số CCCD thật**; khi cần gửi số CCCD hãy dùng việc `hoi_tk_treo_gio` (API 1). |
| `co_cccd` | Hồ sơ đã có số CCCD chưa (để n8n biết có hướng dẫn đăng nhập được không). |
| `mat_khau_mac_dinh` | Mật khẩu mặc định theo cài đặt CMS (Mốc nhắc việc cho n8n). |
| `trang_thai_tk` | `da_co` (học viên báo đã có), `chua_co` (học viên báo chưa có), `da_cap` (văn phòng đánh dấu đã cấp), `chua_tra_loi`. |
| `gio_da_hoc` / `gio_can` | Số giờ treo giờ đã ghi nhận / cần; `null` nếu không áp dụng. |
