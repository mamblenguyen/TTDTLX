import { BadRequestException } from '@nestjs/common';

/** Chạy trong giao dịch có khóa MySQL đặt tên (tương đương daotaolaixe_qldt_lock của bản gốc). */
export async function withNamedLock<T>(prisma: any, name: string, fn: (tx: any) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx: any) => {
    const got = (await tx.$queryRaw`SELECT GET_LOCK(${'dtlx-' + name}, 5) AS l`)[0]?.l;
    if (Number(got) !== 1) throw new BadRequestException('Hệ thống đang xử lý thao tác khác. Vui lòng thử lại.');
    try { return await fn(tx); } finally { await tx.$queryRaw`SELECT RELEASE_LOCK(${'dtlx-' + name}) AS l`; }
  }, { timeout: 20000, maxWait: 8000 });
}
