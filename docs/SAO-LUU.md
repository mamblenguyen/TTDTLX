# Sao lưu hằng ngày và khôi phục (dành cho người quản trị server)

Dữ liệu cần bảo vệ: **CSDL MySQL** (học viên, lịch, phiếu thu…) và **tệp tải lên** (giấy tờ, ảnh phiên chạy DAT, trong volume `uploads`).

Trước đây chỉ có sao lưu **mỗi lần deploy** (`deploy.sh`, giữ 14 bản, tên `db-*`). Tài liệu này thêm sao lưu **hằng ngày**, tên `daily-db-*` và `daily-uploads-*`, không bị `deploy.sh` dọn nhầm.

## 1. Cài đặt (làm một lần, trên server, trong thư mục `deploy/`)

```bash
cd <DEPLOY_PATH>            # thư mục có docker-compose.yml và .env
chmod +x backup-daily.sh restore-test.sh
./backup-daily.sh           # chạy thử bằng tay, phải in "XONG"
ls -lh backups/ ; cat backups/LAST_OK
```

Đặt lịch bằng cron (ví dụ 02:00 mỗi ngày, ghi nhật ký):

```bash
crontab -e
0 2 * * * cd <DEPLOY_PATH> && ./backup-daily.sh >> backups/backup.log 2>&1
```

Biến môi trường tùy chọn (đặt trước lệnh trong cron): `KEEP_DAYS=30` (số ngày giữ), `BACKUP_DIR=/duong/dan`.

## 2. Bắt buộc: lưu một bản ở NƠI KHÁC

Sao lưu chỉ nằm trên cùng máy chủ thì máy hỏng là mất cả hai. Chọn một cách:

- **rsync sang máy khác** (đã có khóa SSH không mật khẩu): `BACKUP_REMOTE=user@maychu2:/backup/ttdtlx` trước lệnh cron. Script tự đẩy hai file mới sau mỗi lần sao lưu.
- Hoặc dùng snapshot của nhà cung cấp máy chủ, hoặc `rclone` sang Google Drive / ổ mạng công ty (tự cấu hình, chạy sau `backup-daily.sh`).

## 3. Kiểm tra hằng tuần (2 phút)

```bash
cat backups/LAST_OK          # ngày giờ lần thành công gần nhất, phải là hôm nay hoặc hôm qua
ls backups/LAST_ERROR        # nếu file này tồn tại: lần gần nhất bị lỗi, đọc nội dung
tail -n 20 backups/backup.log
df -h .                      # ổ đĩa còn chỗ
```

Gợi ý: cho một dịch vụ giám sát (hoặc nhắc lịch) cảnh báo khi `LAST_OK` cũ hơn 36 giờ.

## 4. Thử khôi phục (mỗi tháng một lần, KHÔNG ảnh hưởng dữ liệu thật)

```bash
./restore-test.sh backups/daily-db-<ngày>.sql.gz
```
Script nạp bản sao lưu vào một CSDL tạm, in số học viên / nhân viên / buổi học / phiếu thu để so với hiện tại, rồi xóa CSDL tạm. Nếu báo "ĐẠT" thì bản sao lưu dùng được. **Một bản sao lưu chưa từng thử khôi phục thì chưa thể tin cậy.**

## 5. Khôi phục THẬT khi có sự cố

Chỉ làm khi dữ liệu thật đã hỏng hoặc mất, và có người chịu trách nhiệm. Dữ liệu nhập sau thời điểm sao lưu sẽ mất.

```bash
cd <DEPLOY_PATH>
docker compose stop api web                      # dừng ứng dụng, giữ MySQL
cp -a backups/daily-db-<ngày>.sql.gz /tmp/       # giữ bản gốc
# (khuyến nghị) sao lưu trạng thái hỏng trước khi ghi đè:
docker compose exec -T mysql sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction "$MYSQL_DATABASE"' | gzip > backups/truoc-khoi-phuc-$(date +%Y%m%d-%H%M).sql.gz
# nạp lại (ghi đè các bảng cùng tên):
zcat backups/daily-db-<ngày>.sql.gz | docker compose exec -T mysql sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" --default-character-set=utf8mb4 "$MYSQL_DATABASE"'
docker compose up -d api web
```

Khôi phục tệp tải lên (nếu mất): `docker compose exec -T api tar -C /data -xz < backups/daily-uploads-<ngày>.tar.gz` (khi api đang chạy).

Sau khi khôi phục: đăng nhập, kiểm tra học viên và phiếu thu gần nhất, rồi báo nhân viên nhập lại phần phát sinh sau thời điểm sao lưu.

## 6. Lưu ý

- Bản sao lưu chứa **dữ liệu cá nhân thật** (CCCD, SĐT): đặt thư mục sao lưu quyền `chmod 700`, không gửi qua chat, không đưa lên GitHub.
- Script dùng `mysqldump --single-transaction`, không khóa bảng nên chạy được khi có người dùng.
- Mã khôi phục của deploy (`rollback.yml`) **không** hoàn tác migration; khi cần quay lại dữ liệu hãy dùng quy trình ở mục 5.
