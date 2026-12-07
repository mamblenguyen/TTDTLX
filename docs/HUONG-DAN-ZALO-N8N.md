# Bot đặt / đổi giờ học qua Zalo OA + n8n

Học viên **chỉ dùng Zalo**: nhắn OA, bấm nút chọn môn → ngày → giờ → xác nhận. Hệ thống tạo **đề nghị** đúng như khi học viên tự đặt trên app, người sắp lịch duyệt như cũ. Bot **chỉ gửi tin tư vấn qua Zalo OA** (không SMS, không email).

## 1. Cách hoạt động

```
Học viên ─ nhắn / bấm nút ─► Zalo OA ─ webhook ─► API của dự án (/api/zalo-oa/webhook)
                                                    │ (kiểm tra chữ ký, ghi nhận, tự gắn hồ sơ theo SĐT)
                                                    ▼  chuyển tin sang n8n (N8N_WEBHOOK_URL)
                                                  n8n (cloud server)
                                                    │ 1) POST /api/zalo-bot/handle  → nhận các tin cần trả lời
                                                    │ 2) POST /api/zalo-bot/send    → gửi tin (có nút) qua OA
                                                    ▼
                                                  Học viên nhận tin có nút bấm
```

- **Không lưu trạng thái hội thoại**: mọi lựa chọn nằm trong payload của nút (`b~hành-động~…`).
- **Ngày giờ luôn do học viên bấm chọn** từ danh sách còn trống (hệ thống tính lại theo đúng quy tắc: tiến độ, lý thuyết, giáo viên, xe, giờ nghỉ). Bot không đoán ngày giờ từ câu chữ.
- Bấm "Xác nhận" → tạo **đề nghị chờ duyệt** (không phải lịch chính thức). Người sắp lịch duyệt ở trang *Đăng ký lịch* như hiện nay; kết quả báo học viên bằng cơ chế thông báo có sẵn.
- Tin gõ tay chưa hiểu → bot trả menu và **ghi vào nhật ký** (`Nhật ký hệ thống`, phân hệ `zalo-bot`, hành động `unknown`) để sau này học thêm.

Các tin học viên có thể gõ: `menu`, `đăng ký` / `đặt lịch`, `đổi lịch`, `lịch của tôi`.

## 2. Việc đã làm sẵn trong mã nguồn

| Phần | Vị trí |
|---|---|
| Logic bot, API `/api/zalo-bot/handle` và `/send` (có khóa `x-bot-key`) | `apps/api/src/booking/zalo-bot.service.ts`, `apps/api/src/common/zalo-bot.ts` |
| Chuyển tin từ webhook Zalo sang n8n | `apps/api/src/common/zalo-contact.service.ts` (hàm `forward`) |
| Kiểm thử | `apps/api/src/common/zalo-bot.spec.ts`; khối "Bot Zalo OA" trong `apps/api/test/api.e2e-spec.ts` (đã chạy: 326/326 đạt) |
| n8n (Docker + HTTPS tự động) | `deploy/n8n/` |
| Workflow import vào n8n | `deploy/n8n/workflow-zalo-dat-lich.json` |
| Biến môi trường cho server ứng dụng | `deploy/docker-compose.yml`, `deploy/.env.server.example` |

## 3. Việc bạn cần làm (theo thứ tự)

### Bước 0 – Chuẩn bị
- Cloud server Linux (Ubuntu), có IP công khai, mở cổng **80 và 443**.
- Một tên miền con cho n8n, ví dụ `n8n.trungtamdaylaixe.vn`: tạo bản ghi **A** trỏ về IP cloud server (nếu dùng Cloudflare: đặt "DNS only" lúc đầu để Caddy xin được chứng chỉ).
- Cài Docker + Docker Compose plugin trên cloud server.

