import { BadRequestException } from '@nestjs/common';

/** Hàng đợi trong tiến trình theo từng tên khóa: yêu cầu chờ KHÔNG giữ kết nối DB (pool nhỏ vẫn không bị nghẽn). */
const queues = new Map<string, Promise<void>>();

/**
 * Chạy trong giao dịch có khóa đặt tên (tương đương daotaolaixe_qldt_lock của bản gốc).
 *
 * - Cùng tiến trình: xếp hàng bằng Promise, lần lượt từng yêu cầu mới mở giao dịch.
 * - Giữa nhiều tiến trình/máy chủ: khóa là một dòng trong bảng `app_locks` giữ bằng `SELECT ... FOR UPDATE`, chỉ nhả khi giao dịch
 *   COMMIT/ROLLBACK. (Không dùng GET_LOCK/RELEASE_LOCK: RELEASE_LOCK chạy TRƯỚC khi COMMIT nên yêu cầu kế tiếp lấy được khóa mà
 *   chưa thấy dữ liệu vừa ghi → hai người xếp trùng lịch.) Giao dịch dùng READ COMMITTED để luôn đọc dữ liệu đã commit mới nhất.
 */
export async function withNamedLock<T>(prisma: any, name: string, fn: (tx: any) => Promise<T>): Promise<T> {
  const key = 'dtlx-' + name;
  const prev = queues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const tail = prev.then(() => new Promise<void>((r) => { release = r; }));
  queues.set(key, tail);
  await prev;
  try {
    return await prisma.$transaction(async (tx: any) => {
      await tx.$executeRaw`SET SESSION innodb_lock_wait_timeout = 5`;
      try {
        // Đọc thường (không khóa) nên không bị chặn bởi người đang giữ khóa; chỉ tạo dòng khi chưa có (lần đầu / sau khi dọn bảng).
        const have = await tx.$queryRaw`SELECT name FROM app_locks WHERE name = ${key}`;
        if (!have.length) await tx.$executeRaw`INSERT IGNORE INTO app_locks (name) VALUES (${key})`;
        await tx.$queryRaw`SELECT name FROM app_locks WHERE name = ${key} FOR UPDATE`;
      } catch { throw new BadRequestException('Hệ thống đang xử lý thao tác khác. Vui lòng thử lại.'); }
      return fn(tx);
    }, { timeout: 20000, maxWait: 8000, isolationLevel: 'ReadCommitted' });
  } finally {
    release();
    if (queues.get(key) === tail) queues.delete(key);
  }
}
