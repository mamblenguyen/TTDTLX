#!/usr/bin/env bash
# Thử KHÔI PHỤC một bản sao lưu vào CSDL tạm (không đụng dữ liệu thật), rồi xóa CSDL tạm.
#   ./restore-test.sh backups/daily-db-20261218-020000.sql.gz
# Muốn khôi phục THẬT vào CSDL chính: làm theo docs/SAO-LUU.md (cần dừng API, có người chịu trách nhiệm).
set -Eeuo pipefail
cd "$(dirname "$0")"
F="${1:?thiếu đường dẫn file .sql.gz}"
[ -s "$F" ] || { echo "Không thấy file $F"; exit 1; }
gzip -t "$F" || { echo "File gzip hỏng"; exit 1; }
DC="docker compose"
TMPDB="restore_test_$(date +%s)"
echo ">> Tạo CSDL tạm $TMPDB"
$DC exec -T mysql sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" -e 'CREATE DATABASE \`$TMPDB\` CHARACTER SET utf8mb4'"
cleanup() { $DC exec -T mysql sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" -e 'DROP DATABASE IF EXISTS \`$TMPDB\`'" >/dev/null 2>&1 || true; }
trap cleanup EXIT
echo ">> Nạp dữ liệu (có thể mất vài phút)"
zcat "$F" | $DC exec -T mysql sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" --default-character-set=utf8mb4 \"$TMPDB\""
echo ">> Số dòng các bảng chính trong bản sao lưu:"
$DC exec -T mysql sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" -N \"$TMPDB\" -e \"SELECT 'students', COUNT(*) FROM students UNION ALL SELECT 'staff', COUNT(*) FROM staff UNION ALL SELECT 'sessions', COUNT(*) FROM sessions UNION ALL SELECT 'payments', COUNT(*) FROM payments\""
echo ">> Số dòng hiện tại trong CSDL thật (để so sánh):"
$DC exec -T mysql sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" -N \"\$MYSQL_DATABASE\" -e \"SELECT 'students', COUNT(*) FROM students UNION ALL SELECT 'staff', COUNT(*) FROM staff UNION ALL SELECT 'sessions', COUNT(*) FROM sessions UNION ALL SELECT 'payments', COUNT(*) FROM payments\""
echo "ĐẠT: bản sao lưu nạp được. Đã xóa CSDL tạm."
