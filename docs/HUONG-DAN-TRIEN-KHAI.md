# Hướng dẫn triển khai từng bước (server sau NAT: vào qua Cloudflare Tunnel, deploy bằng runner tự host)

## Mô hình

```
nhánh riêng ──PR──▶ dev ──PR──▶ production ──▶ GitHub Actions ──(runner tự host chạy TRÊN server)──▶ SERVER
   (code)        (test ở local     (tự deploy)                                         │
                  + CI trên GitHub)                          người dùng ──Cloudflare──▶ DMZ-Caddy-RP-tunnel ──▶ 192.168.100.5:8100
```

- **Chỉ có MỘT server: production.** `dev` chỉ là nhánh tích hợp để test ở local; GitHub chạy CI + `smoke` cho `dev` nhưng **không deploy**.
- **Merge vào `production` = deploy ngay** (gói GitHub Free + repo private không có bước duyệt tay).
- Mỗi thay đổi đi qua đủ 3 bước, push từng lần (mục J).

### Hiện trạng server đã khảo sát (để tham khảo)
- Debian 13, x86_64, 10 nhân, RAM 3,8 GB (còn ~1,8 GB), đĩa còn 23 GB. Docker 29.x và Compose v5 **đã cài**, `khang` đã trong nhóm `docker`.
- Server `192.168.100.5` (mạng nội bộ). **Không có cổng 443**; các site WordPress chạy trong Docker ở cổng `8094`, `8095`, `8096`, `8098`. Nginx trên máy chủ chỉ phục vụ site Laravel `365home.vn`, **không liên quan** và dự án này không dùng/đụng nó.
- Mọi site của công ty đi vào qua tunnel Cloudflare **`DMZ-Caddy-RP-tunnel`**: mỗi site là một route trỏ tới `http://192.168.100.5:cổng` (8081, 8091–8093, 8095–8098 đã có route dùng). Dự án đi đúng đường đó: **thêm hai route mới**, không sửa route nào. (`inet_tunnel` là tunnel của máy khác, không liên quan.)
- Vì server nằm sau NAT (và không có quyền Admin Tailscale) nên GitHub Actions không SSH vào được → dùng **runner tự host cài ngay trên server**: runner chủ động kết nối ra GitHub nhận job, không mở cổng vào, không cần SSH hay Tailscale.

### Giá trị dùng trong hướng dẫn

| | Giá trị |
|---|---|
| Subdomain | `admin.trungtamdaylaixe.vn` |
| Thư mục trên server | `/opt/ttdtlx/prod` |
| Cổng của dự án trên server | `8100` (web) và `8101` (phpMyAdmin), mở ở `192.168.100.5` giống các site khác; cổng đã có route dùng: 8081, 8091, 8092, 8093, 8095, 8096, 8097, 8098 |
| Tunnel Cloudflare | `DMZ-Caddy-RP-tunnel` (sẵn có): thêm 2 route tới `192.168.100.5:8100` và `:8101` |
| Runner GitHub trên server | nhãn `ttdtlx-prod`, chạy bằng user `deploy` |
| Environment GitHub | `production` |

**Không ảnh hưởng `trungtamdaylaixe.vn` và `trungtamdaylaixe.vn/admin` cũ:** dự án chỉ thêm route cho hostname mới (`admin.…`) vào Tunnel; các route và site hiện có không bị sửa. Đường dẫn `/admin` ở tên miền chính và subdomain `admin.` là hai thứ độc lập.

Làm **lần lượt từ A đến I**. Mỗi lệnh đều có cách kiểm tra; dừng lại và hỏi nếu kết quả khác mô tả.

---

## A. Kiểm tra trước khi làm (chỉ đọc)

Trên server:
```bash
ss -ltn | grep -E ':(8100|8101)' || echo "8100 va 8101 con trong"
for c in git curl tar docker; do command -v $c || echo "THIEU: $c"; done
```
1. Mọi lệnh trên đều in kết quả, không thay đổi gì. vòng lặp `git curl tar docker` phải in đủ 4 đường dẫn, không có dòng `THIEU` (cần cho runner).
2. Trên Cloudflare, mục **DNS**: tìm bản ghi tên `admin` của `trungtamdaylaixe.vn`. **Phải chưa có.** Nếu đã có, báo tôi (thêm route sẽ bị xung đột).
3. (Thông tin) Các route hiện có của công ty đều dạng `http://192.168.100.5:cổng`; dự án sẽ thêm hai route cùng kiểu (mục H2).

