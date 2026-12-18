#!/usr/bin/env bash
# Sao lưu HẰNG NGÀY trên server (chạy bằng cron, xem docs/SAO-LUU.md).
#   ./backup-daily.sh            sao lưu CSDL + tệp tải lên, kiểm tra, dọn bản cũ, (tùy chọn) đẩy ra nơi khác
# Không dừng dịch vụ. Thoát mã khác 0 nếu có bước lỗi; ghi backups/LAST_OK chỉ khi MỌI bước thành công.
set -Eeuo pipefail
cd "$(dirname "$0")"

BACKUP_DIR="${BACKUP_DIR:-$PWD/backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"          # số ngày giữ bản hằng ngày
MIN_DB_BYTES="${MIN_DB_BYTES:-2048}"   # nhỏ hơn mức này coi là hỏng
BACKUP_REMOTE="${BACKUP_REMOTE:-}"     # tùy chọn: đích rsync, ví dụ user@maychu2:/duong/dan/ttdtlx (cần khóa SSH sẵn)
RCLONE_REMOTE="${RCLONE_REMOTE:-}"     # tùy chọn: đích rclone, ví dụ gdrive-ma-hoa:ttdtlx (Google Drive, xem docs/SAO-LUU.md)
RCLONE_KEEP_DAYS="${RCLONE_KEEP_DAYS:-60}"  # số ngày giữ trên Drive
DC="docker compose"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
LOCK="$BACKUP_DIR/.daily.lock"
exec 9>"$LOCK"; flock -n 9 || { echo "Đang có một lần sao lưu khác chạy, bỏ qua."; exit 0; }

log() { echo "[$(date '+%F %T')] $*"; }
fail() { log "LỖI: $*"; echo "$(date '+%F %T') $*" > "$BACKUP_DIR/LAST_ERROR"; exit 1; }
trap 'fail "bước đang chạy bị lỗi (dòng $LINENO)"' ERR

$DC ps --status running --services 2>/dev/null | grep -qx mysql || fail "MySQL không chạy."

DB="$BACKUP_DIR/daily-db-$STAMP.sql.gz"
log "Sao lưu CSDL -> $DB"
$DC exec -T mysql sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers --default-character-set=utf8mb4 "$MYSQL_DATABASE"' | gzip > "$DB.part"
mv "$DB.part" "$DB"
gzip -t "$DB" || fail "File sao lưu CSDL bị hỏng (gzip -t)."
[ "$(stat -c %s "$DB")" -ge "$MIN_DB_BYTES" ] || fail "File sao lưu CSDL quá nhỏ."
zcat "$DB" | grep -q "CREATE TABLE" || fail "File sao lưu không có bảng nào."
zcat "$DB" | tail -n 3 | grep -q "Dump completed" || fail "File sao lưu không kết thúc đúng (mysqldump bị cắt)."

FILES="$BACKUP_DIR/daily-uploads-$STAMP.tar.gz"
log "Sao lưu tệp tải lên (giấy tờ, ảnh phiên chạy DAT) -> $FILES"
if $DC exec -T api test -d /data/uploads; then
  $DC exec -T api tar -C /data -cz uploads > "$FILES.part"
  mv "$FILES.part" "$FILES"
  gzip -t "$FILES" || fail "File sao lưu tệp tải lên bị hỏng."
else
  log "Không có thư mục /data/uploads trong container api, bỏ qua tệp tải lên."
fi

log "Dọn bản hằng ngày cũ hơn $KEEP_DAYS ngày"
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'daily-db-*.sql.gz' -o -name 'daily-uploads-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete
# phòng khi dọn nhầm: phải còn ít nhất 1 bản CSDL
[ "$(ls -1 "$BACKUP_DIR"/daily-db-*.sql.gz 2>/dev/null | wc -l)" -ge 1 ] || fail "Không còn bản sao lưu nào sau khi dọn."

if [ -n "$BACKUP_REMOTE" ]; then
  log "Đẩy sang nơi khác: $BACKUP_REMOTE"
  rsync -a --partial -e "ssh -o BatchMode=yes -o ConnectTimeout=20" "$DB" "$BACKUP_REMOTE/" || fail "Không đẩy được file CSDL sang $BACKUP_REMOTE."
  [ -f "$FILES" ] && { rsync -a --partial -e "ssh -o BatchMode=yes -o ConnectTimeout=20" "$FILES" "$BACKUP_REMOTE/" || fail "Không đẩy được tệp tải lên sang $BACKUP_REMOTE."; }
fi

if [ -n "$RCLONE_REMOTE" ]; then
  command -v rclone >/dev/null || fail "Chưa cài rclone nhưng đã đặt RCLONE_REMOTE."
  log "Đẩy lên Google Drive: $RCLONE_REMOTE"
  rclone copyto "$DB" "$RCLONE_REMOTE/$(basename "$DB")" --retries 3 --low-level-retries 5 || fail "Không đẩy được file CSDL lên $RCLONE_REMOTE."
  [ -f "$FILES" ] && { rclone copyto "$FILES" "$RCLONE_REMOTE/$(basename "$FILES")" --retries 3 --low-level-retries 5 || fail "Không đẩy được tệp tải lên lên $RCLONE_REMOTE."; }
  rclone size "$RCLONE_REMOTE/$(basename "$DB")" >/dev/null 2>&1 || fail "Đẩy xong nhưng không thấy file trên $RCLONE_REMOTE."
  rclone delete "$RCLONE_REMOTE" --min-age "${RCLONE_KEEP_DAYS}d" --include 'daily-*' >/dev/null 2>&1 || log "Cảnh báo: chưa dọn được bản cũ trên Drive."
fi

rm -f "$BACKUP_DIR/LAST_ERROR"
echo "$(date '+%F %T') $(basename "$DB") $(stat -c %s "$DB") bytes" > "$BACKUP_DIR/LAST_OK"
log "XONG. CSDL $(du -h "$DB" | cut -f1)$( [ -f "$FILES" ] && echo ", tệp tải lên $(du -h "$FILES" | cut -f1)")"
