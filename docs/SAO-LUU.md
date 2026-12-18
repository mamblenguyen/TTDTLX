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

## 2. Bắt buộc: lưu một bản ở NƠI KHÁC (Google Drive)

Sao lưu chỉ nằm trên cùng máy chủ thì máy hỏng là mất cả hai. Trung tâm chọn **Google Drive** qua `rclone`.

### 2.1 Cài rclone và nối với Google Drive (làm một lần)

Nên dùng một tài khoản Google riêng của trung tâm, một thư mục riêng, và **không chia sẻ công khai**.

1. Trên server: `curl https://rclone.org/install.sh | sudo bash` (hoặc cài bằng trình quản lý gói), kiểm tra `rclone version`.
2. Server không có trình duyệt nên lấy mã cấp quyền ở **máy tính có trình duyệt**: cài rclone ở đó, chạy `rclone authorize "drive" --drive-scope drive.file`, đăng nhập đúng tài khoản Google, chép đoạn mã JSON kết quả. `drive.file` chỉ cho rclone chạm vào tệp do chính nó tạo.
3. Trên server chạy `rclone config`:
   - `n` (new remote) → tên `gdrive` → loại `drive` → bỏ trống client id/secret → scope `drive.file` → khi hỏi "Use web browser to automatically authenticate" chọn **n**, dán mã JSON ở bước 2.
   - Tạo thêm remote **mã hoá**: `n` → tên `gdrive-ma-hoa` → loại `crypt` → remote `gdrive:ttdtlx-backup` → mã hoá tên tệp và thư mục (`standard`) → đặt mật khẩu mã hoá (tạo mật khẩu ngẫu nhiên).
4. **Ghi lại mật khẩu mã hoá ở nơi an toàn khác** (trình quản lý mật khẩu của trung tâm). Mất mật khẩu thì bản trên Drive không giải mã được.
5. Thử: `echo thu > /tmp/t.txt && rclone copyto /tmp/t.txt gdrive-ma-hoa:thu.txt && rclone ls gdrive-ma-hoa:` rồi `rclone delete gdrive-ma-hoa:thu.txt`.

### 2.2 Bật đẩy lên Drive trong cron

```
0 2 * * * cd <DEPLOY_PATH> && RCLONE_REMOTE=gdrive-ma-hoa: ./backup-daily.sh >> backups/backup.log 2>&1
```
Script đẩy hai file mới lên Drive sau khi sao lưu xong, kiểm tra file đã có trên Drive, và xoá bản trên Drive cũ hơn 60 ngày (đổi bằng `RCLONE_KEEP_DAYS`). Nếu đẩy lỗi thì `LAST_ERROR` được ghi và lệnh trả mã lỗi.

### 2.3 Khôi phục từ Drive

`rclone copy gdrive-ma-hoa: ./backups/tu-drive --include 'daily-db-<ngày>*'` rồi làm theo mục 5.

### Các cách khác

Dung lượng Drive miễn phí 15 GB dùng chung cho cả tài khoản: theo dõi dung lượng định kỳ. Có thể thay bằng rsync sang máy khác:

- **rsync sang máy khác** (đã có khóa SSH không mật khẩu): `BACKUP_REMOTE=user@maychu2:/backup/ttdtlx` trước lệnh cron.
- Hoặc snapshot của nhà cung cấp máy chủ.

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
