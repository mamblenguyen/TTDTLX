#!/usr/bin/env bash
# Build + chạy bản thử (API :4100 trên DATABASE_URL_TEST, web :3100, distDir .next-ui) rồi chạy duyệt giao diện.
# Không đụng cổng 3000/4000. Cần UI_PASSWORD (mật khẩu tài khoản test: admin, gv1, sl1, hv_a).
set -e
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
for port in 3100 4100; do curl -s -o /dev/null --max-time 2 localhost:$port && { echo "Cổng $port đang bận (tiến trình thử cũ?). Hãy tắt rồi chạy lại."; exit 1; }; done
: "${UI_PASSWORD:?đặt UI_PASSWORD}"
(cd apps/api && npx nest build)
# dựng lại dữ liệu mẫu (e2e luôn kết thúc với database _test đầy đủ) để kịch bản giao diện lặp lại được
(cd apps/api && npm run test:e2e >/dev/null 2>&1) || { echo 'e2e thất bại – dừng'; exit 1; }
(cd apps/web && API_URL=http://localhost:4100 NEXT_DIST_DIR=.next-ui npx next build >/dev/null)
UPLOAD_DIR="$(node -e "console.log(require('path').join(require('os').tmpdir(),'ttdtlx-e2e-uploads'))")" DATABASE_URL="$DATABASE_URL_TEST" PORT=4100 node apps/api/dist/main.js >/tmp/ui-api.log 2>&1 & API=$!
pushd apps/web >/dev/null; API_URL=http://localhost:4100 NEXT_DIST_DIR=.next-ui node ../../node_modules/next/dist/bin/next start -p 3100 >/tmp/ui-web.log 2>&1 & WEB=$!; popd >/dev/null
trap 'kill $API $WEB 2>/dev/null || true' EXIT
for i in $(seq 1 30); do curl -s -o /dev/null localhost:3100/login && curl -s -o /dev/null localhost:4100/api/auth/me && break; sleep 1; done
UI_BASE=http://localhost:3100 node scripts/admin-dom.mjs
UI_BASE=http://localhost:3100 node scripts/responsive-audit.mjs   # không trang nào được cuộn ngang / tràn khung ở 320–768px
UI_BASE=http://localhost:3100 node scripts/pwa-check.mjs   # PWA: manifest, service worker, đệm không chứa dữ liệu riêng tư, ngoại tuyến
UI_FS=3 UI_BASE=http://localhost:3100 node scripts/responsive-audit.mjs   # cỡ chữ "Rất lớn" cũng không tràn
UI_BASE=http://localhost:3100 node scripts/features-check.mjs   # tính năng mới: thanh trên, cỡ chữ, hướng dẫn, điểm danh một tay + mất mạng, gợi ý trùng lịch, lặp tuần, quên mật khẩu, thẻ trên điện thoại
