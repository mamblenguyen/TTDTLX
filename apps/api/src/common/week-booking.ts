/**
 * Chọn lịch theo tuần (link học viên tự đặt sân thô / DAT): mỗi tuần tối đa `soBuoi` buổi, tin mời chỉ gửi vào các thứ `ngayMoi`,
 * trang chọn lịch chỉ hiện các ngày trong khoảng `hienThi`. Cấu hình riêng cho sân thô và DAT; tắt = như cũ (không giới hạn theo tuần).
 */
import { addDays } from './time';

export type HienThi = 'tuan_sau' | 'tuan_nay_va_sau' | 'n_ngay';
export interface WeekCfg {
  /** Bật chọn lịch theo tuần. */
  bat: boolean;
  /** Số buổi tối đa mỗi tuần (1–7). */
  soBuoi: number;
  /** Thứ gửi tin mời chọn lịch: 1 = Thứ 2 … 7 = Chủ nhật. */
  ngayMoi: number[];
  /** Lịch hiển thị trên trang chọn: chỉ tuần sau / tuần này + tuần sau / N ngày tới. */
  hienThi: HienThi;
  /** Số ngày hiển thị khi hienThi = n_ngay (1–30). */
  soNgay: number;
  /** Mỗi ngày tối đa 1 buổi (để "N buổi mỗi tuần" = N ngày học). */
  moiNgay1: boolean;
  /** Lần mời đầu gửi ngay khi đủ điều kiện (không chờ thứ đã tick); các lần sau theo thứ đã tick. */
  moiDauNgay: boolean;
}
export const WEEK_CFG_DEFAULT: WeekCfg = { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true };
export const HIEN_THI_LABEL: Record<HienThi, string> = { tuan_sau: 'Chỉ tuần sau', tuan_nay_va_sau: 'Tuần này và tuần sau', n_ngay: 'Số ngày tới' };
export const THU_LABEL = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

export function normalizeWeekCfg(raw: unknown): WeekCfg {
  const r: any = raw && typeof raw === 'object' ? raw : {}, d = WEEK_CFG_DEFAULT;
  const so = Math.trunc(Number(r.soBuoi)), ng = Math.trunc(Number(r.soNgay));
  const thu: number[] = Array.isArray(r.ngayMoi) ? [...new Set<number>(r.ngayMoi.map((x: unknown) => Math.trunc(Number(x))))].filter((x) => x >= 1 && x <= 7).sort((a, b) => a - b) : d.ngayMoi;
  return {
    bat: r.bat === true || r.bat === 'true',
    soBuoi: so >= 1 && so <= 7 ? so : d.soBuoi,
    ngayMoi: thu.length ? thu : d.ngayMoi,
    hienThi: ['tuan_sau', 'tuan_nay_va_sau', 'n_ngay'].includes(r.hienThi) ? r.hienThi : d.hienThi,
    soNgay: ng >= 1 && ng <= 30 ? ng : d.soNgay,
    moiNgay1: r.moiNgay1 === undefined ? d.moiNgay1 : r.moiNgay1 === true || r.moiNgay1 === 'true',
    moiDauNgay: r.moiDauNgay === undefined ? d.moiDauNgay : r.moiDauNgay === true || r.moiDauNgay === 'true',
  };
}

/** Thứ của một ngày YYYY-MM-DD: 1 = Thứ 2 … 7 = Chủ nhật. */
export const isoDow = (date: string): number => ((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1;
/** Thứ 2 của tuần chứa ngày đó (tuần tính Thứ 2 → Chủ nhật). */
export const weekStart = (date: string): string => addDays(date, -(isoDow(date) - 1));

/** Khoảng ngày học viên được chọn trên link khi bật chọn theo tuần. */
export function bookingWindow(c: WeekCfg, today: string): { from: string; until: string } {
  const ws = weekStart(today);
  if (c.hienThi === 'tuan_sau') return { from: addDays(ws, 7), until: addDays(ws, 13) };
  if (c.hienThi === 'tuan_nay_va_sau') return { from: today, until: addDays(ws, 13) };
  return { from: today, until: addDays(today, c.soNgay) };
}
/** Các tuần (ngày Thứ 2) nằm trong khoảng [from, until]. */
export function weeksIn(from: string, until: string): string[] {
  const out: string[] = [];
  for (let w = weekStart(from); w <= until; w = addDays(w, 7)) out.push(w);
  return out;
}

/**
 * Khoảng ngày của một LINK MỜI đã tạo (gắn theo tin mời, không theo ngày mở link): link theo tuần hết hạn đúng ngày cuối khoảng chọn
 * (Chủ nhật), nên từ ngày hết hạn suy ra khoảng: "chỉ tuần sau" = Thứ 2 → Chủ nhật của tuần đó; "tuần này + tuần sau" = 2 tuần tới ngày hết hạn.
 * Link không theo mẫu đó (link cũ, hạn khác) → null (dùng khoảng tính theo hôm nay).
 */
export function windowFromExp(c: WeekCfg, today: string, exp: string): { from: string; until: string } | null {
  if (c.hienThi === 'n_ngay' || isoDow(exp) !== 7 || exp < today) return null;
  const from = c.hienThi === 'tuan_sau' ? addDays(exp, -6) : addDays(exp, -13);
  return { from: from < today ? today : from, until: exp };
}