---

## B. Tạo user `deploy` trên server

User riêng cho việc triển khai (không có mật khẩu, không đăng nhập từ xa được). Trên server:
```bash
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo -iu deploy docker version --format '{{.Server.Version}}'     # in số phiên bản Docker, KHÔNG báo permission denied
sudo -u deploy sh -c 'for c in git curl tar docker; do command -v $c || echo "THIEU: $c"; done'                    # phải in đủ 4 đường dẫn, KHÔNG có dòng THIEU
```
Báo lỗi `permission denied ... docker.sock`: chạy lại `sudo usermod -aG docker deploy` rồi lệnh thứ hai.

> Lưu ý: không dùng `sudo -i` cho lệnh có biến `$` (như vòng lặp trên): lớp shell đăng nhập bên ngoài sẽ thay `$c` bằng chuỗi rỗng và lệnh chạy sai mà không báo lỗi. Dùng `sudo -u` (không có `-i`).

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
Cấu hình xong in `Runner successfully added`. Nếu `config.sh` báo thiếu thư viện hệ thống (ví dụ `libicu`), chạy `sudo bash -c 'cd /home/deploy/actions-runner && ./bin/installdependencies.sh'` (lệnh này cài thêm vài gói qua `apt`, tức là **có thay đổi hệ thống**; xin phép bộ phận quản lý server nếu cần) rồi làm lại `config.sh`.

**C3. Chạy runner như một dịch vụ** (tự khởi động cùng máy):
```bash
sudo ls /home/deploy/actions-runner | head -3     # thư mục runner phải tồn tại (home của deploy là riêng tư nên cần sudo)
sudo bash -c 'cd /home/deploy/actions-runner && ./svc.sh install deploy && ./svc.sh start && ./svc.sh status'
```

**C4. Xác nhận runner online** (Windows):
```powershell
gh api repos/mamblenguyen/TTDTLX/actions/runners -q '.runners[] | {name, status, labels: [.labels[].name]}'
```
Phải thấy `"name":"prod-wordpress1"`, `"status":"online"` và `labels` có `"ttdtlx-prod"`. (Lệnh không dùng dấu nháy kép trong biểu thức vì PowerShell 5.1 sẽ bỏ mất chúng.)

> Báo `Failed: error: exists …service` khi chạy `install`: dịch vụ runner **đã được cài trước đó**. Bỏ `install`, chỉ chạy `sudo bash -c 'cd /home/deploy/actions-runner && ./svc.sh status'` (và `./svc.sh start` nếu chưa `active (running)`). Không gỡ/cài lại khi chưa cần.

> Home của `deploy` là riêng tư: user `khang` không `cd` vào `/home/deploy` được. Mọi lệnh đụng tới thư mục runner phải chạy qua `sudo bash -c '...'` như trên.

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
WEB_BIND=192.168.100.5
WEB_ORIGIN=https://admin.trungtamdaylaixe.vn
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 16)
MYSQL_DATABASE=ttdtlx
MYSQL_USER=ttdtlx
MYSQL_PASSWORD=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -hex 32)
JOBS_DISABLED=0
VAPID_SUBJECT=mailto:email-quan-tri@trungtamdaylaixe.vn
COMPOSE_PROFILES=dbadmin
DBADMIN_PORT=8101
DBADMIN_URL=https://inet-phpmyadmin.trungtamdaylaixe.vn/
EOF
chmod 600 .env
cat .env
exit
```
- Cổng `8100`/`8101` mở ở `WEB_BIND` (IP nội bộ `192.168.100.5`) để tunnel của công ty vào được, giống các site khác. Máy nào trong mạng nội bộ cũng thấy hai cổng này, nhưng ứng dụng vẫn bắt đăng nhập và trang CSDL nằm sau Cloudflare Access.
- **Sao lưu file `.env`** vào nơi an toàn. Mật khẩu MySQL chỉ áp dụng lúc tạo CSDL lần đầu; mất file là không vào lại được dữ liệu.
- `WEB_ORIGIN` phải trùng **chính xác** địa chỉ trên trình duyệt (có `https://`, không có `/` cuối).
- Gửi email (tuỳ chọn): thêm `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.

---

## F. Kiểm tra route trên Cloudflare (chỉ xem, trước khi deploy)

Các site của công ty đều đi vào qua tunnel **`DMZ-Caddy-RP-tunnel`**: mỗi site là một route trỏ tới `http://192.168.100.5:cổng` (ví dụ `trungtamdaylaixe.vn` → `:8096`, `daotaolaixecantho.vn` → `:8091`, `tiemgiat365.vn` → `:8095`). Dự án đi **đúng đường đó**: sau khi ứng dụng chạy, bạn thêm hai route mới ở mục H2. Mục này chỉ kiểm tra, **chưa sửa gì**.

