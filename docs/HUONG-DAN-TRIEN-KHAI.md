# Hướng dẫn triển khai từng bước (server sau NAT: vào qua Cloudflare Tunnel, deploy bằng runner tự host)

## Mô hình

```
nhánh riêng ──PR──▶ dev ──PR──▶ production ──▶ GitHub Actions ──(runner tự host chạy TRÊN server)──▶ SERVER
   (code)        (test ở local     (tự deploy)                                         │
                  + CI trên GitHub)                          người dùng ──Cloudflare──▶ tunnel riêng (container cloudflared) ──▶ web:3000
```

- **Chỉ có MỘT server: production.** `dev` chỉ là nhánh tích hợp để test ở local; GitHub chạy CI + `smoke` cho `dev` nhưng **không deploy**.
- **Merge vào `production` = deploy ngay** (gói GitHub Free + repo private không có bước duyệt tay).
- Mỗi thay đổi đi qua đủ 3 bước, push từng lần (mục J).

### Hiện trạng server đã khảo sát (để tham khảo)
- Debian 13, x86_64, 10 nhân, RAM 3,8 GB (còn ~1,8 GB), đĩa còn 23 GB. Docker 29.x và Compose v5 **đã cài**, `khang` đã trong nhóm `docker`.
- Server `192.168.100.5` (mạng nội bộ). **Không có cổng 443**; các site WordPress chạy trong Docker ở cổng `8094`, `8095`, `8096`, `8098`. Nginx trên máy chủ chỉ phục vụ site Laravel `365home.vn`, **không liên quan** và dự án này không dùng/đụng nó.
- Tunnel `inet_tunnel` sẵn có của bạn trỏ tới `http://localhost:8080…8090`, tức là bộ kết nối của nó chạy ở **một máy khác** (không phải server này). **Dự án KHÔNG dùng và KHÔNG sửa `inet_tunnel`.** Dự án tự mang theo một tunnel riêng (container `cloudflared`), tạo mới trên Cloudflare.
- Vì server nằm sau NAT (và không có quyền Admin Tailscale) nên GitHub Actions không SSH vào được → dùng **runner tự host cài ngay trên server**: runner chủ động kết nối ra GitHub nhận job, không mở cổng vào, không cần SSH hay Tailscale.

### Giá trị dùng trong hướng dẫn

| | Giá trị |
|---|---|
| Subdomain | `admin.trungtamdaylaixe.vn` |
| Thư mục trên server | `/opt/ttdtlx/prod` |
| Cổng kiểm tra cục bộ trên server | `8100` (web) và `8101` (phpMyAdmin), chỉ mở ở `127.0.0.1`; đang bị dùng bởi site khác: 8094, 8095, 8096, 8098 |
| Tunnel Cloudflare | **mới**, tên `ttdtlx-prod` (không dùng `inet_tunnel`) |
| Runner GitHub trên server | nhãn `ttdtlx-prod`, chạy bằng user `deploy` |
| Environment GitHub | `production` |

**Không ảnh hưởng `trungtamdaylaixe.vn` và `trungtamdaylaixe.vn/admin` cũ:** dự án chỉ thêm một hostname mới (`admin.…`) vào Tunnel; các route và site hiện có không bị sửa. Đường dẫn `/admin` ở tên miền chính và subdomain `admin.` là hai thứ độc lập.

Làm **lần lượt từ A đến I**. Mỗi lệnh đều có cách kiểm tra; dừng lại và hỏi nếu kết quả khác mô tả.

---

## A. Kiểm tra trước khi làm (chỉ đọc)

Trên server:
```bash
ss -ltn | grep -E ':(8100|8101)' || echo "8100 va 8101 con trong"
command -v git curl tar docker
```
1. Mọi lệnh trên đều in kết quả, không thay đổi gì. `git curl tar docker` phải đều có đường dẫn (cần cho runner).
2. Trên Cloudflare, mục **DNS**: tìm bản ghi tên `admin` của `trungtamdaylaixe.vn`. **Phải chưa có.** Nếu đã có, báo tôi (thêm route Tunnel sẽ bị xung đột).
3. (Thông tin) `inet_tunnel` chạy ở máy khác nên **không dùng** cho dự án này; dự án sẽ có tunnel riêng (mục F).

