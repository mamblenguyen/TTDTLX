# Hướng dẫn triển khai từng bước (server có sẵn nhiều site WordPress)

## Mô hình

```
nhánh riêng ──PR──▶ dev ──PR──▶ production ──▶ SERVER
   (code)        (test ở local     (tự động deploy
                  + CI trên GitHub)  lên server)
```

- **Chỉ có MỘT server: production.** Không có server dev.
- **`dev` chỉ là nhánh tích hợp để test**: bạn test ở máy local; GitHub chạy CI (kiểm tra kiểu, test, e2e trên MySQL thật) và `smoke` (chạy thử toàn bộ quy trình deploy trên máy ảo của GitHub) nhưng **không deploy**.
- **Merge vào `production` = deploy lên server ngay** (gói GitHub Free + repo private không có bước duyệt tay).
- Bạn push **từng thay đổi một** qua cả 3 bước; mỗi lần đều đi đúng vòng đó (xem mục J).

| | Giá trị (ví dụ – thay bằng thật) |
|---|---|
| Subdomain | `qldt.trungtamdaylaixe.vn` |
| Thư mục trên server | `/opt/ttdtlx/prod` |
| Cổng nội bộ (chỉ localhost) | `3000` |
| Environment GitHub | `production` |

> Thay `trungtamdaylaixe.vn`, `SERVER_IP` và email bằng giá trị thật. Làm **lần lượt từ A đến I**.

**Nguyên tắc an toàn vì server đang chạy WordPress thật:** dự án KHÔNG chiếm cổng 80/443 và KHÔNG đụng MySQL/Nginx hiện có. Nó chạy trong Docker, chỉ mở `127.0.0.1:3000`; Nginx sẵn có chuyển tiếp subdomain vào đó. MySQL của dự án là container riêng, không mở ra ngoài. Site chính `trungtamdaylaixe.vn` (và `/admin` cũ của nó) không bị ảnh hưởng vì dự án nằm ở subdomain khác.

---

## A. Khảo sát server (chỉ xem, không thay đổi gì)

```bash
whoami && sudo -v && echo "sudo OK"          # phải có quyền sudo
uname -m                                       # PHẢI là x86_64 (xem ghi chú 1)
cat /etc/os-release | head -2
nproc; free -h; df -h /
sudo ss -ltnp | grep -E ':(80|443|3000)\b'     # ai đang giữ các cổng này
systemctl is-active nginx apache2 httpd lsws 2>/dev/null
command -v docker nginx certbot
sudo grep -R "server_name\|default_server" /etc/nginx | head -40
sudo ufw status 2>/dev/null | head -5
```
1. `uname -m` ra `aarch64`/`arm64` thì **dừng lại** và báo: image hiện build cho x86_64, cần thêm bản ARM.
2. Cần RAM trống khoảng **1 GB** và đĩa trống **10 GB** (dự án đã giới hạn bộ nhớ: MySQL 512 MB, API 384 MB, web 384 MB).
3. Cổng 3000 phải **chưa** có ai nghe; nếu bị chiếm, chọn cổng khác (ví dụ 3100) và dùng đúng cổng đó ở mục E và F.
4. Trong kết quả `grep`: nếu có `server_name *.trungtamdaylaixe.vn` hoặc `default_server` thì báo trước khi làm tiếp. Nếu server dùng bảng điều khiển (aaPanel, CyberPanel, Plesk, CloudPanel…) cũng báo để chỉnh mục F.
5. **Sao lưu cấu hình Nginx trước khi sửa:** `sudo cp -a /etc/nginx /etc/nginx.bak-$(date +%F)`

---

## B. Trỏ DNS (Cloudflare)

1. Lấy IP thật của server: trong Cloudflare xem bản ghi `A` của `trungtamdaylaixe.vn` (hoặc chạy `curl ifconfig.me` trên server). Không lấy từ `nslookup` nếu bản ghi đang bật proxy.
2. Cloudflare → DNS → *Add record*: Type `A`, Name `qldt`, IPv4 = IP server, Proxy status **DNS only (mây xám)** (để xin chứng chỉ HTTPS ở mục F).
3. Kiểm tra: `nslookup qldt.trungtamdaylaixe.vn` → ra đúng IP server (chờ vài phút nếu chưa ra).

