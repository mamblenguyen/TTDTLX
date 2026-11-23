# Triển khai (CI/CD) – GitHub Actions + Docker + SSH

> **Hướng dẫn từng bước cho server có sẵn nhiều site (Nginx/Apache + subdomain): xem [HUONG-DAN-TRIEN-KHAI.md](HUONG-DAN-TRIEN-KHAI.md).**

## Luồng 3 bước

```
feature/xxx ──PR──▶ dev ──push──▶ [CI → build image → deploy SERVER DEV]
                     │
                     └──PR (chỉ từ dev)──▶ production ──push──▶ [CI → build image → (duyệt tay) → deploy PRODUCTION → release]
```

| Bước | Sự kiện | Workflow | Việc làm |
|---|---|---|---|
| 1 | PR từ nhánh riêng vào `dev` | `ci.yml` | tsc API + Web, test đơn vị, test Web, build, **e2e trên MySQL thật** |
| 2 | Merge vào `dev` | `cd.yml` | chạy lại CI → build 2 image (api, web) đẩy lên GHCR → SSH deploy lên server **dev** → kiểm tra sống |
| 3 | PR `dev` → `production` (CI + chặn nhánh khác dev) rồi merge | `cd.yml` | như bước 2 nhưng vào môi trường **production** (có thể buộc duyệt tay) + tạo GitHub Release |
| – | Chạy tay | `rollback.yml` | quay về tag image trước đó |

Mỗi lần deploy trên server (`deploy/deploy.sh`): kéo image → **sao lưu MySQL** (giữ 14 bản) → `prisma migrate deploy` (service `migrate`) → khởi động API/Web, chờ healthcheck → nếu lỗi tự quay về bản cũ.

## Thiết lập một lần

### 1. Git
Luồng dùng ba loại nhánh: nhánh riêng lẻ, `dev`, `production`:
```bash
git branch dev master && git branch production master
git push -u origin dev production
```
Đặt `dev` làm nhánh mặc định của repo (PR nhánh riêng mặc định trỏ vào dev).

### 2. Server (dev và production – hai máy riêng, hoặc hai thư mục/tên miền khác nhau)
Cần Docker Engine + Docker Compose v2, mở cổng 80/443, tên miền trỏ về server.
```bash
adduser deploy && usermod -aG docker deploy      # user dùng để SSH, có quyền docker
sudo -u deploy mkdir -p /opt/ttdtlx/dev          # production: /opt/ttdtlx/prod
```
Tạo `.env` **trên server** (không đi qua CI): chép từ `deploy/.env.server.example`, đổi mật khẩu/`JWT_SECRET`/tên miền
(`APP_ENV=dev` hoặc `prod`). `chmod 600 .env`.

> Cookie đăng nhập đặt cờ `secure` khi `NODE_ENV=production` ⇒ cả server dev cũng phải chạy HTTPS (Caddy kèm theo tự cấp chứng chỉ khi `COMPOSE_PROFILES=proxy`).

Cùng một máy cho cả dev và prod: bỏ `COMPOSE_PROFILES=proxy`, đặt `WEB_PORT` khác nhau (3000/3001) và dùng một Nginx/Caddy ngoài trỏ hai tên miền vào hai cổng.

### 3. SSH key cho CI
```bash
ssh-keygen -t ed25519 -f deploy_key -N "" -C "github-actions"
ssh-copy-id -i deploy_key.pub deploy@IP_SERVER          # hoặc dán vào ~/.ssh/authorized_keys
ssh-keyscan -p 22 IP_SERVER                              # → SSH_KNOWN_HOSTS
```

### 4. GitHub → Settings → Environments
Tạo hai environment **`dev`** và **`production`**, mỗi cái khai báo:

| Loại | Tên | Giá trị |
|---|---|---|
| Secret | `SSH_HOST` | IP/tên miền server |
| Secret | `SSH_USER` | `deploy` |
| Secret | `SSH_PORT` | (tuỳ chọn) mặc định 22 |
| Secret | `SSH_PRIVATE_KEY` | nội dung `deploy_key` |
| Secret | `SSH_KNOWN_HOSTS` | kết quả `ssh-keyscan` |
| Variable | `DEPLOY_PATH` | `/opt/ttdtlx/dev` hoặc `/opt/ttdtlx/prod` |
| Variable | `APP_URL` | `https://dev.ten-mien.vn` / `https://ten-mien.vn` |

