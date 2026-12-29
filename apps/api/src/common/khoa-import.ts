/** Nhập danh sách học viên của khóa từ Excel / Google Sheet (dán văn bản) và khớp với hồ sơ có sẵn. Hàm thuần, không đụng CSDL. */

export interface DongNhap { dong: number; ten: string; ngaySinh: string; cccd: string; sdt: string; nhan: string[]; uuTien: boolean }

export const foldTen = (s: string) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const dmy = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/, ymd = /^(\d{4})-(\d{2})-(\d{2})$/;
/** "11/11/1997" hoặc "1997-11-11" → "1997-11-11"; không hợp lệ → "". */
export function ngayChuan(v: string): string {
  const s = String(v ?? '').trim(); let y = '', m = '', d = '';
  let x = dmy.exec(s); if (x) { d = x[1]; m = x[2]; y = x[3]; } else if ((x = ymd.exec(s))) { y = x[1]; m = x[2]; d = x[3]; } else return '';
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`, t = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso ? iso : '';
}
const UU_TIEN = ['uu tien', 'uutien', 'ut'];
const isHeader = (cells: string[]) => cells.some((c) => /^(stt|ho ?va ?ten|ho ten|ngay sinh)$/.test(foldTen(c)));

/** Mỗi dòng: bỏ STT, nhận họ tên (ô chữ có từ 2 từ trở lên), ngày sinh, CCCD (9–12 số), SĐT (0xxxxxxxxx), còn lại là nhãn ngắn (TD, VT, BT, COL, LẬP, "ưu tiên"…). */
export function parseDanhSach(text: string): DongNhap[] {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
  const delim = lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(';')) ? ';' : ',';
  const out: DongNhap[] = [];
  lines.forEach((line, i) => {
    const cells = line.split(delim).map((c) => c.trim()).filter(Boolean);
    if (!cells.length || isHeader(cells)) return;
    const r: DongNhap = { dong: i + 1, ten: '', ngaySinh: '', cccd: '', sdt: '', nhan: [], uuTien: false };
    cells.forEach((c, idx) => {
      const digits = c.replace(/[\s.]/g, '');
      if (idx === 0 && /^\d{1,4}$/.test(c)) return;   // STT
      if (ngayChuan(c)) { if (!r.ngaySinh) r.ngaySinh = ngayChuan(c); return; }
      if (/^0\d{9}$/.test(digits)) { if (!r.sdt) r.sdt = digits; return; }
      if (/^\d{9}$|^\d{12}$/.test(digits)) { if (!r.cccd) r.cccd = digits; return; }
      if (/^\+?84\d{9}$/.test(digits)) { if (!r.sdt) r.sdt = '0' + digits.replace(/^\+?84/, ''); return; }
      if (/^\d+$/.test(digits)) return;   // số lạ (mã khóa học…)
      if (!r.ten && /\p{L}+\s+\p{L}+/u.test(c) && c.length <= 60) { r.ten = c.replace(/\s+/g, ' '); return; }
      if (c.length <= 12 && !/\d/.test(c)) { const f = foldTen(c); if (UU_TIEN.includes(f)) r.uuTien = true; else if (f) r.nhan.push(c.toUpperCase()); }
    });
    if (r.ten || r.cccd || r.sdt) out.push(r);
  });
  return out;
}

export interface HoSoKhop { id: number; ten: string; ngaySinh: string; cccd: string; sdt: string; trongLop: boolean; lopKhac: boolean }
export type KetQuaKhop = { kieu: 'khop'; id: number; trongLop: boolean } | { kieu: 'khong_thay' } | { kieu: 'nhieu'; ids: number[] } | { kieu: 'lop_khac'; id: number };
const duoiSdt = (v: string) => String(v ?? '').replace(/\D/g, '').slice(-9);

/** Khớp một dòng với danh sách hồ sơ: CCCD > SĐT > họ tên + ngày sinh > họ tên (khi duy nhất và dòng không có ngày sinh). */
export function khopDong(r: DongNhap, ho: HoSoKhop[]): KetQuaKhop {
  const pick = (list: HoSoKhop[]): KetQuaKhop | null => {
    if (!list.length) return null;
    if (list.length === 1) return list[0].lopKhac ? { kieu: 'lop_khac', id: list[0].id } : { kieu: 'khop', id: list[0].id, trongLop: list[0].trongLop };
    const free = list.filter((x) => !x.lopKhac);
    return free.length === 1 ? { kieu: 'khop', id: free[0].id, trongLop: free[0].trongLop } : { kieu: 'nhieu', ids: list.map((x) => x.id) };
  };
  if (r.cccd) { const m = pick(ho.filter((x) => x.cccd && x.cccd === r.cccd)); if (m) return m; }
  if (r.sdt) { const m = pick(ho.filter((x) => duoiSdt(x.sdt) && duoiSdt(x.sdt) === duoiSdt(r.sdt))); if (m) return m; }
  const ten = foldTen(r.ten); if (!ten) return { kieu: 'khong_thay' };
  const cungTen = ho.filter((x) => foldTen(x.ten) === ten);
  if (r.ngaySinh) return pick(cungTen.filter((x) => x.ngaySinh === r.ngaySinh)) ?? { kieu: 'khong_thay' };
  return cungTen.length === 1 ? pick(cungTen)! : cungTen.length ? { kieu: 'nhieu', ids: cungTen.map((x) => x.id) } : { kieu: 'khong_thay' };
}

/** Gộp nhãn mới vào nhãn cũ (không trùng, tối đa 10 nhãn, mỗi nhãn tối đa 12 ký tự). */
export const gopNhan = (cu: unknown, moi: string[]): string[] => [...new Set([...(Array.isArray(cu) ? cu : []).map(String), ...moi].map((x) => String(x).trim().toUpperCase().slice(0, 12)).filter(Boolean))].slice(0, 10);
