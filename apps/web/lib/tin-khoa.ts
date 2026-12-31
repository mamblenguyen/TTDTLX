import type { TinKhoa } from '@/types/class';

/** Một câu tóm tắt tình trạng gửi tin khai giảng của lớp. */
export function tomTatTin(d: Pick<TinKhoa, 'dot' | 'tong' | 'da_nhan' | 'can_bao_tay' | 'khong_gui' | 'chua_nhan' | 'dang_gui'>): string {
  if (!d.tong) return 'Lớp chưa có học viên.';
  if (!d.dot) return `Chưa gửi lần nào. Lớp có ${d.tong} học viên${d.khong_gui ? `, trong đó ${d.khong_gui} người hệ thống không tự gửi được` : ''}.`;
  const p = [`${d.da_nhan}/${d.tong} người đã nhận`, d.dang_gui ? `${d.dang_gui} đang gửi` : '', d.chua_nhan ? `${d.chua_nhan} chưa nhận` : '', d.can_bao_tay ? `${d.can_bao_tay} cần báo tay` : '', d.khong_gui ? `${d.khong_gui} hệ thống không tự gửi` : ''].filter(Boolean);
  return p.join(', ') + '.';
}
/** Câu hỏi lại trước khi gửi: nói rõ bao nhiêu người và khi nào nhận. */
export function cauHoiGui(d: Pick<TinKhoa, 'tong' | 'khong_gui' | 'chua_nhan' | 'gui_ngay' | 'da_nhan'>, cho: 'chua_nhan' | 'ca_lop'): string {
  const khi = d.gui_ngay ? 'Tin được gửi ngay.' : 'Tin được gửi vào khoảng 8h05 sáng tới.';
  return cho === 'ca_lop' ? `Gửi lại cho cả lớp (${d.tong - d.khong_gui} người)? ${d.da_nhan ? `${d.da_nhan} người đã nhận sẽ nhận thêm một tin nữa. ` : ''}${khi}` : `Gửi tin khai giảng cho ${d.chua_nhan} học viên? ${khi}`;
}
