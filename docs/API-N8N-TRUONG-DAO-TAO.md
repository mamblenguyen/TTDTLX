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