1. Zero Trust → **Networks → Tunnels → `DMZ-Caddy-RP-tunnel` → Routes**. Dùng ô tìm kiếm để tìm `8100`, `8101`, `admin.trungtamdaylaixe.vn` và `inet-phpmyadmin`: **không có kết quả nào**. (Cổng đã có route dùng: 8081, 8091, 8092, 8093, 8095, 8096, 8097, 8098.)
2. **trungtamdaylaixe.vn → DNS → Records**: không có bản ghi tên `admin` và `inet-phpmyadmin`.
3. Đây là tunnel dùng chung của công ty: hãy chắc bạn được phép **thêm** route vào đó. Sau này chỉ thêm, **không sửa, không xóa, không đổi thứ tự** route nào.

Nếu bạn không được phép thêm route vào tunnel này, hoặc tường lửa giữa lớp DMZ và mạng nội bộ chặn cổng 8100, dùng **phương án dự phòng: tunnel riêng của dự án** (mục O).

---

## G. Khai báo biến trên GitHub (Windows, PowerShell)

Không còn secret SSH hay Tailscale. Chỉ cần hai **biến** của environment `production` (đã có sẵn, chỉ nhận nhánh `production`):
```powershell
$R = "mamblenguyen/TTDTLX"
gh variable set DEPLOY_PATH --env production --repo $R --body "/opt/ttdtlx/prod"
gh variable set APP_URL     --env production --repo $R --body "https://admin.trungtamdaylaixe.vn"
gh variable list --env production --repo $R
```
Phải thấy đúng hai biến `DEPLOY_PATH` và `APP_URL`. Chạy các lệnh này trong **PowerShell**, không dùng Git Bash: Git Bash tự đổi `/opt/ttdtlx/prod` thành `C:/Program Files/Git/opt/ttdtlx/prod` (nếu phải dùng Git Bash, đặt `MSYS_NO_PATHCONV=1` trước lệnh). Giá trị đúng của `DEPLOY_PATH` là đúng `/opt/ttdtlx/prod`. Nếu trước đó bạn đã đặt các secret `SSH_*` hoặc `TS_OAUTH_*`, xóa đi cho gọn: `gh secret delete TÊN --env production --repo $R`.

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

> Thứ tự: làm F (kiểm tra) **trước** H; làm H2 (thêm hai route) **sau** H.

Kiểm tra trên server:
```bash
sudo -iu deploy
cd /opt/ttdtlx/prod
./dc.sh ps                     # mysql, api, web "healthy/running"; migrate "exited (0)"
cat .current-tag
curl -s http://192.168.100.5:8100/api/auth/status      # {"hasStaff":false}
```

---

## H2. Thêm hai route vào DMZ-Caddy-RP-tunnel (sau khi deploy xong)

**Làm theo đúng thứ tự (trang CSDL không được công khai dù chỉ vài phút):**

1. **Kiểm tra hai cổng đã mở** (trên server):
   ```bash
   curl -s http://192.168.100.5:8100/api/auth/status      # {"hasStaff":false}
   curl -sI http://192.168.100.5:8101 | head -1            # HTTP/1.1 200 OK
   ```
   Không có kết quả: xem `./dc.sh ps` và dòng `WEB_BIND=192.168.100.5` trong `.env`.
