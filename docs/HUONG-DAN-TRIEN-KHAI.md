# Hướng dẫn triển khai từng bước (server có sẵn nhiều site WordPress)

Mục tiêu: chạy dự án trên **subdomain** của server hiện có, hai môi trường:

| | Dev (để test) | Production |
|---|---|---|
| Nhánh Git | `dev` | `production` |
| Subdomain (ví dụ) | `dev-qldt.ten-mien.vn` | `qldt.ten-mien.vn` |
| Thư mục trên server | `/opt/ttdtlx/dev` | `/opt/ttdtlx/prod` |
| Cổng nội bộ (chỉ localhost) | `3001` | `3000` |
| Environment GitHub | `dev` | `production` |

> Thay `ten-mien.vn`, `SERVER_IP` và email bằng giá trị thật của bạn. Làm **lần lượt từ A đến M**; xong dev rồi mới làm production.

**Nguyên tắc an toàn vì server đang chạy WordPress thật:** dự án này KHÔNG chiếm cổng 80/443 và KHÔNG đụng MySQL/Nginx hiện có.
Nó chạy trong Docker, chỉ mở cổng nội bộ `127.0.0.1:3000/3001`; Nginx (hoặc Apache) sẵn có chuyển tiếp subdomain vào đó. MySQL của dự án là container riêng, không mở ra ngoài.

---

## A. Khảo sát server (chỉ xem, không thay đổi gì)

SSH vào server rồi chạy:

```bash
whoami && sudo -v && echo "sudo OK"          # phải có quyền sudo
uname -m                                       # PHẢI là x86_64 (xem ghi chú 1)
lsb_release -ds 2>/dev/null || cat /etc/os-release | head -2
nproc; free -h; df -h /                        # RAM/đĩa (xem ghi chú 2)
sudo ss -ltnp | grep -E ':(80|443|3000|3001)\b'   # ai đang giữ các cổng này
systemctl is-active nginx apache2 httpd lsws 2>/dev/null
command -v docker nginx apache2 certbot
sudo ufw status 2>/dev/null | head -5
```

Ghi chú:
1. `uname -m` ra `aarch64`/`arm64` thì **dừng lại** và báo tôi: image hiện build cho x86_64, cần thêm bản ARM.
2. Cần còn trống tối thiểu: **production ~1.5 GB RAM**, **dev ~1.5 GB RAM**, **10 GB đĩa**. Chạy `free -h`, cột `available` nên ≥ 3 GB nếu chạy cả hai. Thiếu thì chỉ chạy dev khi cần test (xem mục L).
3. Cổng 3000/3001 phải **chưa** có ai nghe. Nếu đã bị chiếm, chọn cổng khác (ví dụ 3100/3101) và dùng đúng cổng đó ở mục E và F.
4. Xác định web server đang dùng cổng 80/443: **nginx** hay **apache2/httpd** (hoặc `lsws` = OpenLiteSpeed). Nếu server dùng bảng điều khiển (aaPanel, CyberPanel, Plesk, CloudPanel…) hãy báo tôi để chỉnh bước F cho đúng.

---

## B. Trỏ DNS cho 2 subdomain

Tại nơi quản lý tên miền, thêm bản ghi:

| Loại | Tên | Giá trị |
|---|---|---|
| A | `dev-qldt` | `SERVER_IP` |
| A | `qldt` | `SERVER_IP` |

Kiểm tra từ máy bạn (chờ vài phút nếu chưa ra):

```powershell
nslookup dev-qldt.ten-mien.vn
nslookup qldt.ten-mien.vn
```
Phải trả về đúng `SERVER_IP`. Nếu dùng Cloudflare: để **DNS only (mây xám)** trong lúc xin chứng chỉ ở bước F, sau đó có thể bật proxy với chế độ SSL **Full (strict)**.

---

## C. Tạo tài khoản `deploy` và khóa SSH cho GitHub

**C1. Trên máy Windows của bạn (PowerShell)** – tạo cặp khóa riêng cho CI:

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

**C3. Kiểm tra từ Windows** (nếu SSH không dùng cổng 22 thì thêm `-p CỔNG`):

```powershell
ssh -i "$env:USERPROFILE\.ssh\ttdtlx_deploy" deploy@SERVER_IP "echo dang-nhap-OK"
```
Phải in `dang-nhap-OK` mà không hỏi mật khẩu.

---

