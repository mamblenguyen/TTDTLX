# Triển khai (CI/CD) – tổng quan

> **Hướng dẫn từng bước (server sau NAT, vào qua Cloudflare Tunnel, deploy bằng runner tự host trên server, subdomain `admin.trungtamdaylaixe.vn`): xem [HUONG-DAN-TRIEN-KHAI.md](HUONG-DAN-TRIEN-KHAI.md).**

## Luồng 3 bước (chỉ có MỘT server: production)

```
nhánh riêng ──PR──▶ dev ──PR (chỉ từ dev)──▶ production ──▶ SERVER
                    │                          │
        CI + smoke, test ở local         CI + smoke + DEPLOY + release
```

| Bước | Sự kiện | Workflow | Việc làm |
|---|---|---|---|
| 1 | PR từ nhánh riêng vào `dev` | `ci.yml` | tsc API + Web, test đơn vị, test Web, build, **e2e trên MySQL thật** |
| 2 | Merge vào `dev` | `cd.yml` | CI → build 2 image (api, web) → **smoke** (chạy thử đúng `deploy.sh` + compose trên máy ảo GitHub). **Không deploy.** Bạn test chức năng ở local |
| 3 | PR `dev` → `production` rồi merge | `cd.yml` | CI → build → smoke → **deploy lên server** (runner tự host chạy ngay trên server) → kiểm tra truy cập → tạo GitHub Release |
| – | Chạy tay | `rollback.yml` | quay server về tag image trước đó |

Mỗi lần deploy trên server (`deploy/deploy.sh`): kéo image → **sao lưu MySQL** (giữ 14 bản) → `prisma migrate deploy` (service `migrate`) → khởi động API/Web, chờ healthcheck → nếu lỗi tự quay về bản cũ.

Các tệp: `Dockerfile` (hai target `api`, `web`), `deploy/docker-compose.yml`, `deploy/deploy.sh`, `deploy/.env.server.example`, `deploy/Caddyfile` (chỉ dùng khi server không có Nginx/Apache sẵn).

> **Sao lưu hằng ngày + khôi phục: xem [SAO-LUU.md](SAO-LUU.md).**

## Ghi chú kỹ thuật
- Image: `ghcr.io/<owner>/ttdtlx-{api,web}` gắn tag `sha-<7 ký tự>` và `<nhánh>-latest`; kiến trúc x86_64.
- Web proxy `/api/*` sang `http://api:4000` (và `API_URL` cũng đặt lúc chạy) nên chỉ cần mở một cổng ra ngoài (`WEB_BIND:WEB_PORT`, tunnel của công ty trỏ vào đó).
- File tải lên: volume `uploads` (`UPLOAD_DIR=/data/uploads`); dữ liệu MySQL: volume `mysql-data`.
- Khóa nghiệp vụ (xếp lịch, thu tiền…) dùng bảng `app_locks` (`SELECT … FOR UPDATE`), nhả khi COMMIT.
- Bộ nhớ container bị giới hạn (MySQL 512 MB, API 384 MB, web 384 MB) để không ảnh hưởng WordPress dùng chung server; chỉnh bằng `MYSQL_MEM`, `API_MEM`, `WEB_MEM` trong `.env` server.
- Server nằm sau NAT và không có quyền Admin Tailscale: job `deploy`/`rollback` chạy bằng **runner tự host** (nhãn `ttdtlx-prod`) cài ngay trên server; runner chủ động kết nối ra GitHub nên không cần mở cổng vào, SSH hay Tailscale. Người dùng vào qua route của tunnel `DMZ-Caddy-RP-tunnel` tới `http://192.168.100.5:8100` (phương án dự phòng: container `cloudflared` riêng, xem HUONG-DAN mục O).
- Cookie đăng nhập đặt cờ `secure` ở `NODE_ENV=production` ⇒ phải truy cập bằng HTTPS.
- Mật khẩu MySQL chỉ chữ + số (được ghép vào `DATABASE_URL`).

## Giới hạn của gói GitHub Free + repo private
Không hỗ trợ branch protection và "Required reviewers" của environment. Hệ quả: merge vào `production` là deploy ngay; job `guard-source-branch` chỉ cảnh báo (đỏ) khi PR vào `production` không đến từ `dev`, không chặn được push thẳng. Nâng lên GitHub Pro/Team (hoặc repo public) để bật bảo vệ nhánh, rồi bắt buộc các check `build-test`, `e2e` (và `guard-source-branch` cho `production`).
