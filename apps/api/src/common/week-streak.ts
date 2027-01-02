/** Chọn lịch theo tuần: số lần mời (đã gửi thành công) LIÊN TIẾP kể từ lần học viên chọn / được xếp buổi gần nhất của loại đó. */
import type { PrismaService } from '../prisma/prisma.service';

/** Loại tin mời của từng mục; phần tử đầu là tin mời riêng của mục đó. `moi_san_tho_hoac_dat` mời cả hai mục trong một tin. */
export const INVITE_KIND: Record<string, string[]> = { san_tho: ['moi_san_tho', 'moi_san_tho_hoac_dat'], duong_truong: ['moi_dat', 'moi_san_tho_hoac_dat'], sa_hinh: ['moi_sa_hinh'] };
/** Chọn sân thô hay DAT đều là đã đáp lại tin mời (tin đủ 4 buổi mời cả hai). */
const TRA_LOI: Record<string, string[]> = { san_tho: ['san_tho', 'duong_truong'], duong_truong: ['san_tho', 'duong_truong'] };

/** Lúc học viên chọn / được xếp buổi sân thô hoặc DAT gần nhất. */
export async function lastAnswerAt(prisma: PrismaService, studentId: number, cat = 'san_tho'): Promise<Date | null> {
  const ds = (await Promise.all((TRA_LOI[cat] ?? [cat]).map((c) => lastBookingAt(prisma, studentId, c)))).filter((x): x is Date => !!x);
  return ds.length ? new Date(Math.max(...ds.map((x) => x.getTime()))) : null;
}

/** Lúc học viên chọn / được xếp buổi gần nhất (đề nghị đặt giờ hoặc buổi đã tạo) của loại \`cat\`; null nếu chưa từng. */
export async function lastBookingAt(prisma: PrismaService, studentId: number, cat: string): Promise<Date | null> {
  const [r, s] = await Promise.all([
    prisma.request.findFirst({ where: { studentId, requestType: 'booking', proposedData: { path: '$.hang_muc', equals: cat } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }).catch(() => null),
    prisma.session.findFirst({ where: { type: 'Thực hành', category: cat, OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }] }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
  ]);
  const t = Math.max(r?.createdAt?.getTime() ?? 0, s?.createdAt?.getTime() ?? 0);
  return t ? new Date(t) : null;
}
/** Số lần mời liên tiếp chưa được đáp lại (học viên chưa chọn lịch sau các lần mời đó). Chọn lịch thì đếm lại từ 0. */
export async function inviteStreak(prisma: PrismaService, studentId: number, cat: string): Promise<{ streak: number; total: number }> {
  const kinds = INVITE_KIND[cat]; if (!kinds) return { streak: 0, total: 0 };
  const since = await lastAnswerAt(prisma, studentId, cat);
  const [streak, total] = await Promise.all([
    prisma.n8nJob.count({ where: { studentId, kind: { in: kinds }, ok: true, ...(since ? { sentAt: { gt: since } } : {}) } }),
    prisma.n8nJob.count({ where: { studentId, kind: kinds[0], ok: true } }),
  ]);
  return { streak, total };
}
