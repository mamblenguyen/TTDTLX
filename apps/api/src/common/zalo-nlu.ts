/**
 * Đọc câu tự do của học viên ("tôi học sa hình vào ngày 18/12 lúc 9h") theo LUẬT, không dùng AI.
 * Chỉ RÚT RA môn, ngày, giờ. Việc có xếp được hay không do hệ thống kiểm tra bằng đúng quy tắc cũ, và bot luôn hỏi xác nhận trước khi tạo đề nghị.
 */
import { addDaysStr, plain } from './zalo-bot';

export interface ParsedSchedule {
  /** Có nhận ra ít nhất một thông tin (môn, ngày hoặc giờ). */
  found: boolean;
  /** san_tho | sa_hinh | duong_truong | thi_thu */
  cat?: string;
  /** YYYY-MM-DD */
  date?: string;
  /** invalid: ngày không có thật (30/02); past: đã qua. */
  dateIssue?: 'invalid' | 'past';
  /** HH:MM */
  time?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const validYmd = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
/** Thứ trong tuần kiểu Việt Nam: Thứ 2 = 0 … Chủ nhật = 6. */
const dowMon = (date: string) => (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7;

function parseCategory(raw: string, t: string): string | undefined {
  if (/\bsa ?hinh\b/.test(t)) return 'sa_hinh';
  if (/\bsan ?tho\b/.test(t)) return 'san_tho';
  if (/\bthi ?thu\b/.test(t)) return 'thi_thu';
  // "dat" không dấu trùng với "đặt" nên chỉ nhận chữ DAT viết hoa, hoặc cụm rõ nghĩa
  if (/duong ?truong|chay dat\b/.test(t) || /(?<![\p{L}])DAT(?![\p{L}])/u.test(raw)) return 'duong_truong';
  return undefined;
}

function parseDate(t: string, today: string): { date?: string; issue?: 'invalid' | 'past' } {
  const [ty, tm] = [+today.slice(0, 4), +today.slice(5, 7)];
  // 18/12, 18-12, 18.12, 18/12/2026, 18/12/26
  let m = /(?<!\d)(\d{1,2})\s*[/\-.]\s*(\d{1,2})(?:\s*[/\-.]\s*(\d{4}|\d{2}))?(?![\d])/.exec(t);
  let day: number | null = null, mon: number | null = null, year: number | null = null;
  if (m) { day = +m[1]; mon = +m[2]; year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null; }
  else if ((m = /ngay\s*(\d{1,2})\s*thang\s*(\d{1,2})(?:\s*nam\s*(\d{4}))?/.exec(t))) { day = +m[1]; mon = +m[2]; year = m[3] ? +m[3] : null; }
  if (day !== null && mon !== null) {
    if (mon < 1 || mon > 12 || day < 1 || day > 31) return { issue: 'invalid' };
    if (year !== null) { if (!validYmd(year, mon, day)) return { issue: 'invalid' }; const d = ymd(year, mon, day); return d < today ? { date: d, issue: 'past' } : { date: d }; }
    // không ghi năm: năm nay; nếu tháng đã qua (ví dụ nói "5/1" vào tháng 12) thì hiểu là năm sau
    let y = ty; if (mon < tm) y = ty + 1;
    if (!validYmd(y, mon, day)) return { issue: 'invalid' };
    const d = ymd(y, mon, day); return d < today ? { date: d, issue: 'past' } : { date: d };
  }
  // chỉ có "ngày 18": tháng này, hoặc tháng sau nếu đã qua
  if ((m = /ngay\s*(\d{1,2})(?![\d/h:.-])(?!\s*(?:thang|\/))/.exec(t))) {
    const dd = +m[1]; if (dd < 1 || dd > 31) return { issue: 'invalid' };
    let y = ty, mo = tm;
    if (ymd(y, mo, dd) < today) { mo += 1; if (mo > 12) { mo = 1; y += 1; } }
    return validYmd(y, mo, dd) ? { date: ymd(y, mo, dd) } : { issue: 'invalid' };
  }
  if (/\bhom nay\b/.test(t)) return { date: today };
  if (/\bngay kia\b/.test(t)) return { date: addDaysStr(today, 2) };
  if (/\bngay mai\b|\bmai\b/.test(t)) return { date: addDaysStr(today, 1) };
  // thứ 2…thứ 7, chủ nhật (kèm "tuần này", "tuần sau/tới")
  const w = /\bthu\s*([2-7])\b/.exec(t), cn = /\bchu nhat\b/.test(t);
  if (w || cn) {
    const target = cn ? 6 : +w![1] - 2, nextWeek = /tuan (sau|toi)/.test(t), thisWeek = /tuan nay/.test(t), mon0 = dowMon(today);
    if (nextWeek) return { date: addDaysStr(today, 7 - mon0 + target) };
    if (thisWeek) { const d = addDaysStr(today, target - mon0); return d < today ? { date: d, issue: 'past' } : { date: d }; }
    let delta = target - mon0; if (delta < 1) delta += 7;   // lần gần nhất kể từ ngày mai
    return { date: addDaysStr(today, delta) };
  }
  return {};
}

function parseTime(raw: string, t: string): string | undefined {
  // Bỏ dấu thì "tối" trùng "tôi" (đại từ) và "sáng" trùng "sang" ("đổi sang"): chỉ nhận khi viết có dấu, hoặc đứng ngay sau giờ ("9h toi").
  const lower = raw.toLowerCase(), after = (w: string) => new RegExp('\\d\\s*(?:h|g|gio)\\s*(?:\\d{2})?\\s*' + w + '(?![a-z])').test(t);
  const pm = /\bchieu\b/.test(t) || /(?<![\p{L}])tối(?![\p{L}])/u.test(lower) || after('toi');
  const am = /(?<![\p{L}])sáng(?![\p{L}])/u.test(lower) || after('sang');
  let h: number | null = null, mi = 0, hit = false;
  // 9h, 9h30, 9:30, 9 giờ, 9g, 9h rưỡi. Đơn vị phải đứng riêng (không dính chữ khác như "12 hoc").
  const m = /(?<!\d)(\d{1,2})\s*(?:h(?![a-z])|g(?![a-z])|gio(?![a-z])|:)\s*(?:(\d{2})(?!\d)|(ruoi))?/.exec(t);
  if (m) { h = +m[1]; hit = true; if (m[2]) mi = +m[2]; else if (m[3]) mi = 30; }
  else { const n = /\bluc\s*(\d{1,2})(?![\d/:.hg-])/.exec(t); if (n) { h = +n[1]; hit = true; } }
  if (!hit || h === null || h > 23 || mi > 59) return undefined;
  if (pm && h < 12) h += 12;
  else if (am && h === 12) h = 0;
  else if (!pm && !am && h >= 1 && h <= 5) h += 12;   // "2h" trong giờ học hiểu là 14:00
  return `${pad(h)}:${pad(mi)}`;
}

/** `today`: ngày hiện tại (giờ Việt Nam) dạng YYYY-MM-DD. */
export function parseSchedule(text: string, today: string): ParsedSchedule {
  const raw = String(text ?? ''), t = plain(raw);
  const out: ParsedSchedule = { found: false };
  const cat = parseCategory(raw, t); if (cat) out.cat = cat;
  const d = parseDate(t, today); if (d.date) out.date = d.date; if (d.issue) out.dateIssue = d.issue;
  const time = parseTime(raw, t); if (time) out.time = time;
  out.found = !!(out.cat || out.date || out.dateIssue || out.time);
  return out;
}