Sau khi xong mục F, có thể bật **Proxied (mây cam)** và đặt SSL/TLS = **Full (strict)** (không bắt buộc).
Tên subdomain nên là một cấp (`qldt`, không phải `a.qldt`) vì chứng chỉ miễn phí của Cloudflare không phủ cấp hai.

---

## C. Tạo tài khoản `deploy` và khóa SSH cho GitHub

**C1. Trên máy Windows (PowerShell)** – tạo cặp khóa riêng cho CI:
```powershell
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\ttdtlx_deploy" -N '""' -C "github-actions-ttdtlx"
Get-Content "$env:USERPROFILE\.ssh\ttdtlx_deploy.pub"
```
Dòng in ra (bắt đầu bằng `ssh-ed25519 AAAA...`) là **khóa công khai** – copy lại. Không gửi file `ttdtlx_deploy` (khóa riêng) cho ai.

**C2. Trên server** – tạo user `deploy` (không có mật khẩu, chỉ đăng nhập bằng khóa):
```bash
sudo adduser --disabled-password --gecos "" deploy
sudo install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
echo 'DÁN_KHÓA_CÔNG_KHAI_Ở_ĐÂY' | sudo tee /home/deploy/.ssh/authorized_keys >/dev/null
sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys
sudo chmod 600 /home/deploy/.ssh/authorized_keys
```

**C3. Kiểm tra từ Windows** (SSH cổng khác 22 thì thêm `-p CỔNG`):
```powershell
ssh -i "$env:USERPROFILE\.ssh\ttdtlx_deploy" deploy@SERVER_IP "echo dang-nhap-OK"
```
Phải in `dang-nhap-OK` mà không hỏi mật khẩu.

---

## D. Cài Docker (bỏ qua nếu `docker compose version` đã chạy được và là v2)

```bash
curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
sudo sh /tmp/get-docker.sh
sudo systemctl enable --now docker
sudo usermod -aG docker deploy
docker --version && docker compose version
sudo -iu deploy docker run --rm hello-world     # phải in "Hello from Docker!"
```
Cài Docker không làm ảnh hưởng Nginx/MySQL/WordPress hiện có.

---

## E. Tạo thư mục và file `.env` trên server