## D. Cài Docker (bỏ qua nếu `command -v docker` ở bước A đã có và `docker compose version` chạy được)

```bash
curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
sudo sh /tmp/get-docker.sh
sudo systemctl enable --now docker
sudo usermod -aG docker deploy          # cho phép user deploy chạy docker
docker --version && docker compose version
sudo -iu deploy docker run --rm hello-world     # phải in "Hello from Docker!"
```
Yêu cầu: **Docker Compose v2** (`docker compose version` hiển thị v2.x). Cài Docker không làm ảnh hưởng Nginx/MySQL/WordPress hiện có.

---

## E. Tạo thư mục và file `.env` trên server

File `.env` **chỉ nằm trên server** (CI không đụng tới), chứa mật khẩu và khóa bí mật.

```bash
sudo mkdir -p /opt/ttdtlx/dev /opt/ttdtlx/prod
sudo chown -R deploy:deploy /opt/ttdtlx
sudo -iu deploy
```

**E1. Môi trường dev** (chạy bằng user `deploy`):

```bash
cd /opt/ttdtlx/dev
cat > .env <<EOF
APP_ENV=dev
WEB_PORT=3001
WEB_ORIGIN=https://dev-qldt.ten-mien.vn
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 16)
MYSQL_DATABASE=ttdtlx
MYSQL_USER=ttdtlx
MYSQL_PASSWORD=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -hex 32)
JOBS_DISABLED=0
VAPID_SUBJECT=mailto:email-quan-tri@ten-mien.vn
EOF
chmod 600 .env
cat .env
```

**E2. Môi trường production** (giá trị bí mật **khác** dev):