---

## B. Tạo user `deploy` trên server

User riêng cho việc triển khai (không có mật khẩu, không đăng nhập từ xa được). Trên server:
```bash
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo -iu deploy docker version --format '{{.Server.Version}}'     # in số phiên bản Docker, KHÔNG báo permission denied
sudo -iu deploy sh -c 'command -v git curl tar'                    # phải in đủ 3 đường dẫn
```
Báo lỗi `permission denied ... docker.sock`: chạy lại `sudo usermod -aG docker deploy` rồi lệnh thứ hai.

> Người dùng thuộc nhóm `docker` có quyền tương đương root trên máy. Vì vậy `deploy` không có mật khẩu và chỉ chạy runner (mục C).

---

## C. Cài GitHub Actions runner trên server (thay cho SSH/Tailscale)

Server nằm sau mạng nội bộ nên GitHub không SSH vào được, và bạn không có quyền Admin Tailscale. Giải pháp: cài **runner tự host** ngay trên server. Runner **chủ động kết nối ra GitHub** để nhận job (không mở cổng vào, không cần SSH hay Tailscale), và job `deploy` chạy trực tiếp trên server. Mọi thứ vẫn hiện trong tab *Actions*.

**C1. Lấy mã đăng ký runner** (Windows PowerShell; mã sống 1 giờ, chỉ dùng một lần, đừng gửi cho ai):
```powershell
gh api -X POST repos/mamblenguyen/TTDTLX/actions/runners/registration-token -q .token
```

**C2. Tải và cấu hình runner** (server; thay `DÁN_MÃ_ĐĂNG_KÝ`):
```bash
sudo -iu deploy
mkdir -p ~/actions-runner && cd ~/actions-runner
V=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | grep -oP '"tag_name":\s*"v\K[^"]+')
echo "runner $V"
curl -fsSLO https://github.com/actions/runner/releases/download/v${V}/actions-runner-linux-x64-${V}.tar.gz
tar xzf actions-runner-linux-x64-${V}.tar.gz
./config.sh --url https://github.com/mamblenguyen/TTDTLX --token DÁN_MÃ_ĐĂNG_KÝ \
  --name prod-wordpress1 --labels ttdtlx-prod --unattended --replace
exit
```
Cấu hình xong in `Runner successfully added`. Nếu `config.sh` báo thiếu thư viện hệ thống (ví dụ `libicu`), chạy `sudo /home/deploy/actions-runner/bin/installdependencies.sh` (lệnh này cài thêm vài gói qua `apt`, tức là **có thay đổi hệ thống**; xin phép bộ phận quản lý server nếu cần) rồi làm lại `config.sh`.

**C3. Chạy runner như một dịch vụ** (tự khởi động cùng máy):
```bash
cd /home/deploy/actions-runner
sudo ./svc.sh install deploy
sudo ./svc.sh start
sudo ./svc.sh status
```

**C4. Xác nhận runner online** (Windows):
```powershell
gh api repos/mamblenguyen/TTDTLX/actions/runners -q '.runners[] | [.name, .status, (.labels | map(.name) | join(","))] | @tsv'
```
Phải thấy `prod-wordpress1  online  self-hosted,Linux,X64,ttdtlx-prod`.

Lưu ý bảo mật: runner chạy mã trong workflow của repo với quyền của user `deploy` (nhóm `docker` ≈ root). Repo của bạn là private và chỉ mình bạn có quyền ghi, nên chấp nhận được; **đừng thêm cộng tác viên vào repo** khi chưa cân nhắc điều này. Chỉ job `deploy` và `rollback` dùng runner này.

---

## D. Docker