File `.env` **chỉ nằm trên server** (CI không đụng tới), chứa mật khẩu và khóa bí mật.
```bash
sudo mkdir -p /opt/ttdtlx/prod
sudo chown -R deploy:deploy /opt/ttdtlx
sudo -iu deploy
cd /opt/ttdtlx/prod
cat > .env <<EOF
APP_ENV=prod
WEB_PORT=3000
WEB_ORIGIN=https://qldt.trungtamdaylaixe.vn
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 16)
MYSQL_DATABASE=ttdtlx
MYSQL_USER=ttdtlx
MYSQL_PASSWORD=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -hex 32)
JOBS_DISABLED=0
VAPID_SUBJECT=mailto:email-quan-tri@trungtamdaylaixe.vn
EOF
chmod 600 .env
cat .env
exit
```
Quan trọng:
- **Sao lưu file `.env`** vào nơi an toàn (trình quản lý mật khẩu). Mật khẩu MySQL chỉ được áp dụng lúc tạo CSDL lần đầu; mất file là không vào lại được dữ liệu.
- `WEB_ORIGIN` phải trùng **chính xác** địa chỉ gõ trên trình duyệt (có `https://`, không có `/` cuối).
- Gửi email (tuỳ chọn): thêm `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Để trống thì hệ thống không gửi thư.
- Không có dòng `COMPOSE_PROFILES=proxy` (dùng Nginx sẵn có, không dùng Caddy kèm theo).

---

## F. Cấu hình Nginx + HTTPS cho subdomain

> Chỉ **thêm** một vhost mới, không sửa vhost của các site WordPress. Luôn `nginx -t` trước khi nạp lại.

```bash
sudo tee /etc/nginx/sites-available/ttdtlx.conf >/dev/null <<'EOF'
server {
    listen 80;
    server_name qldt.trungtamdaylaixe.vn;
    client_max_body_size 25m;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
EOF
sudo ln -s /etc/nginx/sites-available/ttdtlx.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```
Nếu server dùng `/etc/nginx/conf.d/`: lưu thành `/etc/nginx/conf.d/ttdtlx.conf` (không cần `ln`). Nếu dùng **Apache**: báo tôi, tôi gửi bản vhost Apache.

Cấp chứng chỉ HTTPS (Let's Encrypt), tự gia hạn:
```bash
sudo apt-get install -y certbot python3-certbot-nginx     # nếu chưa có certbot
sudo certbot --nginx -d qldt.trungtamdaylaixe.vn -m email-cua-ban@trungtamdaylaixe.vn --agree-tos --redirect -n
sudo certbot renew --dry-run                                # phải báo thành công
curl -I https://qldt.trungtamdaylaixe.vn                    # 502 là đúng ở thời điểm này (app chưa chạy); KHÔNG được lỗi chứng chỉ
```

---

## G. Khai báo secret và biến trên GitHub (Windows, PowerShell)

`gh` đã đăng nhập sẵn. Repo: `mamblenguyen/TTDTLX`. Environment `production` đã được tạo (chỉ nhận nhánh `production`).

**G1. Đối chiếu dấu vân tay máy chủ** (chống giả mạo). Trên server:
```bash
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```
Trên Windows:
```powershell
ssh-keyscan -t ed25519 SERVER_IP | ssh-keygen -lf -
```
Hai dòng phải có **cùng chuỗi `SHA256:...`**. Nếu server không có khóa ed25519, báo tôi.

**G2. Đặt secret/biến:**
```powershell
$R   = "mamblenguyen/TTDTLX"
$IP  = "SERVER_IP"
$KEY = "$env:USERPROFILE\.ssh\ttdtlx_deploy"
$e   = "production"

gh secret set SSH_HOST --env $e --repo $R --body $IP
gh secret set SSH_USER --env $e --repo $R --body "deploy"
gh secret set SSH_PORT --env $e --repo $R --body "22"
((Get-Content $KEY -Raw) -replace "`r`n","`n") | gh secret set SSH_PRIVATE_KEY --env $e --repo $R
(ssh-keyscan -t ed25519 $IP 2>$null) | gh secret set SSH_KNOWN_HOSTS --env $e --repo $R
gh variable set DEPLOY_PATH --env $e --repo $R --body "/opt/ttdtlx/prod"
gh variable set APP_URL     --env $e --repo $R --body "https://qldt.trungtamdaylaixe.vn"
```

**G3. Kiểm tra đã đủ:**
```powershell
gh secret list   --env production --repo $R
gh variable list --env production --repo $R
```
Phải có đủ secret `SSH_HOST SSH_USER SSH_PORT SSH_PRIVATE_KEY SSH_KNOWN_HOSTS` và biến `DEPLOY_PATH APP_URL`.

---

## H. Deploy lần đầu lên server

Chỉ làm khi A–G đã xong. Nhánh `dev` đã chứa mọi thứ cần thiết; đưa nó sang `production`:
```powershell
git checkout dev; git pull
gh pr create --base production --head dev --title "Release: lan trien khai dau tien" --body "Trien khai lan dau"
gh pr checks --repo $R --watch      # phải xanh: guard-source-branch, build-test, e2e
gh pr merge --merge                 # KHÔNG dùng --delete-branch (không xóa nhánh dev)
```
Merge xong, workflow **CD** chạy trên `production`; các job phải xanh theo thứ tự:
`ci` → `meta` → `build (api)` + `build (web)` → `smoke` → `deploy`.
Job `deploy` lần lượt: kiểm tra secret → SSH → chép file → kiểm tra server (Docker, `.env`) → chạy `deploy.sh` (kéo image, sao lưu DB, migrate, khởi động, chờ healthy) → kiểm tra `https://qldt.trungtamdaylaixe.vn` → tạo GitHub Release.

Theo dõi: `gh run watch --repo $R` (chọn lần chạy mới nhất của nhánh `production`).

Kiểm tra trên server:
```bash
sudo -iu deploy
cd /opt/ttdtlx/prod
docker compose ps                     # mysql, api, web "healthy/running"; migrate "exited (0)"
cat .current-tag
curl -s http://127.0.0.1:3000/api/auth/status      # {"hasStaff":false}
```
Nếu `deploy` lỗi giữa chừng: `deploy.sh` tự quay về bản cũ (lần đầu chưa có bản cũ thì dừng lại). Xem mục M.

---

## I. Tạo tài khoản quản trị đầu tiên

1. Mở `https://qldt.trungtamdaylaixe.vn/admin` → màn hình **"Khởi tạo tài khoản Quản trị viên"** (chỉ xuất hiện khi chưa có tài khoản nào). Nhập họ tên, tên đăng nhập, **mật khẩu mạnh** → đăng nhập.
2. Kiểm tra nhanh: tạo một học viên, một buổi học, xuất Excel "Lịch tổng", đăng xuất/đăng nhập lại.
3. Kiểm tra khởi động lại: `cd /opt/ttdtlx/prod && docker compose restart` → dữ liệu còn nguyên. Khi ít người dùng WordPress, thử `sudo reboot` → sau khi lên, `docker compose ps` phải tự chạy lại.
4. Có thể bật Cloudflare proxy (mây cam) + SSL Full (strict) từ lúc này (mục B).

---

## J. Quy trình làm việc hằng ngày: mỗi thay đổi đi qua đủ 3 bước

**Bước 1 – nhánh riêng → `dev`**
```powershell
git checkout dev; git pull
git checkout -b feature/ten-thay-doi
# ... sửa code ...
git add <các file>; git commit -m "feat(...): mo ta ngan bang tieng Anh"
git push -u origin feature/ten-thay-doi
gh pr create --base dev --head feature/ten-thay-doi --fill     # CI chạy trên PR: build-test + e2e
gh pr checks --watch                                            # chờ xanh
gh pr merge --merge --delete-branch                             # vào dev
```

**Bước 2 – test ở local trên `dev`** (GitHub lúc này chạy CI + `smoke` cho nhánh `dev`, không deploy)
```powershell
git checkout dev; git pull
npm install
npm run dev            # API http://localhost:4000, web http://localhost:3000/admin
```
Test chức năng vừa làm. Nếu lỗi: quay lại bước 1 sửa tiếp (nhánh mới → PR vào `dev`).
Khi nhánh `dev` xanh trên GitHub (CI + smoke) và test local ổn mới sang bước 3.

**Bước 3 – `dev` → `production` (tự deploy lên server)**
```powershell
gh pr create --base production --head dev --title "Release: <mo ta ngan>" --body "Da test o local"
gh pr checks --watch        # xanh: guard-source-branch, build-test, e2e
gh pr merge --merge         # KHÔNG --delete-branch
gh run watch                # chọn lần chạy CD của nhánh production; xanh toàn bộ = đã lên server
```
Lưu ý:
- Mỗi lần merge vào `production` là deploy ngay (không có bước duyệt tay). `deploy.sh` luôn sao lưu DB trước và tự quay về bản cũ nếu lỗi.
- PR vào `production` chỉ được tạo từ `dev` (job `guard-source-branch` báo đỏ nếu từ nhánh khác), nhưng gói Free không chặn được push thẳng — đừng push thẳng vào `production`/`dev`.
- Có migration CSDL mới: viết theo kiểu tương thích ngược (thêm cột/bảng trước, xóa ở lần phát hành sau) để rollback image không làm hỏng dữ liệu.

---

## K. Chuyển dữ liệu có sẵn từ máy local lên server (tuỳ chọn – bỏ qua nếu bắt đầu với CSDL trống)

Làm **sau** lần deploy đầu thành công:
```powershell
mysqldump -u root -p --single-transaction --default-character-set=utf8mb4 TEN_DB_LOCAL | gzip > local.sql.gz
scp -i "$env:USERPROFILE\.ssh\ttdtlx_deploy" local.sql.gz deploy@SERVER_IP:/opt/ttdtlx/prod/
```
```bash
cd /opt/ttdtlx/prod
docker compose stop api web
gunzip -c local.sql.gz | docker compose exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
rm local.sql.gz
docker compose start api web
```
Sau đó phát hành lại một lần (bước 3) để áp dụng migration còn thiếu nếu CSDL local cũ hơn. File tải lên (thư mục `uploads/private` ở local) chép vào volume:
```bash
# đặt thư mục "private" trong thư mục hiện tại rồi chạy:
docker run --rm -v ttdtlx-prod_uploads:/data -v "$PWD":/src alpine sh -c "cp -a /src/private/. /data/ && chown -R 1000:1000 /data"
```

---

## L. Vận hành

```bash
cd /opt/ttdtlx/prod
docker compose ps                         # trạng thái
docker compose logs -f --tail=100 api     # nhật ký (api | web | mysql)
docker stats --no-stream                  # RAM từng container
cat .current-tag .previous-tag            # bản đang chạy / bản trước
ls -lh backups/                           # sao lưu DB tự động trước mỗi lần deploy (giữ 14 bản)
```
- **Rollback**: GitHub → Actions → *Rollback* → Run workflow (để trống tag = bản trước). Rollback chỉ quay image, không hoàn tác migration; nếu bản lỗi đã đổi CSDL thì khôi phục thêm file sao lưu:
  ```bash
  docker compose stop api web
  gunzip -c backups/db-XXXX.sql.gz | docker compose exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
  docker compose start api web
  ```
- **Sao lưu hằng ngày**, thêm vào `crontab -e` của user `deploy`:
  ```cron
  0 2 * * * cd /opt/ttdtlx/prod && docker compose exec -T mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines "$MYSQL_DATABASE"' | gzip > backups/db-daily-$(date +\%F).sql.gz && find backups -name 'db-daily-*' -mtime +14 -delete
  30 2 * * 0 docker run --rm -v ttdtlx-prod_uploads:/data -v /opt/ttdtlx/prod/backups:/b alpine tar czf /b/uploads-$(date +\%F).tgz -C /data .
  ```
  Nên chép `backups/` sang nơi khác (máy khác/ổ đám mây); cùng ổ đĩa với server không phải bản sao lưu thật.
- **Theo dõi RAM** (server dùng chung với WordPress): `free -h`; `sudo dmesg -T | grep -i "out of memory"` (có dòng nào nghĩa là từng có tiến trình bị tắt vì hết RAM).
- **Gia hạn HTTPS**: certbot tự chạy; kiểm tra `sudo certbot renew --dry-run`.
- **Dọn rác Docker** (định kỳ): `docker image prune -af --filter "until=720h"`. Đĩa đang dùng ~76%, nên theo dõi `df -h /`.

---

## M. Xử lý sự cố thường gặp

| Triệu chứng | Nguyên nhân & cách xử lý |
|---|---|
| `deploy` báo `Environment 'production' thiếu SSH_HOST` (hoặc biến khác) | Chưa đặt secret/biến — làm lại mục G, kiểm tra bằng G3 |
| `Host key verification failed` | `SSH_KNOWN_HOSTS` sai/thiếu — làm lại G1, G2 |
| `Permission denied (publickey)` | Sai khóa công khai trong `/home/deploy/.ssh/authorized_keys` hoặc sai quyền (700/600) — làm lại C2, C3 |
| `server chưa cài Docker Compose v2` / `permission denied ... docker.sock` | Mục D: chưa cài, hoặc `deploy` chưa vào nhóm `docker` (cần đăng nhập SSH mới) |
| `thiếu .../.env trên server` hoặc `.env thiếu giá trị ...` | Làm lại mục E |
| `port is already allocated` | Cổng `WEB_PORT` bị chiếm — đổi số trong `.env` **và** trong `proxy_pass` của Nginx |
| `exec format error` | Server là ARM — báo tôi để build bản `linux/arm64` |
| Mở domain thấy `502 Bad Gateway` | Container chưa chạy hoặc sai cổng: `docker compose ps`, đối chiếu `WEB_PORT` với `proxy_pass` |
| Đăng nhập xong bị văng ra / không giữ phiên | Phải dùng **HTTPS**; `WEB_ORIGIN` phải trùng địa chỉ trên trình duyệt; vhost :443 phải gửi `X-Forwarded-Proto https` |
| Tải file/Excel lớn lỗi `413` | Tăng `client_max_body_size` trong vhost Nginx |
| `certbot` thất bại | DNS chưa trỏ đúng, cổng 80 bị chặn, hoặc Cloudflare đang để mây cam — kiểm tra mục B |
| `smoke` đỏ trên CI | Lỗi nằm ở image/compose (chưa đụng tới server) — xem log job `smoke`, gửi cho tôi |
| `deploy` lỗi giữa chừng | `deploy.sh` tự quay về bản cũ; xem log và `docker compose logs`; CSDL đã sao lưu trong `backups/` |

---

## N. Trang quản trị CSDL (kiểu phpMyAdmin) trên một subdomain riêng

Lưu ý: phpMyAdmin có sẵn trên server (MySQL 9.x, `localhost`) là của **các site WordPress**. CSDL của dự án này là MySQL 8 nằm **trong Docker**, phpMyAdmin cũ **không thấy** được. Vì vậy cần một phpMyAdmin riêng (đã có sẵn trong `docker-compose.yml`, mặc định tắt).

> Đưa trang quản trị CSDL ra Internet là rủi ro lớn (bị dò mật khẩu liên tục). Phải bật **đủ 3 lớp**: Cloudflare Access → mật khẩu Nginx → đăng nhập phpMyAdmin.

**N1. DNS (Cloudflare)**: thêm bản ghi `A`, tên `db-qldt`, trỏ về IP server, **Proxied (mây cam)** (bắt buộc để dùng Cloudflare Access). Muốn xin chứng chỉ Let's Encrypt thì để mây xám lúc chạy certbot, xong bật lại cam và đặt SSL/TLS = **Full (strict)**.

**N2. Bật phpMyAdmin** (trên server, user `deploy`):
```bash
cd /opt/ttdtlx/prod
cat >> .env <<'EOT'
COMPOSE_PROFILES=dbadmin
DBADMIN_PORT=8081
DBADMIN_URL=https://db-qldt.trungtamdaylaixe.vn/
EOT
docker compose up -d phpmyadmin
curl -sI http://127.0.0.1:8081 | head -1        # HTTP/1.1 200 OK
```
Khai báo `COMPOSE_PROFILES` trong `.env` giúp các lần deploy sau không gỡ phpMyAdmin đi.

**N3. Mật khẩu lớp Nginx + vhost** (quyền sudo):
```bash
sudo apt-get install -y apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd-ttdtlx quanly_db          # nhập mật khẩu mạnh
sudo tee /etc/nginx/sites-available/ttdtlx-db.conf >/dev/null <<'EOT'
server {
    listen 80;
    server_name db-qldt.trungtamdaylaixe.vn;
    client_max_body_size 128m;
    auth_basic "Quan tri CSDL";
    auth_basic_user_file /etc/nginx/.htpasswd-ttdtlx;
    # allow IP.TINH.CUA.BAN; deny all;     # nếu có IP tĩnh, bỏ dấu # hai dòng này
    location / {
        proxy_pass http://127.0.0.1:8081;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOT
sudo ln -s /etc/nginx/sites-available/ttdtlx-db.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d db-qldt.trungtamdaylaixe.vn -m email-cua-ban@trungtamdaylaixe.vn --agree-tos --redirect -n
```

**N4. Cloudflare Access (lớp ngoài cùng, miễn phí đến 50 người)**: Cloudflare → *Zero Trust* → *Access* → *Applications* → *Add an application* → *Self-hosted* → Domain `db-qldt.trungtamdaylaixe.vn` → Policy **Allow**, Include **Emails** = email của bạn → Login method **One-time PIN**.

**N5. Đăng nhập phpMyAdmin**: máy chủ để mặc định (`mysql`); tài khoản `ttdtlx`, mật khẩu = `MYSQL_PASSWORD` trong `.env` (`grep MYSQL_PASSWORD /opt/ttdtlx/prod/.env`). Chỉ dùng `root` khi thật cần.

**N6. Tắt khi không dùng**: xóa dòng `COMPOSE_PROFILES=dbadmin` trong `.env` rồi `docker compose stop phpmyadmin && docker compose rm -f phpmyadmin`.

Khi dùng: **không sửa cấu trúc bảng bằng tay** (schema do Prisma migration quản lý); sao lưu trước khi sửa/xóa dữ liệu production.

**Cách khác không cần subdomain (an toàn nhất)**:
```bash
cd /opt/ttdtlx/prod
docker compose exec mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
```
