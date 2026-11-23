import { BadRequestException } from '@nestjs/common';

/**
 * Chạy trong giao dịch có khóa đặt tên (tương đương daotaolaixe_qldt_lock của bản gốc).
 *
 * Khóa là một dòng trong bảng `app_locks` giữ bằng `SELECT ... FOR UPDATE`, nên chỉ được nhả khi giao dịch COMMIT/ROLLBACK.
 * (Không dùng GET_LOCK/RELEASE_LOCK: RELEASE_LOCK chạy TRƯỚC khi COMMIT nên yêu cầu kế tiếp lấy được khóa mà chưa thấy
 * dữ liệu vừa ghi → hai người xếp trùng lịch.) Giao dịch dùng READ COMMITTED để luôn đọc dữ liệu đã commit mới nhất.
 */
export async function withNamedLock<T>(prisma: any, name: string, fn: (tx: any) => Promise<T>): Promise<T> {
  const key = 'dtlx-' + name;
  // Tạo dòng khóa (nếu chưa có) ngoài giao dịch để không giữ khóa chia sẻ gây deadlock giữa các yêu cầu song song.
  await prisma.$executeRaw`INSERT IGNORE INTO app_locks (name) VALUES (${key})`;
  return prisma.$transaction(async (tx: any) => {
    await tx.$executeRaw`SET SESSION innodb_lock_wait_timeout = 5`;
    try { await tx.$queryRaw`SELECT name FROM app_locks WHERE name = ${key} FOR UPDATE`; }
    catch { throw new BadRequestException('Hệ thống đang xử lý thao tác khác. Vui lòng thử lại.'); }
    return fn(tx);
  }, { timeout: 20000, maxWait: 8000, isolationLevel: 'ReadCommitted' });
}
