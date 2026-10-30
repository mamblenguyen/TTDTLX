# TTDTLX – Quản lý đào tạo lái xe (Next.js + NestJS + Prisma + MySQL)

Bản viết lại hoàn toàn của ứng dụng `/admin` (QLDT) trên WordPress. **Chưa đạt 100% tính năng** – xem [docs/PARITY.md](docs/PARITY.md).

```
apps/api   NestJS 10 + Prisma 5 (MySQL) – toàn bộ nghiệp vụ, phân quyền, API  (/api/*)
apps/web   Next.js 14 (app router)       – giao diện, dùng lại CSS của bản cũ (public/legacy)
docs/      PARITY.md (đã làm/chưa làm) · MIGRATION.md (chuyển dữ liệu từ WordPress)
```

## Chạy trên máy cá nhân
```bash
cp .env.example .env            # sửa JWT_SECRET và DATABASE_URL
# MySQL: dùng DBngin (MySQL 8) – tạo database với bộ ký tự utf8mb4 / đối chiếu utf8mb4_unicode_ci,
# rồi đặt DATABASE_URL trong .env, ví dụ mysql://USER:PASSWORD@127.0.0.1:PORT/TEN_DB
npm install
npm run prisma:generate -w apps/api
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
SEED_ADMIN_PASSWORD='mật-khẩu-mạnh' npx ts-node -P apps/api/tsconfig.json apps/api/prisma/seed.ts
npm run dev:api                 # http://localhost:4000/api
npm run dev:web                 # http://localhost:3000
npm test -w apps/api            # kiểm thử quy tắc nghiệp vụ (35 test)
```
Giao diện quản trị: **http://localhost:3000/admin** (giống bản WordPress gốc). Cấu hình `API_URL`, `SITE_NAME` trong `.env` (xem `.env.example`).
Đăng nhập bằng tài khoản seed (`SEED_ADMIN_USER`, mặc định `admin`).

## Dữ liệu mẫu để thao tác thử (database chính)
```bash
npm run seed:demo -w apps/api   # chỉ THÊM dữ liệu, chạy lại an toàn; mật khẩu lấy từ SEED_DEMO_PASSWORD trong .env
```
Tạo 1 khóa, 1 xe, 1 lớp, 3 học viên, giáo viên, sắp lịch, vài buổi học – tất cả có "(mẫu)" trong tên. Tài khoản: `admin` (mật khẩu `SEED_ADMIN_PASSWORD`), `gv_mau`, `sl_mau`, `hv_mau` (mật khẩu `SEED_DEMO_PASSWORD`). Xóa dữ liệu mẫu trước khi dùng thật.

## Kiểm thử
```bash
npm test -w apps/api            # jest: quy tắc nghiệp vụ thuần (36 test)
npm run test:e2e -w apps/api    # e2e supertest + MySQL thật (37 test)
```
- **Không chạy e2e trên database chính**: mỗi lần chạy xóa sạch mọi bảng. e2e **chỉ** chạy trên `DATABASE_URL_TEST` (database tên kết thúc bằng `_test`, khác database chính); mỗi lần chạy **xóa sạch toàn bộ bảng** của database đó. Cần `npx prisma migrate deploy` lên database test trước (đặt `DATABASE_URL` tạm thời trỏ vào DB test).
- Duyệt giao diện + chụp ảnh (Chrome có sẵn, `playwright-core`): chạy api và web rồi
  `UI_BASE=http://localhost:3000 UI_PASSWORD=... node scripts/ui-smoke.mjs` → ảnh trong `docs/screenshots/`, báo cáo `report.json`.
  Có thể chạy bản riêng: `NEXT_DIST_DIR=.next-ui API_URL=http://localhost:4100 npx next build` (trong `apps/web`).

## Đã kiểm chứng / chưa kiểm chứng
Xem [docs/PARITY.md](docs/PARITY.md) – mọi dấu ✅ đều dựa trên test chạy thật.