```bash
cd /opt/ttdtlx/prod
cat > .env <<EOF
APP_ENV=prod
WEB_PORT=3000
WEB_ORIGIN=https://qldt.ten-mien.vn
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 16)
MYSQL_DATABASE=ttdtlx
MYSQL_USER=ttdtlx
MYSQL_PASSWORD=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -hex 32)
JOBS_DISABLED=0
VAPID_SUBJECT=mailto:email-quan-tri@ten-mien.vn
EOF
chmod 600 .env
```
Quan trọng:
- **Sao lưu** hai file `.env` này vào nơi an toàn (trình quản lý mật khẩu). Mật khẩu MySQL chỉ được áp dụng lúc tạo CSDL lần đầu; mất file là không vào lại được dữ liệu.
- `WEB_ORIGIN` phải trùng **chính xác** địa chỉ bạn gõ trên trình duyệt (có `https://`, không có `/` cuối).
- Tuỳ chọn gửi email: thêm `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Để trống thì hệ thống không gửi thư.
- Không có dòng `COMPOSE_PROFILES=proxy` (vì dùng Nginx/Apache sẵn có, không dùng Caddy kèm theo).

Thoát user deploy: `exit`.

---

## F. Cấu hình Nginx/Apache + HTTPS cho 2 subdomain

> Bước này là **thêm** hai vhost mới; không sửa vhost của các site WordPress. Luôn kiểm tra cú pháp trước khi nạp lại.

### F1. Nếu server dùng **Nginx** (Ubuntu/Debian)

```bash
sudo tee /etc/nginx/sites-available/ttdtlx-dev.conf >/dev/null <<'EOF'
server {
    listen 80;
    server_name dev-qldt.ten-mien.vn;
    client_max_body_size 25m;
    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
EOF
sudo tee /etc/nginx/sites-available/ttdtlx-prod.conf >/dev/null <<'EOF'
server {
    listen 80;
    server_name qldt.ten-mien.vn;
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
sudo ln -s /etc/nginx/sites-available/ttdtlx-dev.conf  /etc/nginx/sites-enabled/
sudo ln -s /etc/nginx/sites-available/ttdtlx-prod.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```
Nếu server dùng thư mục `/etc/nginx/conf.d/` (CentOS/Alma…): lưu hai file thành `/etc/nginx/conf.d/ttdtlx-dev.conf` và `ttdtlx-prod.conf` (không cần `ln`).

Cấp chứng chỉ HTTPS (Let's Encrypt), tự gia hạn:

```bash
sudo apt-get install -y certbot python3-certbot-nginx     # nếu chưa có certbot
sudo certbot --nginx -d dev-qldt.ten-mien.vn -d qldt.ten-mien.vn \
  -m email-cua-ban@ten-mien.vn --agree-tos --redirect -n
sudo certbot renew --dry-run                                # phải báo thành công
```
(Lúc này mở domain sẽ thấy `502 Bad Gateway` – bình thường vì ứng dụng chưa chạy.)

### F2. Nếu server dùng **Apache**

```bash
sudo a2enmod proxy proxy_http headers ssl rewrite
sudo tee /etc/apache2/sites-available/ttdtlx-dev.conf >/dev/null <<'EOF'
<VirtualHost *:80>
    ServerName dev-qldt.ten-mien.vn
    ProxyPreserveHost On
    RequestHeader set X-Forwarded-Proto "http"
    ProxyPass / http://127.0.0.1:3001/
    ProxyPassReverse / http://127.0.0.1:3001/
    LimitRequestBody 26214400
</VirtualHost>
EOF
sudo tee /etc/apache2/sites-available/ttdtlx-prod.conf >/dev/null <<'EOF'
<VirtualHost *:80>
    ServerName qldt.ten-mien.vn
    ProxyPreserveHost On
    RequestHeader set X-Forwarded-Proto "http"
    ProxyPass / http://127.0.0.1:3000/
    ProxyPassReverse / http://127.0.0.1:3000/
    LimitRequestBody 26214400
</VirtualHost>
EOF
sudo a2ensite ttdtlx-dev ttdtlx-prod
sudo apache2ctl configtest && sudo systemctl reload apache2
sudo apt-get install -y certbot python3-certbot-apache
sudo certbot --apache -d dev-qldt.ten-mien.vn -d qldt.ten-mien.vn \
  -m email-cua-ban@ten-mien.vn --agree-tos --redirect -n
```
Sau khi certbot tạo vhost `:443`, thêm vào mỗi vhost `:443` của hai domain này dòng `RequestHeader set X-Forwarded-Proto "https"`, rồi `sudo apache2ctl configtest && sudo systemctl reload apache2`.

### F3. Kiểm tra
```bash
curl -I https://dev-qldt.ten-mien.vn     # 502 là đúng ở thời điểm này, KHÔNG được là lỗi chứng chỉ
```

---

## G. Khai báo secret và biến trên GitHub (chạy trên máy Windows, PowerShell)

`gh` của bạn đã đăng nhập sẵn. Repo: `mamblenguyen/TTDTLX`.

**G1. Kiểm tra dấu vân tay máy chủ** (chống bị giả mạo máy chủ). Trên server:
```bash
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```
Trên Windows:
```powershell
ssh-keyscan -t ed25519 SERVER_IP | ssh-keygen -lf -
```
Hai dòng phải có **cùng chuỗi `SHA256:...`**. Nếu server không có khóa ed25519, báo tôi để dùng rsa.

**G2. Đặt secret/biến cho cả hai environment:**

```powershell
$R  = "mamblenguyen/TTDTLX"
$IP = "SERVER_IP"
$KEY = "$env:USERPROFILE\.ssh\ttdtlx_deploy"

foreach ($e in "dev","production") {
  gh secret set SSH_HOST --env $e --repo $R --body $IP
  gh secret set SSH_USER --env $e --repo $R --body "deploy"
  gh secret set SSH_PORT --env $e --repo $R --body "22"
  ((Get-Content $KEY -Raw) -replace "`r`n","`n") | gh secret set SSH_PRIVATE_KEY --env $e --repo $R
  (ssh-keyscan -t ed25519 $IP 2>$null) | gh secret set SSH_KNOWN_HOSTS --env $e --repo $R
}

gh variable set DEPLOY_PATH --env dev        --repo $R --body "/opt/ttdtlx/dev"
gh variable set APP_URL     --env dev        --repo $R --body "https://dev-qldt.ten-mien.vn"
gh variable set DEPLOY_PATH --env production --repo $R --body "/opt/ttdtlx/prod"
gh variable set APP_URL     --env production --repo $R --body "https://qldt.ten-mien.vn"
```

**G3. Kiểm tra đã đủ:**
```powershell
gh secret list   --env dev --repo $R
gh variable list --env dev --repo $R
gh secret list   --env production --repo $R
gh variable list --env production --repo $R
```
Mỗi environment phải có đủ: secret `SSH_HOST SSH_USER SSH_PORT SSH_PRIVATE_KEY SSH_KNOWN_HOSTS` và biến `DEPLOY_PATH APP_URL`.

---

## H. Deploy lên DEV lần đầu

Cách 1 (khuyên dùng) – chạy lại lần CD gần nhất trên `dev`:
```powershell
gh run list --repo $R --branch dev --limit 3
gh run rerun --repo $R <ID_của_lần_chạy_CD_mới_nhất_trên_dev>
gh run watch --repo $R <ID>
```
Cách 2 – đẩy một commit mới lên `dev` (CD tự chạy).

Các job phải **xanh theo thứ tự**: `ci / build-test` → `ci / e2e` → `meta` → `build (api)` + `build (web)` → `smoke` → `deploy`.
Job `deploy` lần lượt: kiểm tra secret → SSH → chép file → kiểm tra server (Docker, `.env`) → chạy `deploy.sh` → kiểm tra truy cập `https://dev-qldt.ten-mien.vn`.

Kiểm tra trên server:
```bash
sudo -iu deploy
cd /opt/ttdtlx/dev
docker compose ps                     # mysql, api, web đều "healthy"/"running"; migrate "exited (0)"
cat .current-tag
curl -s http://127.0.0.1:3001/api/auth/status      # {"hasStaff":false}
```

---

## I. Tạo tài khoản quản trị đầu tiên và test trên DEV

1. Mở `https://dev-qldt.ten-mien.vn/admin` → màn hình **"Khởi tạo tài khoản Quản trị viên"** (chỉ xuất hiện khi chưa có tài khoản nào). Nhập họ tên, tên đăng nhập, mật khẩu mạnh → đăng nhập.
2. Test tối thiểu: tạo khóa học/lớp, tạo học viên, xếp lịch, lập phiếu thu, tải file lên, xuất Excel "Lịch tổng", đăng xuất rồi đăng nhập lại.
3. Test khởi động lại: `cd /opt/ttdtlx/dev && docker compose restart` → dữ liệu vẫn còn.
4. Test khởi động lại máy (làm lúc ít người dùng WordPress): `sudo reboot` → sau khi lên, `docker compose ps` phải tự chạy lại (đã cấu hình `restart: unless-stopped` và `systemctl enable docker`).
5. Dữ liệu mẫu (chỉ dev, tuỳ chọn):
   `docker compose run --rm -e SEED_DEMO_PASSWORD='mat-khau-mau' api npx ts-node apps/api/prisma/seed-demo.ts`

Quy trình làm việc hằng ngày (bước 1 & 2 của luồng 3 bước):
```powershell
git checkout dev; git pull
git checkout -b feature/ten-tinh-nang
# ... sửa code, commit ...
git push -u origin feature/ten-tinh-nang
gh pr create --base dev --head feature/ten-tinh-nang --fill       # CI chạy trên PR
gh pr merge --merge --delete-branch                               # merge xong -> tự deploy lên DEV
```

---

## J. Đưa lên PRODUCTION (bước 3)

Chỉ làm khi DEV đã chạy tốt (mục I) và đã làm xong mục E2, F, G cho production.

```powershell
gh pr create --base production --head dev --title "Release: <mô tả ngắn>" --body "Đã test trên dev"
gh pr checks --repo $R --watch          # phải xanh: guard-source-branch, build-test, e2e
gh pr merge --merge                     # KHÔNG xóa nhánh dev
```
Merge xong, workflow CD chạy trên `production`: kiểm tra → build → **smoke** → deploy → kiểm tra `https://qldt.ten-mien.vn` → tạo GitHub Release.
> Gói GitHub Free + repo private **không có** bước duyệt tay: merge là deploy ngay. Hãy chắc chắn trước khi bấm merge.

Sau lần đầu: mở `https://qldt.ten-mien.vn/admin` → khởi tạo quản trị viên production (mật khẩu khác dev).

---

## K. Chuyển dữ liệu có sẵn từ máy local lên server (tuỳ chọn – bỏ qua nếu bắt đầu với CSDL trống)

Làm **sau** lần deploy đầu thành công (khi container MySQL đã tồn tại):

```powershell
# Trên Windows: xuất CSDL local
mysqldump -u root -p --single-transaction --default-character-set=utf8mb4 TEN_DB_LOCAL | gzip > local.sql.gz
scp -i "$env:USERPROFILE\.ssh\ttdtlx_deploy" local.sql.gz deploy@SERVER_IP:/opt/ttdtlx/prod/
```
```bash
# Trên server (user deploy)
cd /opt/ttdtlx/prod
docker compose stop api web
gunzip -c local.sql.gz | docker compose exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
rm local.sql.gz
docker compose start api web
```
Sau đó chạy lại CD một lần để áp dụng các migration còn thiếu (nếu CSDL local cũ hơn). File tải lên (thư mục `uploads/private` ở local) chép vào volume:
```bash
docker run --rm -v ttdtlx-prod_uploads:/data -v "$PWD":/src alpine sh -c "cp -a /src/private/. /data/ && chown -R 1000:1000 /data"
```
(đặt thư mục `private` cạnh lệnh trước, user `node` trong image có uid 1000.)

---

## L. Vận hành hằng ngày

```bash
cd /opt/ttdtlx/prod
docker compose ps                         # trạng thái
docker compose logs -f --tail=100 api     # nhật ký (api | web | mysql)
cat .current-tag .previous-tag            # bản đang chạy / bản trước
ls -lh backups/                           # sao lưu DB tự động trước mỗi lần deploy (giữ 14 bản)
```
- **Rollback**: GitHub → Actions → *Rollback* → Run workflow → chọn `production` (để trống tag = bản trước). Rollback chỉ quay image, không hoàn tác migration; nếu bản lỗi đã đổi CSDL, khôi phục thêm file sao lưu:
  ```bash
  docker compose stop api web
  gunzip -c backups/db-XXXX.sql.gz | docker compose exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
  docker compose start api web
  ```
- **Sao lưu hằng ngày** (production), thêm vào `crontab -e` của user `deploy`:
  ```cron
  0 2 * * * cd /opt/ttdtlx/prod && docker compose exec -T mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines "$MYSQL_DATABASE"' | gzip > backups/db-daily-$(date +\%F).sql.gz && find backups -name 'db-daily-*' -mtime +14 -delete
  30 2 * * 0 docker run --rm -v ttdtlx-prod_uploads:/data -v /opt/ttdtlx/prod/backups:/b alpine tar czf /b/uploads-$(date +\%F).tgz -C /data .
  ```
  Nên chép thư mục `backups/` sang nơi khác (máy khác/ổ đám mây) vì cùng ổ đĩa với server không phải bản sao lưu thật.
- **Tiết kiệm RAM**: dev không dùng thì tắt: `cd /opt/ttdtlx/dev && docker compose stop` (bật lại: `docker compose start`; lần deploy kế tiếp tự khởi động lại).
- **Gia hạn HTTPS**: certbot tự chạy; kiểm tra `sudo certbot renew --dry-run`.
- **Dọn rác Docker** (định kỳ): `docker image prune -af --filter "until=720h"`.

---

## M. Xử lý sự cố thường gặp

| Triệu chứng | Nguyên nhân & cách xử lý |
|---|---|
| `deploy` báo `Environment ... thiếu SSH_HOST` (hoặc biến khác) | Chưa đặt secret/biến — làm lại mục G, kiểm tra bằng G3 |
| `Host key verification failed` | `SSH_KNOWN_HOSTS` sai/thiếu — làm lại G1, G2 |
| `Permission denied (publickey)` | Sai khóa công khai trong `/home/deploy/.ssh/authorized_keys` hoặc sai quyền (700/600) — làm lại C2, C3 |
| `server chưa cài Docker Compose v2` / `permission denied ... docker.sock` | Mục D: chưa cài hoặc `deploy` chưa vào nhóm `docker` (cần đăng nhập SSH mới) |
| `thiếu .../.env trên server` hoặc `.env thiếu giá trị ...` | Làm lại mục E |
| `port is already allocated` | Cổng `WEB_PORT` đã bị chiếm — đổi số trong `.env` **và** trong vhost Nginx/Apache |
| `exec format error` | Server là ARM — báo tôi để build bản `linux/arm64` |
| Mở domain thấy `502 Bad Gateway` | Container chưa chạy hoặc sai cổng: `docker compose ps`, đối chiếu `WEB_PORT` với `proxy_pass` |
| Đăng nhập xong bị văng ra / không giữ phiên | Phải truy cập bằng **HTTPS**; `WEB_ORIGIN` phải trùng địa chỉ trên trình duyệt; vhost :443 phải gửi `X-Forwarded-Proto https` |
| Tải file/Excel lớn bị lỗi `413` | Tăng `client_max_body_size` (Nginx) / `LimitRequestBody` (Apache) |
| `certbot` thất bại | DNS chưa trỏ đúng, cổng 80 bị chặn (firewall/Cloudflare proxy) — kiểm tra bước B |
| `smoke` đỏ trên CI | Lỗi nằm ở image/compose (chưa đụng tới server) — xem log job `smoke` rồi gửi cho tôi |
| `deploy` lỗi giữa chừng | `deploy.sh` tự quay về bản cũ; xem log và `docker compose logs`; CSDL đã được sao lưu trong `backups/` |

---

## N. Trang quản trị CSDL (kiểu phpMyAdmin) trên một subdomain riêng

Lưu ý: phpMyAdmin có sẵn trên server (MySQL 9.x, `localhost`) là của **các site WordPress**. CSDL của dự án này là MySQL 8 nằm **trong Docker**, phpMyAdmin cũ **không thấy** được. Vì vậy cần một phpMyAdmin riêng chạy cạnh dự án (đã có sẵn trong `docker-compose.yml`, mặc định tắt).

> Đưa trang quản trị CSDL ra Internet là rủi ro lớn (bị dò mật khẩu liên tục). Phải bật **đủ 3 lớp**: Cloudflare Access → mật khẩu Nginx → đăng nhập phpMyAdmin.

**N1. DNS (Cloudflare)**: thêm bản ghi `A`, tên `db-qldt`, trỏ về IP server, Proxy status **Proxied (mây cam)**. (Nếu cần xin chứng chỉ Let's Encrypt thì để mây xám lúc chạy certbot, xong bật lại cam và đặt SSL/TLS = **Full (strict)**.)

**N2. Bật phpMyAdmin** (trên server, user `deploy`, thư mục môi trường cần xem — ví dụ production):
```bash
cd /opt/ttdtlx/prod
cat >> .env <<'EOT'
COMPOSE_PROFILES=dbadmin
DBADMIN_PORT=8081
DBADMIN_URL=https://db-qldt.ten-mien.vn/
EOT
docker compose up -d phpmyadmin
curl -sI http://127.0.0.1:8081 | head -1        # HTTP/1.1 200 OK
```
(Với dev dùng `DBADMIN_PORT=8082` và tên miền `db-dev-qldt...` để không trùng cổng.) Khai báo `COMPOSE_PROFILES` trong `.env` giúp các lần deploy sau không gỡ phpMyAdmin đi.

**N3. Mật khẩu lớp Nginx + vhost** (trên server, quyền sudo):
```bash
sudo apt-get install -y apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd-ttdtlx quanly_db          # nhập mật khẩu mạnh
sudo tee /etc/nginx/sites-available/ttdtlx-db.conf >/dev/null <<'EOT'
server {
    listen 80;
    server_name db-qldt.ten-mien.vn;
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
sudo certbot --nginx -d db-qldt.ten-mien.vn -m email-cua-ban@ten-mien.vn --agree-tos --redirect -n
```

**N4. Cloudflare Access (lớp ngoài cùng, miễn phí đến 50 người)**: Cloudflare → *Zero Trust* → *Access* → *Applications* → *Add an application* → *Self-hosted* → Domain `db-qldt.ten-mien.vn` → Policy **Allow**, Include **Emails** = email của bạn → Login method **One-time PIN**. Từ đó mở trang sẽ phải nhập mã gửi qua email trước.

**N5. Đăng nhập phpMyAdmin**: máy chủ để mặc định (`mysql`); tài khoản `ttdtlx`, mật khẩu = `MYSQL_PASSWORD` trong `.env` (`grep MYSQL_PASSWORD /opt/ttdtlx/prod/.env`). Chỉ dùng `root` (`MYSQL_ROOT_PASSWORD`) khi thật cần.

**N6. Tắt khi không dùng**: xóa dòng `COMPOSE_PROFILES=dbadmin` trong `.env` rồi `docker compose stop phpmyadmin && docker compose rm -f phpmyadmin`.

Lưu ý khi dùng: **không sửa cấu trúc bảng bằng tay** (schema do Prisma migration quản lý, sửa tay sẽ làm lệch); trước khi sửa/xóa dữ liệu production hãy sao lưu; mọi thay đổi nên đi qua ứng dụng.

**Cách khác không cần subdomain (an toàn nhất)**: dùng dòng lệnh qua SSH:
```bash
cd /opt/ttdtlx/prod
docker compose exec mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
```
