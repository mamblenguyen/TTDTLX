# Đồng bộ lịch sân thô sang Google Sheet (LLV)

Hệ thống là nơi xếp lịch. Mỗi buổi **sân thô** đã thành lịch chính thức được ghi vào Google Sheet LLV: đúng **tab tháng** (vd `LLV T12.26`), đúng **cột thầy**, đúng **dòng ngày × Sáng/Chiều/Tối**, **mỗi học viên một dòng** trong ô:

```
7h30-11h | Sân thô | Họ tên | dd/mm/yyyy | Lớp | SĐT | - | Xe 65A-xxx.xx
```

## Nguyên tắc an toàn (vì người sắp lịch vẫn sửa tay trên sheet)
- Chỉ **thêm hoặc xóa đúng dòng do hệ thống đã ghi**, và chỉ khi dòng đó còn **nguyên văn**.
- Dòng bạn đã **sửa tay** thì hệ thống **không đụng**, chỉ báo ở mục "Cần kiểm tra".
- Dòng người khác nhập trong cùng ô (DAT, KDC, ghi chú…) **được giữ nguyên**.
- Học viên đã có sẵn một dòng "Sân thô" trong ô (nhập tay trước đó) thì **không thêm dòng trùng**.
- Ô **gộp nhiều dòng** (thầy nghỉ cả ngày, DAT cả ngày) thì không ghi, chỉ báo.
- Thầy hoặc ngày không có trên sheet: không ghi, chỉ báo.
- Chỉ xử lý từ 7 ngày trước đến 60 ngày sau.

## Cách thiết lập (một lần)
1. **Tạo tài khoản dịch vụ**: Google Cloud Console → tạo dự án (miễn phí) → bật **Google Sheets API** → IAM & Admin → Service Accounts → tạo tài khoản → tab Keys → Add key → JSON → tải file về.
2. **Dán khóa vào CMS** (không cần sửa file `.env`, không đưa vào git, không dán vào chat): Cài đặt → Cấu hình sân thô → thẻ "Đồng bộ sang Google Sheet" → ô **Khóa tài khoản dịch vụ Google** → dán nội dung file `.json` (hoặc chọn file) → **Lưu khóa**. Hệ thống kiểm tra định dạng, **mã hóa** khóa rồi mới lưu, và **không bao giờ hiện lại** khóa (chỉ hiện email). Có thể **Thay khóa** hoặc **Xóa khóa** bất cứ lúc nào.
   - Khóa được mã hóa bằng `JWT_SECRET` của server: nếu sau này đổi `JWT_SECRET` thì phải nhập lại khóa.
   - (Tùy chọn, cho người triển khai) vẫn có thể đặt biến môi trường `GOOGLE_SERVICE_ACCOUNT_JSON` (JSON hoặc base64); khóa nhập ở CMS được ưu tiên hơn.
3. **Chia sẻ Google Sheet** cho email của tài khoản dịch vụ (dạng `...@...iam.gserviceaccount.com`, hiện ngay trên màn hình cài đặt sau khi lưu khóa) với quyền **Người chỉnh sửa**. Sheet phải là Google Sheet thật (nếu là file xlsx tải lên thì "Lưu dưới dạng Google Trang tính").
4. Vào **Cài đặt → Cấu hình sân thô → Đồng bộ sang Google Sheet**: dán đường dẫn sheet → **Lưu** → **Kiểm tra kết nối** → **Xem trước (không ghi)** → xem kết quả → tick **Bật đồng bộ tự động** → **Lưu**.

**Nên thử trên một bản sao của sheet LLV trước.** Tab phải tên đúng mẫu `LLV T{tháng}.{yy}` (đổi mẫu bằng biến `SHEETS_TAB_PATTERN`); cột thầy khớp tên thầy trong hệ thống (không phân biệt dấu, hoa thường, bỏ chữ "Thầy": `KHƯƠNG` = `Thầy Khương`).

## Khi nào ghi
Ngay sau khi có buổi mới thành chính thức / đổi thầy-xe / hủy (chờ vài giây gom lại), và quét lại định kỳ mỗi 2 phút (cũng bắt các thay đổi ở trang Lịch học).