Docker và Compose **đã có sẵn** trên server, bỏ qua bước cài. Chỉ cần user `deploy` thuộc nhóm `docker` (đã làm ở C2).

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
WEB_PORT=8100
WEB_ORIGIN=https://admin.trungtamdaylaixe.vn
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 16)
MYSQL_DATABASE=ttdtlx
MYSQL_USER=ttdtlx
MYSQL_PASSWORD=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -hex 32)
JOBS_DISABLED=0
VAPID_SUBJECT=mailto:email-quan-tri@trungtamdaylaixe.vn
DBADMIN_PORT=8101
DBADMIN_URL=https://inet-phpmyadmin.trungtamdaylaixe.vn/
EOF
chmod 600 .env
cat .env
exit
```
- Cổng `8100`/`8101` chỉ mở ở `127.0.0.1` để bạn kiểm tra tại chỗ; dự án **không mở cổng nào ra mạng nội bộ**.
- **Sao lưu file `.env`** vào nơi an toàn. Mật khẩu MySQL chỉ áp dụng lúc tạo CSDL lần đầu; mất file là không vào lại được dữ liệu.
- `WEB_ORIGIN` phải trùng **chính xác** địa chỉ trên trình duyệt (có `https://`, không có `/` cuối).
- Gửi email (tuỳ chọn): thêm `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.

---

## F. Tạo tunnel Cloudflare riêng cho dự án (trước khi deploy)

Dự án tự mang theo container `cloudflared`. Bạn chỉ cần tạo tunnel trên Cloudflare, lấy **token**, và đặt vào `.env` trên server.

1. Cloudflare → **Zero Trust** → **Networks → Tunnels** → **Create a tunnel** → loại **Cloudflared** → tên `ttdtlx-prod` → **Save tunnel**.
2. Ở bước "Install and run a connector" chọn **Docker**. Trong lệnh hiện ra có chuỗi sau `--token` (bắt đầu bằng `eyJ…`): **đó là TUNNEL_TOKEN**. Chỉ copy chuỗi token, **đừng chạy lệnh Docker đó**, và không gửi token cho ai (ai có token là điều khiển được tunnel).
3. Trên server, đặt token vào `.env` (thay `DÁN_TOKEN_Ở_ĐÂY`):
   ```bash
   sudo -iu deploy
   cd /opt/ttdtlx/prod
   cat >> .env <<'EOT'
   COMPOSE_PROFILES=tunnel,dbadmin
   TUNNEL_TOKEN=DÁN_TOKEN_Ở_ĐÂY
   EOT
   chmod 600 .env
   grep -c '^TUNNEL_TOKEN=.' .env      # phải in 1
   exit
   ```
4. Chưa cần thêm hostname lúc này (làm ở mục H2 sau khi deploy). Có thể bấm **Next** và để trang tạo tunnel đó mở hoặc đóng.

Token chỉ nằm trong `.env` trên server (CI không thấy). Tunnel `inet_tunnel` và các route cũ không bị đụng tới.

---

## G. Khai báo biến trên GitHub (Windows, PowerShell)

Không còn secret SSH hay Tailscale. Chỉ cần hai **biến** của environment `production` (đã có sẵn, chỉ nhận nhánh `production`):
```powershell
$R = "mamblenguyen/TTDTLX"
gh variable set DEPLOY_PATH --env production --repo $R --body "/opt/ttdtlx/prod"
gh variable set APP_URL     --env production --repo $R --body "https://admin.trungtamdaylaixe.vn"
gh variable list --env production --repo $R
```
Phải thấy đúng hai biến `DEPLOY_PATH` và `APP_URL`. Nếu trước đó bạn đã đặt các secret `SSH_*` hoặc `TS_OAUTH_*`, xóa đi cho gọn: `gh secret delete TÊN --env production --repo $R`.

---

## H. Deploy lần đầu lên server

Chỉ làm khi A–G đã xong. Đưa nhánh `dev` sang `production`:
```powershell
git checkout dev; git pull
gh pr create --base production --head dev --title "Release: lan trien khai dau tien" --body "Trien khai lan dau"
gh pr checks --repo $R --watch      # phải xanh: guard-source-branch, build-test, e2e
gh pr merge --merge                 # KHÔNG dùng --delete-branch (không xóa nhánh dev)
```
Merge xong, workflow **CD** chạy trên `production`; các job phải xanh theo thứ tự:
`ci` → `meta` → `build (api)` + `build (web)` → `smoke` → `deploy`.
Job `deploy` (chạy trên server qua runner): kiểm tra biến → chép file → kiểm tra server (Docker, `.env`) → chạy `deploy.sh` (kéo image, sao lưu DB, migrate, khởi động, chờ healthy) → kiểm tra truy cập `https://admin.trungtamdaylaixe.vn` (lần đầu sẽ đỏ ở bước này nếu chưa làm mục H2, xem H2) → tạo GitHub Release.

