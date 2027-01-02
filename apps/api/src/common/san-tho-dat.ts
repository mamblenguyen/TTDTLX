/** Sân thô 4 buổi là đủ, học thêm tới 6 là tùy học viên; đăng ký buổi DAT đầu tiên thì khóa sân thô (yêu cầu 02/01/2027). */
import type { PrismaService } from '../prisma/prisma.service';
import { nowVN } from './time';

/** Câu hiện cho học viên đã chuyển sang học DAT khi mở link sân thô. */
export const CAU_DA_CHUYEN_DAT = 'Anh/chị đã chuyển sang học DAT, không chọn thêm buổi sân thô được. Cần học thêm sân thô, anh/chị liên hệ trung tâm.';
export const CAU_CHO_120_GIO = 'Chờ trung tâm xác nhận đủ 120 giờ';

type RowLike = { so_luong?: unknown; toi_da?: unknown };
export const sanThoToiThieu = (r: RowLike) => Number(r.so_luong) || 0;
export const sanThoToiDa = (r: RowLike) => Math.max(sanThoToiThieu(r), Number(r.toi_da) || 0);
/** Đủ số buổi sân thô bắt buộc (4). */
export const duSanTho = (x: { row: RowLike; value: number }) => x.value + 1e-4 >= sanThoToiThieu(x.row);
/** Nhân viên đánh dấu "Miễn sân thô" trong hồ sơ (gồm cả lựa chọn "không học" cũ): coi như đã đủ. */
export const mienSanTho = (data: unknown): boolean => (data as any)?.sanTho?.want === 'no';

/**
 * Học viên đã chuyển sang DAT: có ít nhất một buổi DAT (đã học hoặc sắp học), đang có đề nghị DAT chờ duyệt, hoặc đang đổi buổi DAT.
 * Tính trực tiếp từ lịch nên buổi do nhân viên xếp cũng được tính; hủy hết buổi DAT thì được chọn lại sân thô.
 */
export async function daChuyenDat(prisma: PrismaService, studentId: number, data: unknown): Promise<boolean> {
  const cho = (data as any)?.doiCho?.dat;
  if (cho && String(cho.den ?? '') >= nowVN().date) return true;
  const s = await prisma.session.findFirst({ where: { type: 'Thực hành', category: 'duong_truong', OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }] }, select: { id: true } });
  if (s) return true;
  const rq = await prisma.request.findMany({ where: { studentId, requestType: 'booking', status: 'pending' }, select: { proposedData: true } });
  return rq.some((r) => { const d: any = r.proposedData ?? {}; return d.hang_muc === 'duong_truong' && d.kind !== 'cancel'; });
}
