/** Tiện ích ngày/giờ: giờ 24 (HH:MM), ngày YYYY-MM-DD; mọi phép tính ngày dùng UTC giữa trưa để không lệch múi giờ. */
export const pad = (n: number) => String(n).padStart(2, '0');
export const isHM = (t: unknown): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
/** Ngày hợp lệ dạng YYYY-MM-DD (so khớp ngược như valid_date của bản gốc: từ chối 2026-02-30). */
export const isDate = (d: unknown): d is string => { if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; const t = Date.parse(d + 'T12:00:00Z'); return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d; };
export const toMinutes = (t?: string | null): number => { const m = /^(\d{2}):(\d{2})$/.exec(t ?? ''); return m ? +m[1] * 60 + +m[2] : -1; };
export const toClock = (m: number): string => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const noon = (d: string) => new Date(d + 'T12:00:00Z');
export const addDays = (d: string, n: number): string => { const x = noon(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** Thứ trong tuần: 1 = T2 … 7 = CN. */
export const weekdayOf = (d: string): number => { const w = noon(d).getUTCDay(); return w === 0 ? 7 : w; };
export const weekStart = (d: string): string => addDays(d, -(weekdayOf(d) - 1));
export const overlaps = (a1: number, b1: number, a2: number, b2: number) => a1 < b2 && b1 > a2;
/** Giá trị Date để ghi/so sánh với cột DATE của MySQL: nửa đêm UTC (12:00 sẽ làm phép so sánh '=', '>=' với cột DATE sai). */
export const dateToDb = (d: string): Date => new Date(d + 'T00:00:00Z');
export const dbToDate = (d: Date | null | undefined): string => (d ? d.toISOString().slice(0, 10) : '');
const VN = 'Asia/Ho_Chi_Minh';
export function nowVN(now: Date = new Date()): { date: string; minutes: number } {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: VN, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, minutes: +g('hour') * 60 + +g('minute') };
}
/** Tỉ lệ thời gian nằm trong khung ban đêm (18:00 hôm trước – 05:00 sáng hôm sau). */
export function nightFraction(start: string, end: string): number {
  const s = toMinutes(start), e = toMinutes(end);
  if (s < 0 || e <= s) return 0;
  let night = 0;
  for (const [a, b] of [[0, 300], [1080, 1440]]) night += Math.max(0, Math.min(e, b) - Math.max(s, a));
  return night / (e - s);
}
export const norm = (s?: string | null) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
