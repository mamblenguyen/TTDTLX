#!/usr/bin/env bash
# Chạy trên server:  ./deploy.sh <IMAGE_PREFIX> <TAG>
# Ví dụ: ./deploy.sh ghcr.io/chu-so-huu/ttdtlx sha-1a2b3c4
# Trình tự: kéo image -> sao lưu DB -> up (migrate chạy trước API) -> chờ khỏe -> ghi nhớ tag; lỗi thì quay về tag cũ.
set -Eeuo pipefail
cd "$(dirname "$0")"

IMAGE_PREFIX="${1:?thiếu IMAGE_PREFIX}"
TAG="${2:?thiếu TAG}"
[ -f .env ] || { echo "Thiếu file .env trên server (xem .env.server.example)"; exit 1; }
export IMAGE_PREFIX TAG
KEEP_BACKUPS="${KEEP_BACKUPS:-14}"
BACKUP_DIR="${BACKUP_DIR:-$PWD/backups}"
mkdir -p "$BACKUP_DIR"
DC="docker compose"

PREV_TAG=""; [ -f .current-tag ] && PREV_TAG="$(cat .current-tag)"
echo ">> Triển khai $IMAGE_PREFIX:$TAG (trước đó: ${PREV_TAG:-chưa có})"

$DC pull api web migrate

# Sao lưu CSDL trước khi migrate (bỏ qua lần cài đầu khi MySQL chưa chạy)
if $DC ps --status running --services 2>/dev/null | grep -qx mysql; then
  F="$BACKUP_DIR/db-$(date +%Y%m%d-%H%M%S)-pre-${TAG}.sql.gz"
  echo ">> Sao lưu DB -> $F"
  $DC exec -T mysql sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers --default-character-set=utf8mb4 "$MYSQL_DATABASE"' | gzip > "$F"
  [ -s "$F" ] || { echo "Sao lưu rỗng - dừng"; rm -f "$F"; exit 1; }
  ls -1t "$BACKUP_DIR"/db-*.sql.gz | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -f
fi

rollback() {
  echo "!! Triển khai lỗi."
  $DC logs --tail=80 migrate api web || true
  if [ -n "$PREV_TAG" ] && [ "$PREV_TAG" != "$TAG" ]; then
    echo "!! Quay về $PREV_TAG (migration đã chạy KHÔNG tự hoàn tác; có thể khôi phục từ $BACKUP_DIR)"
    TAG="$PREV_TAG" $DC up -d --remove-orphans || true
  fi
  exit 1
}
trap rollback ERR

$DC up -d --remove-orphans --wait --wait-timeout 180

trap - ERR
echo "$TAG" > .current-tag
echo "$IMAGE_PREFIX" > .image-prefix
if [ -n "$PREV_TAG" ] && [ "$PREV_TAG" != "$TAG" ]; then echo "$PREV_TAG" > .previous-tag; fi
docker image prune -f --filter "until=168h" >/dev/null || true
# Dọn image cũ của chính dự án (api, web): giữ KEEP_IMAGES bản mới nhất mỗi loại + bản hiện tại/trước đó (để rollback); không đụng image dự án khác
KEEP_IMAGES="${KEEP_IMAGES:-3}"
for repo in "$IMAGE_PREFIX-api" "$IMAGE_PREFIX-web"; do
  docker image ls "$repo" --format '{{.Tag}}' 2>/dev/null | grep -v '^<none>$' | tail -n +$((KEEP_IMAGES + 1)) | while read -r t; do
    [ "$t" = "$TAG" ] || [ "$t" = "$PREV_TAG" ] && continue
    docker rmi "$repo:$t" >/dev/null 2>&1 || true
  done
done
$DC ps
echo ">> Xong: $TAG"
