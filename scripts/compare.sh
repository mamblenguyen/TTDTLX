#!/usr/bin/env bash
# Nạp dữ liệu mẫu của báo cáo vào DB test, chạy bản thử (API :4100, web :3100) và chụp từng trang vào docs/screenshots/compare/.
# Dùng: UI_PASSWORD='...' bash scripts/compare.sh
set -e
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
for port in 3100 4100; do curl -s -o /dev/null --max-time 2 localhost:$port && { echo "Cổng $port đang bận."; exit 1; }; done
: "${UI_PASSWORD:?đặt UI_PASSWORD}"
(cd apps/api && npx nest build)
node scripts/seed-report-sample.mjs
(cd apps/web && API_URL=http://localhost:4100 SITE_NAME='Trung tâm đào tạo lái xe (bản mẫu)' NEXT_DIST_DIR=.next-ui npx next build >/dev/null)
DATABASE_URL="$DATABASE_URL_TEST" PORT=4100 node apps/api/dist/main.js >/tmp/cmp-api.log 2>&1 & API=$!
pushd apps/web >/dev/null; API_URL=http://localhost:4100 SITE_NAME='Trung tâm đào tạo lái xe (bản mẫu)' NEXT_DIST_DIR=.next-ui node ../../node_modules/next/dist/bin/next start -p 3100 >/tmp/cmp-web.log 2>&1 & WEB=$!; popd >/dev/null
trap 'kill $API $WEB 2>/dev/null || true' EXIT
for i in $(seq 1 30); do curl -s -o /dev/null localhost:3100/login && curl -s -o /dev/null localhost:4100/api/auth/me && break; sleep 1; done
UI_BASE=http://localhost:3100 node scripts/compare-shots.mjs "$@"