> Thứ tự: làm F (tạo tunnel + token) **trước** H; làm H2 (thêm hostname) **sau** H.

Kiểm tra trên server:
```bash
sudo -iu deploy
cd /opt/ttdtlx/prod
./dc.sh ps                     # mysql, api, web "healthy/running"; migrate "exited (0)"
cat .current-tag
curl -s http://127.0.0.1:8100/api/auth/status      # {"hasStaff":false}
```

---

## H2. Thêm hai hostname vào tunnel mới (sau khi deploy xong)

Sau mục H, container `cloudflared` đã chạy. Vào **Zero Trust → Networks → Tunnels → `ttdtlx-prod`**: trạng thái phải là **Healthy**.

**Làm theo đúng thứ tự (trang CSDL không được công khai dù chỉ vài phút):**

1. **Tạo Cloudflare Access cho trang CSDL trước.** Zero Trust → *Access* → *Applications* → *Add an application* → *Self-hosted* → Application domain `inet-phpmyadmin.trungtamdaylaixe.vn` → Policy **Allow**, Include **Emails** = email của bạn → Login method **One-time PIN** → Save.
2. Mở tunnel `ttdtlx-prod` → tab **Published application routes** (hoặc *Public Hostname*) → **Add**:
   - Subdomain `admin`, Domain `trungtamdaylaixe.vn`, Service **HTTP**, URL `web:3000`
   - Subdomain `inet-phpmyadmin`, Domain `trungtamdaylaixe.vn`, Service **HTTP**, URL `phpmyadmin:80`
3. Cloudflare tự tạo hai bản ghi DNS (CNAME, Proxied). **Trước đó** kiểm tra chưa có bản ghi DNS tên `admin` hay `inet-phpmyadmin` (mục A.2).
4. Kiểm tra: `https://admin.trungtamdaylaixe.vn/admin` hiện màn hình khởi tạo; `https://inet-phpmyadmin.trungtamdaylaixe.vn` hiện trang Access nhập email trước.

> Bước cuối của job `deploy` kiểm tra `https://admin.trungtamdaylaixe.vn` nên **lần deploy đầu sẽ báo đỏ ở bước đó** vì hostname chưa có (ứng dụng vẫn đã chạy). Làm H2 rồi chạy lại job (`gh run rerun`) hoặc bỏ qua cảnh báo đó.

---

## I. Tạo tài khoản quản trị đầu tiên