Ở `production`: bật **Required reviewers** (người duyệt trước khi deploy) và giới hạn *Deployment branches* = `production`; ở `dev` giới hạn = `dev`.

Settings → Actions → General → Workflow permissions: cho phép "Read and write" (để đẩy GHCR và tạo release) hoặc giữ mặc định vì workflow tự khai báo `permissions`.

### 5. Bảo vệ nhánh (Settings → Branches, hoặc `gh api`)
Mỗi nhánh `dev` và `production`: *Require a pull request before merging*, *Require status checks*, *Do not allow bypassing*.
- `dev`: bắt buộc `build-test`, `e2e`.
- `production`: bắt buộc `build-test`, `e2e`, `guard-source-branch` (chỉ cho PR từ `dev`).

```bash
for b in dev production; do
  CHECKS='["build-test","e2e"]'; [ $b = production ] && CHECKS='["build-test","e2e","guard-source-branch"]'
  gh api -X PUT repos/{owner}/{repo}/branches/$b/protection --input - <<JSON
{"required_status_checks":{"strict":true,"contexts":$CHECKS},
 "enforce_admins":true,
 "required_pull_request_reviews":{"required_approving_review_count":1},
 "restrictions":null}
JSON
done
```
(Dự án một người: đặt `required_approving_review_count` = 0.)

### 6. Lần đầu trên server mới
Sau khi deploy đầu tiên thành công, mở trang `/admin` → màn hình khởi tạo (API `auth/bootstrap`) để tạo quản trị viên đầu tiên.
Dữ liệu mẫu cho môi trường **dev** (tuỳ chọn):
```bash
cd /opt/ttdtlx/dev
docker compose run --rm -e SEED_DEMO_PASSWORD='mat-khau-mau' api npx ts-node apps/api/prisma/seed-demo.ts
```
(Không seed demo trên production.)

## Vận hành

```bash
cd /opt/ttdtlx/prod
docker compose ps
docker compose logs -f api            # hoặc web / mysql / caddy
cat .current-tag .previous-tag        # bản đang chạy / bản trước
ls backups/                           # sao lưu DB trước mỗi lần deploy
```

**Khôi phục DB từ sao lưu**
```bash
docker compose stop api web
gunzip -c backups/db-XXXX.sql.gz | docker compose exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
./deploy.sh ghcr.io/<owner>/ttdtlx <tag-cũ>
```

**Rollback**: Actions → *Rollback* → chọn môi trường (tag trống = bản trước). Rollback image không hoàn tác migration; nếu bản lỗi đã đổi schema thì khôi phục thêm bản sao lưu ở trên. Vì vậy hãy viết migration theo kiểu tương thích ngược (thêm cột/bảng trước, xoá sau ở lần phát hành kế tiếp).

**Sao lưu ngoài server** (khuyến nghị cho production): thêm cron chép `backups/` và volume `uploads` sang nơi khác.
```cron
0 2 * * * cd /opt/ttdtlx/prod && docker compose exec -T mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction "$MYSQL_DATABASE"' | gzip > backups/db-daily-$(date +\%F).sql.gz
```

## Ghi chú kỹ thuật
- Một `Dockerfile` hai target (`api`, `web`); image gắn tag `sha-<7 ký tự>` và `<môi-trường>-latest` tại `ghcr.io/<owner>/ttdtlx-{api,web}`.
- Web proxy `/api/*` sang `http://api:4000` (đóng cứng lúc build, đúng với compose) nên chỉ cần mở một cổng ra ngoài.
- File tải lên nằm trong volume `uploads` (`UPLOAD_DIR=/data/uploads`); dữ liệu MySQL trong volume `mysql-data`.
- Image production được rebuild từ `production` (không "promote" image của dev) nên bản chạy production luôn đúng commit của `production`.
- Mật khẩu MySQL chỉ chữ + số vì được ghép vào `DATABASE_URL`.

## Gói GitHub miễn phí + repo private
Repo private trên gói Free **không** hỗ trợ branch protection và "Required reviewers" của environment (API trả 403/422).
Khi đó: (1) quy ước chỉ merge vào `dev`/`production` qua PR; job `guard-source-branch` vẫn báo đỏ nếu PR vào `production` không đến từ `dev`
nhưng không chặn được push trực tiếp; (2) production không có bước duyệt tay. Nâng gói GitHub Pro/Team hoặc chuyển repo public rồi
chạy lại lệnh ở mục 5 và bật Required reviewers cho environment `production`.
