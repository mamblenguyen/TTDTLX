#!/usr/bin/env bash
# Chạy docker compose đúng với bản đang triển khai (tự nạp IMAGE_PREFIX và TAG do deploy.sh ghi lại).
# Ví dụ: ./dc.sh ps   |   ./dc.sh logs -f --tail=100 api   |   ./dc.sh restart
set -Eeuo pipefail
cd "$(dirname "$0")"
[ -f .current-tag ] && [ -f .image-prefix ] || { echo "Chưa có bản triển khai nào (thiếu .current-tag/.image-prefix). Hãy deploy trước."; exit 1; }
export IMAGE_PREFIX="$(cat .image-prefix)" TAG="$(cat .current-tag)"
exec docker compose "$@"