1. Mở `https://admin.trungtamdaylaixe.vn/admin` → màn hình **"Khởi tạo tài khoản Quản trị viên"** (chỉ xuất hiện khi chưa có tài khoản nào). Nhập họ tên, tên đăng nhập, **mật khẩu mạnh** → đăng nhập.
2. Kiểm tra nhanh: tạo một học viên, một buổi học, xuất Excel "Lịch tổng", đăng xuất/đăng nhập lại.
3. Xem CSDL: mở `https://inet-phpmyadmin.trungtamdaylaixe.vn` → nhập mã gửi qua email (Cloudflare Access) → đăng nhập phpMyAdmin bằng tài khoản `ttdtlx` và mật khẩu `MYSQL_PASSWORD` (`sudo grep MYSQL_PASSWORD /opt/ttdtlx/prod/.env`). Thấy cơ sở dữ liệu `ttdtlx` với các bảng của dự án.
4. Kiểm tra khởi động lại: `cd /opt/ttdtlx/prod && ./dc.sh restart` → dữ liệu còn nguyên.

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
gh pr checks --watch
gh pr merge --merge --delete-branch                             # vào dev
```

**Bước 2 – test ở local trên `dev`** (GitHub lúc này chạy CI + `smoke`, không deploy)
```powershell
git checkout dev; git pull
npm install
npm run dev            # API http://localhost:4000, web http://localhost:3000/admin
```
Nếu lỗi: quay lại bước 1 sửa tiếp. Khi `dev` xanh trên GitHub và test local ổn mới sang bước 3.

**Bước 3 – `dev` → `production` (tự deploy lên server)**
```powershell
gh pr create --base production --head dev --title "Release: <mo ta ngan>" --body "Da test o local"
gh pr checks --watch        # xanh: guard-source-branch, build-test, e2e
gh pr merge --merge         # KHÔNG --delete-branch
gh run watch                # chọn lần chạy CD của nhánh production; xanh toàn bộ = đã lên server
```
Lưu ý:
- Merge vào `production` là deploy ngay. `deploy.sh` luôn sao lưu DB trước và tự quay về bản cũ nếu lỗi.
- PR vào `production` chỉ được tạo từ `dev` (job `guard-source-branch` báo đỏ nếu khác), nhưng gói Free không chặn được push thẳng — đừng push thẳng vào `production`/`dev`.
- Có migration CSDL mới: viết tương thích ngược (thêm trước, xóa ở lần phát hành sau) để rollback image không làm hỏng dữ liệu.

---

## K. Chuyển dữ liệu từ máy local lên server (tuỳ chọn)

Làm **sau** lần deploy đầu thành công:
```powershell
mysqldump -u root -p --single-transaction --default-character-set=utf8mb4 TEN_DB_LOCAL | gzip > local.sql.gz
scp local.sql.gz khang@192.168.100.5:/tmp/
```
```bash
sudo mv /tmp/local.sql.gz /opt/ttdtlx/prod/ && sudo chown deploy:deploy /opt/ttdtlx/prod/local.sql.gz
sudo -iu deploy
cd /opt/ttdtlx/prod
./dc.sh stop api web
gunzip -c local.sql.gz | ./dc.sh exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
rm local.sql.gz
./dc.sh start api web
```
Sau đó phát hành lại một lần (bước 3) để áp dụng migration còn thiếu. File tải lên (thư mục `uploads/private` ở local):
```bash
# đặt thư mục "private" trong thư mục hiện tại rồi chạy:
docker run --rm -v ttdtlx-prod_uploads:/data -v "$PWD":/src alpine sh -c "cp -a /src/private/. /data/ && chown -R 1000:1000 /data"
```

---

## L. Vận hành

```bash
cd /opt/ttdtlx/prod
./dc.sh ps                         # trạng thái
./dc.sh logs -f --tail=100 api     # nhật ký (api | web | mysql)
docker stats --no-stream                  # RAM từng container
cat .current-tag .previous-tag            # bản đang chạy / bản trước
ls -lh backups/                           # sao lưu DB tự động trước mỗi lần deploy (giữ 14 bản)
```
- **Rollback**: GitHub → Actions → *Rollback* → Run workflow (để trống tag = bản trước). Rollback chỉ quay image, không hoàn tác migration; nếu bản lỗi đã đổi CSDL thì khôi phục thêm file sao lưu:
  ```bash
  ./dc.sh stop api web
  gunzip -c backups/db-XXXX.sql.gz | ./dc.sh exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
  ./dc.sh start api web
  ```
- **Sao lưu hằng ngày**, thêm vào `crontab -e` của user `deploy`:
  ```cron
  0 2 * * * cd /opt/ttdtlx/prod && ./dc.sh exec -T mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines "$MYSQL_DATABASE"' | gzip > backups/db-daily-$(date +\%F).sql.gz && find backups -name 'db-daily-*' -mtime +14 -delete
  30 2 * * 0 docker run --rm -v ttdtlx-prod_uploads:/data -v /opt/ttdtlx/prod/backups:/b alpine tar czf /b/uploads-$(date +\%F).tgz -C /data .
  ```
  Nên chép `backups/` sang nơi khác; cùng ổ đĩa với server không phải bản sao lưu thật.
- **Theo dõi RAM** (server dùng chung với các WordPress): `free -h`; `sudo dmesg -T | grep -i "out of memory"`. Dự án giới hạn: MySQL 512 MB, API 384 MB, web 384 MB (chỉnh bằng `MYSQL_MEM`, `API_MEM`, `WEB_MEM` trong `.env`).
- **Dọn rác Docker** (định kỳ): `docker image prune -af --filter "until=720h"`. Đĩa đang dùng ~76%.

---

## M. Xử lý sự cố thường gặp

| Triệu chứng | Nguyên nhân & cách xử lý |
|---|---|
| `deploy` báo `Environment 'production' thiếu ...` | Chưa đặt biến `DEPLOY_PATH`/`APP_URL`: làm lại mục G |
| Job `deploy` đứng ở "Waiting for a runner" / không bắt đầu | Runner offline. Trên server: `sudo /home/deploy/actions-runner/svc.sh status` (và `start` nếu cần); kiểm tra bằng lệnh ở C4 |
| Runner không đăng ký được (`config.sh` lỗi) | Mã đăng ký hết hạn (sống 1 giờ): lấy mã mới ở C1; hoặc thiếu thư viện hệ thống (xem ghi chú ở C2) |
| `permission denied ... docker.sock` ở bước deploy | User `deploy` chưa vào nhóm `docker` (mục B); khởi động lại dịch vụ runner: `sudo /home/deploy/actions-runner/svc.sh stop && sudo /home/deploy/actions-runner/svc.sh start` |
| `thiếu .../.env` hoặc `.env thiếu giá trị ...` | Làm lại mục E |
| `port is already allocated` | Cổng `WEB_PORT`/`DBADMIN_PORT` bị chiếm: đổi số trong `.env` (chỉ dùng để kiểm tra tại chỗ, không ảnh hưởng tunnel) |
| `deploy` xanh nhưng bước "Kiểm tra sau triển khai" đỏ | Chưa làm mục H2 (thêm hostname vào tunnel `ttdtlx-prod`) hoặc tunnel chưa Healthy: `./dc.sh logs cloudflared` |
| Mở domain thấy `502`/`1033` | Hostname trỏ sai URL (phải là `web:3000`), hoặc container không chạy: `./dc.sh ps`, `curl http://127.0.0.1:8100/api/auth/status`, `./dc.sh logs cloudflared` |
| Đăng nhập xong bị văng ra / không giữ phiên | `WEB_ORIGIN` phải trùng địa chỉ trên trình duyệt (`https://admin.trungtamdaylaixe.vn`) |
| `smoke` đỏ trên CI | Lỗi ở image/compose (chưa đụng tới server) — xem log job `smoke`, gửi cho tôi |
| `deploy` lỗi giữa chừng | `deploy.sh` tự quay về bản cũ; xem log và `./dc.sh logs`; CSDL đã sao lưu trong `backups/` |

