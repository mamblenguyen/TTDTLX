/** Tin khai giảng của khóa: tình trạng từng học viên trong đợt gửi hiện tại. Hàm thuần, không đụng CSDL. */
import { boQuaText } from './n8n-jobs';

export type TinKhoaTt = 'da_nhan' | 'da_bao_tay' | 'can_bao_tay' | 'khong_gui' | 'loi' | 'dang_gui' | 'cho_gui' | 'chua_gui';
export interface TinKhoaIn {
  /** Đợt hiện tại (0 = chưa bấm gửi lần nào). */ dot: number;
  /** Lý do hệ thống không tự gửi cho học viên này; '' = gửi được. */ chan: string;
  /** Kết quả bên gửi tin báo lại cho đợt này. */ job: { ok: boolean; channel: string; error: string } | null;
  /** Dòng gửi ngay của đợt này: cho | da_gui | api1 | xong. */ gui: string;
  /** Thẻ "Cần báo Zalo" của tin này: pending | done | skipped | ''. */ the: string;
  loaiBat: boolean;
}
const LY_DO: Record<string, string> = { khong_quan_tam_oa: 'Chưa quan tâm Zalo của trung tâm', tat_trong_n8n: 'Loại tin đang tắt ở hệ thống gửi tin' };

export function trangThaiTinKhoa(x: TinKhoaIn): { tt: TinKhoaTt; nhan: string } {
  if (x.dot > 0) {
    if (x.the === 'done') return { tt: 'da_bao_tay', nhan: 'Nhân viên đã báo tay' };
    if (x.the === 'pending') return { tt: 'can_bao_tay', nhan: 'Cần báo tay' };
    if (x.job?.ok) return x.job.channel === 'gui_tay' || x.job.channel === 'nhom' ? { tt: 'da_bao_tay', nhan: 'Nhân viên đã báo tay' } : { tt: 'da_nhan', nhan: 'Đã nhận' };
  }
  if (x.chan) return { tt: 'khong_gui', nhan: `Hệ thống không tự gửi: ${x.chan}` };
  if (!x.dot) return { tt: 'chua_gui', nhan: 'Chưa gửi' };
  if (x.job) return { tt: 'loi', nhan: `Chưa gửi được: ${LY_DO[x.job.error.split(':')[0].trim()] ?? (x.job.channel === 'bo_qua' ? boQuaText(x.job.error).replace('Gửi ZBS lỗi', 'Tin trả phí bị lỗi') : x.job.error || 'không rõ lý do')}` };
  if (x.gui === 'cho' || x.gui === 'da_gui') return { tt: 'dang_gui', nhan: 'Đang gửi, chờ báo kết quả' };
  return { tt: 'cho_gui', nhan: x.loaiBat ? 'Chờ gửi, khoảng 8h05 sáng' : 'Chưa gửi: loại tin đang tắt' };
}
/** Đã xong với học viên này (đã nhận hoặc nhân viên lo): không gửi thêm trong đợt này. */
export const daXongTin = (tt: TinKhoaTt): boolean => tt === 'da_nhan' || tt === 'da_bao_tay' || tt === 'can_bao_tay';