2. **Tạo Cloudflare Access cho trang CSDL trước.** Zero Trust → *Access* → *Applications* → *Add an application* → *Self-hosted* → Application domain `inet-phpmyadmin.trungtamdaylaixe.vn` → Policy **Allow**, Include **Emails** = email của bạn → Login method **One-time PIN** → Save. (Nếu công ty đã có policy dùng cho các trang phpMyAdmin khác, có thể gắn lại policy đó.)
3. **Thêm hai route**: Zero Trust → Networks → Tunnels → `DMZ-Caddy-RP-tunnel` → **Routes → Add route** → *Published application*:
   - Hostname `admin.trungtamdaylaixe.vn` → Service `http://192.168.100.5:8100`
   - Hostname `inet-phpmyadmin.trungtamdaylaixe.vn` → Service `http://192.168.100.5:8101`

   Giữ cài đặt mặc định như các route khác (*Using defaults*). Chỉ thêm, **không sửa/xóa/đổi thứ tự** route nào (các route được khớp từ trên xuống).
4. Cloudflare tự tạo hai bản ghi DNS (CNAME, Proxied). Kiểm tra: `https://admin.trungtamdaylaixe.vn/admin` hiện màn hình khởi tạo; `https://inet-phpmyadmin.trungtamdaylaixe.vn` hiện trang Access nhập email trước khi tới phpMyAdmin. Trang CSDL vào thẳng phpMyAdmin mà không hỏi email: **dừng lại**, xóa route CSDL và kiểm tra lại bước 2.

> Bước cuối của job `deploy` kiểm tra `https://admin.trungtamdaylaixe.vn` nên **lần deploy đầu sẽ báo đỏ ở bước đó** vì route chưa có (ứng dụng vẫn đã chạy). Làm H2 rồi chạy lại job (`gh run rerun`) hoặc bỏ qua cảnh báo đó.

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
| Job `deploy` đứng ở "Waiting for a runner" / không bắt đầu | Runner offline. Trên server: `sudo bash -c 'cd /home/deploy/actions-runner && ./svc.sh status'` (và `start` nếu cần); kiểm tra bằng lệnh ở C4 |
| Runner không đăng ký được (`config.sh` lỗi) | Mã đăng ký hết hạn (sống 1 giờ): lấy mã mới ở C1; hoặc thiếu thư viện hệ thống (xem ghi chú ở C2) |
| `permission denied ... docker.sock` ở bước deploy | User `deploy` chưa vào nhóm `docker` (mục B); khởi động lại dịch vụ runner: `sudo bash -c 'cd /home/deploy/actions-runner && ./svc.sh stop && ./svc.sh start'` |
| `thiếu .../.env` hoặc `.env thiếu giá trị ...` | Làm lại mục E |
| `port is already allocated` | Cổng `WEB_PORT`/`DBADMIN_PORT` bị chiếm: đổi số trong `.env` **và** URL của route tương ứng trong tunnel |
| `deploy` xanh nhưng bước "Kiểm tra sau triển khai" đỏ | Chưa làm mục H2 (thêm hai route vào tunnel) hoặc cổng chưa mở: chạy lệnh ở H2 bước 1 |
| Mở domain thấy `502`/`1033` | Route trỏ sai URL (phải là `http://192.168.100.5:8100`) hoặc container không chạy: `./dc.sh ps`, `curl http://192.168.100.5:8100/api/auth/status`. Chạy được trên server mà tunnel vẫn lỗi: hỏi bộ phận mạng xem tường lửa DMZ→LAN có chặn cổng 8100 không (các route hiện có dùng 8081–8098); nếu có, dùng phương án dự phòng (mục O) |
| Đăng nhập xong bị văng ra / không giữ phiên | `WEB_ORIGIN` phải trùng địa chỉ trên trình duyệt (`https://admin.trungtamdaylaixe.vn`) |
| `smoke` đỏ trên CI | Lỗi ở image/compose (chưa đụng tới server) — xem log job `smoke`, gửi cho tôi |
| `deploy` lỗi giữa chừng | `deploy.sh` tự quay về bản cũ; xem log và `./dc.sh logs`; CSDL đã sao lưu trong `backups/` |