---

## N. Xem CSDL bằng phpMyAdmin (đã nằm sẵn trong luồng chính)

phpMyAdmin hiện có trên server là của **các site WordPress**, không thấy CSDL của dự án (MySQL 8 trong Docker riêng). Vì vậy dự án có phpMyAdmin riêng (service `phpmyadmin`, profile `dbadmin`), đưa ra Internet qua hostname `inet-phpmyadmin.trungtamdaylaixe.vn` của tunnel `ttdtlx-prod` (URL `phpmyadmin:80`), giống cách bạn đang làm với `inet-phpmyadmin-dev.365home.vn`.

- Bật/tắt bằng việc có `dbadmin` trong dòng `COMPOSE_PROFILES` của `.env` (mục F).
- **Bắt buộc có Cloudflare Access** phía trước (mục H2). Không tạo hostname CSDL khi chưa có Access.
- Đăng nhập: máy chủ để mặc định (`mysql`); tài khoản `ttdtlx`, mật khẩu = `MYSQL_PASSWORD`. Chỉ dùng `root` khi thật cần.
- Khi dùng: **không sửa cấu trúc bảng bằng tay** (schema do Prisma migration quản lý, sửa tay sẽ làm lệch); sao lưu trước khi sửa/xóa dữ liệu production.
- **Tắt khi không dùng**: bỏ `dbadmin` khỏi dòng `COMPOSE_PROFILES` trong `.env`, chạy `cd /opt/ttdtlx/prod && ./dc.sh stop phpmyadmin && ./dc.sh rm -f phpmyadmin`, và xóa hostname + ứng dụng Access.
- Cách khác không cần mở ra Internet: `cd /opt/ttdtlx/prod && ./dc.sh exec mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'`.

Lưu ý lệnh `./dc.sh`: là bản bọc của `docker compose` tự nạp đúng phiên bản đang chạy (`IMAGE_PREFIX`, `TAG` do `deploy.sh` ghi lại). Dùng nó thay cho `docker compose` khi gõ tay trong `/opt/ttdtlx/prod`; chỉ có từ sau lần deploy đầu tiên.
