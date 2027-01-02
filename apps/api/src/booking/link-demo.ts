/**
 * Bản xem mẫu của trang đăng ký bằng link (`?t=demo`), để đơn vị duyệt mẫu tin (Zalo ZBS) luôn mở được.
 * Toàn bộ là dữ liệu giả dựng tại chỗ: KHÔNG đọc, KHÔNG ghi cơ sở dữ liệu, không hết hạn.
 */
import { SAN_THO_BLOCKS } from '../common/practice';
import { addDays, isDate, nowVN } from '../common/time';
import { SETTINGS } from './booking.service';

export const DEMO_TOKEN = 'demo';
const NOTE = 'Đây là trang mẫu: thông tin chỉ để minh họa, đăng ký ở đây không được lưu.';

const horizon = () => { const today = nowVN().date; return { today, until: addDays(today, SETTINGS.linkHorizonDays) }; };
const itemsOf = (date: string) => SAN_THO_BLOCKS.map((b) => ({
  start: b.start as string, end: b.end as string, night: b.key === 'toi',
  options: [{ slot: `0|0|${date}|${b.start}|${b.end}`, teacher: 'Giáo viên Mẫu', group: false }],
}));

export function demoInfo(cat: string) {
  return { name: 'Học viên Mẫu', state: 'open' as const, message: '', note: NOTE, ...horizon(), duration: cat === 'san_tho' ? 120 : 0, pending: [] as any[], auto: false, maxPick: 3, maxReason: '' as const };
}

/** Trang "Chọn tiếp" mẫu: hai nút dẫn tới hai trang đăng ký mẫu. */
export function demoChonTiep() {
  return { name: 'Học viên Mẫu', mau: true, note: 'Đây là trang mẫu: thông tin chỉ để minh họa.', da_hoc: 4, toi_thieu: 4, toi_da: 6, da_chuyen_dat: false, zalo_oa: null,
    san_tho: { mo: true, ly_do: '', nhan: 'Chọn lịch sân thô buổi 5', duong_dan: '/admin/dang-ky-san-tho?t=demo' }, dat: { mo: true, ly_do: '', nhan: 'Đăng ký học DAT', duong_dan: '/admin/dang-ky-dat?t=demo' } };
}

export function demoCalendar(from: string, to: string) {
  return { from, to, events: [] as any[] };
}

export function demoSlots(cat: string, date: string) {
  const { today, until } = horizon(), open = date >= today && date <= until;
  return { cat, date, duration: cat === 'san_tho' ? 120 : 0, message: open ? '' : 'Ngày này không còn giờ trống.', items: open ? itemsOf(date) : [] };
}

export function demoDays(cat: string, from: string, to?: string) {
  const { today, until } = horizon(), start = isDate(from) && from >= today ? from : today;
  const last = isDate(to ?? '') && to! >= start && to! < until ? to! : until;
  const days: { date: string; items: ReturnType<typeof itemsOf> }[] = [];
  for (let d = start; d <= last; d = addDays(d, 1)) days.push({ date: d, items: itemsOf(d) });
  return { cat, duration: cat === 'san_tho' ? 120 : 0, today, until, days, next: null };
}

export function demoBookParts(partsIn: unknown) {
  const keys = (Array.isArray(partsIn) ? partsIn : []).slice(0, 10).map((x) => String(x ?? ''));
  const results = keys.map((key) => {
    const b = SAN_THO_BLOCKS.find((x) => x.key === key.split('|')[1]);
    return { key, ok: !!b, official: false, start: b?.start ?? '', end: b?.end ?? '', message: b ? 'Trang mẫu: đăng ký không được lưu.' : 'Buổi đăng ký không hợp lệ.' };
  });
  return { auto: false, results, ok: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length };
}

export const demoBook = () => ({ message: 'Trang mẫu: đăng ký không được lưu.' });

export function demoBookMany(slotsIn: unknown) {
  const results = (Array.isArray(slotsIn) ? slotsIn : []).slice(0, 10).map((x) => ({ slot: String(x ?? ''), ok: true, message: demoBook().message }));
  return { results, ok: results.length, fail: 0 };
}