---

## N. Xem CSDL bằng phpMyAdmin (đã nằm sẵn trong luồng chính)

phpMyAdmin hiện có trên server là của **các site WordPress**, không thấy CSDL của dự án (MySQL 8 trong Docker riêng). Vì vậy dự án có phpMyAdmin riêng (service `phpmyadmin`, profile `dbadmin`), đưa ra Internet qua route `inet-phpmyadmin.trungtamdaylaixe.vn` → `http://192.168.100.5:8101` của `DMZ-Caddy-RP-tunnel`, giống cách bạn đang làm với `inet-phpmyadmin-dev.365home.vn`.

- Bật/tắt bằng việc có `dbadmin` trong dòng `COMPOSE_PROFILES` của `.env` (mục E).
- **Bắt buộc có Cloudflare Access** phía trước (mục H2). Không tạo route CSDL khi chưa có Access.
- Đăng nhập: máy chủ để mặc định (`mysql`); tài khoản `ttdtlx`, mật khẩu = `MYSQL_PASSWORD`. Chỉ dùng `root` khi thật cần.
- Khi dùng: **không sửa cấu trúc bảng bằng tay** (schema do Prisma migration quản lý, sửa tay sẽ làm lệch); sao lưu trước khi sửa/xóa dữ liệu production.
- **Tắt khi không dùng**: bỏ `dbadmin` khỏi dòng `COMPOSE_PROFILES` trong `.env`, chạy `cd /opt/ttdtlx/prod && ./dc.sh stop phpmyadmin && ./dc.sh rm -f phpmyadmin`, và xóa route + ứng dụng Access.
- Cách khác không cần mở ra Internet: `cd /opt/ttdtlx/prod && ./dc.sh exec mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'`.

Lưu ý lệnh `./dc.sh`: là bản bọc của `docker compose` tự nạp đúng phiên bản đang chạy (`IMAGE_PREFIX`, `TAG` do `deploy.sh` ghi lại). Dùng nó thay cho `docker compose` khi gõ tay trong `/opt/ttdtlx/prod`; chỉ có từ sau lần deploy đầu tiên.


---

## O. Phương án dự phòng: tunnel riêng của dự án (container `cloudflared`)

Chỉ dùng khi công ty không cho thêm route vào `DMZ-Caddy-RP-tunnel`, hoặc tường lửa DMZ→LAN chặn cổng 8100. Cách này đi **thẳng ra Cloudflare từ server, bỏ qua lớp DMZ** của công ty, nên chỉ làm khi bộ phận quản lý mạng đồng ý.

1. Cloudflare → Zero Trust → **Networks → Tunnels → Create a tunnel** → **Cloudflared** → tên `ttdtlx-prod`. Ở "Install and run a connector" chọn **Docker**, copy **chỉ chuỗi token** sau `--token` (bắt đầu `eyJ`). **Không chạy** lệnh Docker đó và không gửi token cho ai.
2. Trên server:
   ```bash
   sudo -iu deploy
   cd /opt/ttdtlx/prod
   sed -i '/^COMPOSE_PROFILES=/d' .env
   cat >> .env <<'EOT'
   COMPOSE_PROFILES=tunnel,dbadmin
   TUNNEL_TOKEN=DÁN_TOKEN_Ở_ĐÂY
   EOT
   chmod 600 .env
   exit
   ```
   (CI kiểm tra có `TUNNEL_TOKEN` khi bật profile `tunnel`.)
3. Sau khi deploy, trong tunnel `ttdtlx-prod` thêm hai hostname: `admin.trungtamdaylaixe.vn` → HTTP `web:3000` và `inet-phpmyadmin.trungtamdaylaixe.vn` → HTTP `phpmyadmin:80` (làm Access ở H2 bước 2 trước). Tên `web` và `phpmyadmin` là tên dịch vụ Docker nên không cần mở cổng nào.
4. Kiểm tra tunnel `ttdtlx-prod` ở trạng thái **Healthy**; nhật ký: `./dc.sh logs --tail=20 cloudflared`.