### Bước 1 – Zalo OA (làm trước vì có thể phải chờ duyệt)
Làm ở [developers.zalo.me](https://developers.zalo.me) và trang quản lý OA. Giao diện Zalo hay đổi, nên đối chiếu tài liệu chính thức:
1. OA đã **xác thực**; tạo **ứng dụng (App)** và liên kết với OA. Ghi lại **App ID**, **App Secret**.
2. Xin quyền **gửi tin tư vấn** (`message/cs`) cho ứng dụng.
3. Lấy **Access token** và **Refresh token** của OA.
4. Cấu hình **Webhook URL** của ứng dụng: `https://admin.trungtamdaylaixe.vn/api/zalo-oa/webhook`; bật các sự kiện *người dùng quan tâm/bỏ quan tâm* và *người dùng gửi tin nhắn văn bản*. Ghi lại **khóa bí mật OA** (dùng kiểm tra chữ ký).
5. Trong hệ thống: **Cài đặt › Gửi thông báo ra ngoài** → điền App ID, App Secret, Access token, Refresh token, khóa bí mật OA; **bật "tin tư vấn Zalo OA"** (`zalo_cs_enabled`). Trang *Báo Zalo* có bảng kiểm cho biết đã sẵn sàng chưa.
6. **Không bật SMS** (để nguyên tắt) nếu chưa muốn dùng.

### Bước 2 – Sinh khóa (trên máy bất kỳ có OpenSSL)
```bash
openssl rand -hex 32   # → ZALO_BOT_KEY  (dùng cho cả server ứng dụng và n8n)
openssl rand -hex 32   # → N8N_ENCRYPTION_KEY (chỉ n8n; GHI LẠI cẩn thận, mất là mất credential)
```

### Bước 3 – Cài n8n trên cloud server
```bash
# sao chép thư mục deploy/n8n của dự án lên cloud server, rồi:
cd n8n
cp .env.example .env
nano .env        # điền N8N_DOMAIN, N8N_ENCRYPTION_KEY (và nên cố định N8N_VERSION)
docker compose up -d
docker compose logs -f caddy   # chờ thấy đã xin được chứng chỉ HTTPS
```
Mở `https://<N8N_DOMAIN>` → tạo **tài khoản chủ (owner)** với mật khẩu mạnh.

### Bước 4 – Nhập workflow vào n8n
1. **Credentials › Create › Header Auth**: *Name* = `x-bot-key`, *Value* = `ZALO_BOT_KEY` ở bước 2. Đặt tên dễ nhớ.
2. **Workflows › Import from File** → chọn `workflow-zalo-dat-lich.json`.
3. Mở từng node **Zalo vao**, **Bot xu ly tin**, **Gui qua Zalo OA** → chọn credential vừa tạo.
4. Nếu địa chỉ API của bạn khác `https://admin.trungtamdaylaixe.vn`, sửa URL trong 2 node HTTP.
5. Bấm **Publish/Activate** workflow. Mở node *Zalo vao* → sao chép **Production URL** (dạng `https://<N8N_DOMAIN>/webhook/zalo-in`).

### Bước 5 – Bật bot ở server ứng dụng
Thêm vào file `.env` của server ứng dụng (thư mục `deploy`):
```
ZALO_BOT_KEY=<khóa ở bước 2>
N8N_WEBHOOK_URL=https://<N8N_DOMAIN>/webhook/zalo-in
```
Rồi triển khai lại như thường lệ (merge `production`, hoặc trên server: `./dc.sh up -d api`). Biến môi trường chỉ có hiệu lực khi container API được tạo lại.

### Bước 6 – Chạy thử (dùng Zalo của chính bạn)
1. Trong hệ thống, lấy một học viên thử (đang học, có SĐT). Bạn nhắn OA: **số điện thoại của học viên đó** → hệ thống tự gắn hồ sơ (xem *Báo Zalo › người dùng Zalo*).
2. Nhắn `menu` → thấy 3 nút. Bấm **Đăng ký giờ học** → chọn môn → ngày → giờ → **Xác nhận**.
3. Vào hệ thống › *Đăng ký lịch*: có đề nghị chờ duyệt. Duyệt thử.
4. Thử **Đổi giờ học** và **Lịch của tôi**.
5. Nếu không thấy phản hồi: xem **n8n › Executions** (lần chạy đỏ cho biết node nào lỗi) và log API (`./dc.sh logs -f --tail=100 api`).

## 4. Chi phí
Mọi tin bot gửi là **tin tư vấn trả lời trong khung sau lần học viên nhắn gần nhất** (mặc định 24 giờ, chỉnh ở Cài đặt, tối đa 168 giờ), không dùng mẫu ZNS và không SMS. Bot **không chủ động nhắn trước**. Mức giá chính xác của Zalo cần đối chiếu trên [trang giá chính thức](https://zalo.solutions/oa/pricing) vì Zalo đổi bảng giá và hạn mức theo gói.

## 5. Điểm cần kiểm chứng khi chạy thật (chưa thử được ở môi trường phát triển)
1. **Sự kiện khi bấm nút**: bot giả định bấm nút `oa.query.hide` làm Zalo gửi về webhook một sự kiện `user_send_text` với nội dung = payload của nút (tài liệu bên thứ ba mô tả "gửi tin chứa payload về OA", không nêu tên sự kiện). Nếu bấm nút mà bot im lặng, vào **n8n › Executions** và log API xem Zalo thực sự gửi sự kiện nào; nếu là sự kiện khác, chỉnh hàm `parseZaloEvent` (`apps/api/src/common/zalo-cs.ts`).
2. **Số nút tối đa mỗi tin**: bot dùng tối đa 5 nút. Nếu Zalo từ chối, hạ `MAX_BUTTONS` trong `apps/api/src/common/zalo-bot.ts`.
3. **Workflow n8n** đã kiểm tra là JSON hợp lệ nhưng **chưa chạy thử trong n8n thật** (máy phát triển không có Docker). Nếu node báo thiếu/đổi tham số sau khi import, chỉnh trong giao diện n8n.
4. Môi trường phát triển có cơ chế chặn gửi tin thật; muốn thử gửi thật từ máy dev phải đặt `NOTIFY_SEND_ENABLED=1` (xem `.env.example`).

## 6. Rủi ro và giới hạn đã biết
- **Liên kết hồ sơ bằng SĐT/mã hồ sơ do học viên nhắn** là cơ chế có sẵn của hệ thống: người biết SĐT của học viên khác có thể mạo nhận. Nên thêm một bước xác minh (ví dụ 4 số cuối CCCD) trước khi mở bot rộng rãi.
- Bot chỉ nhận khung giờ **nằm đúng trong danh sách giờ trống do hệ thống tính lại lúc đó**. (Khi kiểm thử phát hiện API đặt giờ có sẵn cho học viên không giới hạn khung 06:00–20:00 nếu gọi thẳng; bot đã chặn ở phía mình, API gốc chưa sửa.)
- Học viên có thể nhận **hai tin** sau khi gửi đề nghị: tin trả lời của bot và thông báo "Đã gửi đề nghị đặt giờ học" của hệ thống (nếu họ nhận thông báo qua Zalo).
- Học viên đã cài app và bật thông báo đẩy sẽ nhận kết quả duyệt bằng thông báo đẩy, không nhất thiết qua Zalo (đúng theo quy tắc kênh nhận tin có sẵn).
- n8n mở HTTPS ra Internet: dùng mật khẩu mạnh, bật 2FA cho tài khoản owner, cập nhật phiên bản định kỳ, **sao lưu volume `n8n-data` và `N8N_ENCRYPTION_KEY`**.

## 7. Giai đoạn 2 (chưa làm)
- Nhận ý định tin gõ tay bằng AI (Claude) trong n8n khi API trả `unknown: true`: vẫn chỉ nhận **ý định** rồi đẩy vào luồng nút bấm.
- "Học hằng ngày": workflow n8n chạy theo lịch, đọc các tin `unknown` trong nhật ký, đề xuất từ khóa/ví dụ mới để **người duyệt** rồi mới đưa vào; kiểm tra lại trên bộ tin mẫu trước khi áp dụng.

## 8. Chế độ thử khi dùng chung OA với hệ thống khác
Nếu OA đang dùng cho việc khác (ví dụ website/CSKH của công ty khác), **đặt `ZALO_TEST_USERS` trước khi bật webhook**: chỉ những `user_id` Zalo trong danh sách được xử lý; mọi người khác bị bỏ qua hoàn toàn (không trả lời, không lưu, không chuyển sang n8n, không gửi). `user_id` của bạn xuất hiện trong nhật ký API (`./dc.sh logs api`, dòng "Chế độ thử (ZALO_TEST_USERS): bỏ qua user_id=…") ngay khi bạn nhắn OA lần đầu. Điền `user_id` đó vào biến rồi `./dc.sh up -d api`. Đổi sang OA riêng của trung tâm thì để trống biến này.


## 9. Câu tự do ("tôi học sa hình vào ngày 18/12 lúc 9h")
Học viên có thể nhắn một câu thay vì bấm nhiều nút. Hệ thống đọc **theo luật (không dùng AI, không tốn phí)**: môn (sa hình, sân thô, DAT viết hoa/"đường trường", thi thử), ngày (`18/12`, `18/12/2026`, `ngày 18 tháng 12`, `mai`, `ngày kia`, `thứ 6`, `tuần sau thứ 5`, `chủ nhật`), giờ (`9h`, `9h30`, `9:30`, `9 giờ rưỡi`, `lúc 9`, kèm sáng/chiều/tối).
- **Đủ môn + ngày + giờ** và giờ đó còn trống → bot hỏi **xác nhận** (nút Xác nhận / Chọn lại). **Không bao giờ tự tạo đề nghị** khi học viên chưa bấm Xác nhận. Thời lượng mặc định 60 phút.
- Giờ đã kín → gợi ý các giờ gần nhất còn trống (nút). Thiếu ngày → hiện các ngày còn trống; thiếu giờ → hiện các giờ trống của ngày đó; thiếu môn → hỏi môn (nút), nếu chỉ có một môn đăng ký được thì dùng luôn.
- Ngày đã qua, ngày không có thật, hoặc xa hơn 30 ngày → báo và cho chọn lại. Môn chưa đăng ký được (chưa đủ điều kiện tiến độ…) → nêu lý do.
- Quy ước hiểu: ngày không ghi năm là lần gần nhất sắp tới (tháng đã qua thì hiểu là năm sau); giờ 1–5 mà không ghi sáng/chiều hiểu là buổi chiều (2h = 14:00); "tối"/"sáng" nhận khi viết có dấu hoặc ngay sau giờ (vì "tôi" trùng "tối" khi bỏ dấu).
- Câu hoàn toàn không hiểu vẫn trả menu và ghi nhật ký `zalo-bot / unknown` để bổ sung luật sau. Nếu thấy nhiều câu hợp lệ bị bỏ sót, cân nhắc thêm AI (nút "unknown" trong workflow n8n đã chừa chỗ).
