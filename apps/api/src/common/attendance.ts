/** Điểm danh buổi học (port của attendance-ui.php + biz_attendance_validate): thuần hàm để kiểm thử. */
import { createHash } from 'crypto';
import { toCents } from './person';
import { toMinutes } from './time';

export const RESULT_OPTIONS: [string, string][] = [['dat', 'Đạt'], ['can_luyen', 'Cần luyện thêm'], ['chua_dat', 'Chưa đạt']];
export interface SessionLite { type: string; date: string; start: string; end: string; km: number; category?: string | null }
/** Buổi nhóm (sân thô): mỗi học viên có mặt được tính đủ thời lượng buổi, không chia nhau. */
export const isGroupPractice = (s: { type: string; category?: string | null }) => s.type === 'Thực hành' && s.category === 'san_tho';
/** Buổi chạy đường trường (DAT): giáo viên báo cáo giờ, km, giờ chạy tối và đính kèm ảnh phiên chạy. */
export const isDatSession = (s: { type: string; category?: string | null }) => s.type === 'Thực hành' && s.category === 'duong_truong';
export const DAT_MAX_PHOTOS = 10;
/** Buổi DAT chạy theo phiên thực tế (3, 4, 5 giờ… tùy sức khỏe học viên): giờ thực học không bị giới hạn bởi giờ đã xếp, chỉ chặn ở mức này. */
export const DAT_MAX_HOURS = 8;
export const hoursBetween = (s?: string | null, e?: string | null) => { const a = toMinutes(s), b = toMinutes(e); return a >= 0 && b > a ? (b - a) / 60 : 0; };
export const rosterRevision = (ids: number[]) => createHash('sha256').update(JSON.stringify([...ids].sort((a, b) => a - b))).digest('hex');
/** Buổi đã kết thúc (ngày + giờ kết thúc không sau thời điểm hiện tại) và có giờ hợp lệ. */
export const sessionEnded = (s: SessionLite, now: { date: string; time: string }) => hoursBetween(s.start, s.end) > 0 && `${s.date} ${s.end}` <= `${now.date} ${now.time}`;

/** Gợi ý giờ/km: chỉ gợi ý khi chắc chắn (thực hành nhiều người thì để trống). */
export function attendanceDefaults(s: SessionLite, memberCount: number, saved: { hours: number; km: number } | null, anyAttendance: boolean): { hours: number | ''; km: number | '' } {
  if (saved) return saved;
  const empty: { hours: number | ''; km: number | '' } = { hours: '', km: '' };
  if (anyAttendance) return empty;
  const practical = s.type === 'Thực hành';
  if (practical && memberCount !== 1 && !isGroupPractice(s)) return empty;
  const d = hoursBetween(s.start, s.end);
  empty.hours = d > 0 ? Math.round(d * 100) / 100 : '';
  if (practical && s.km > 0 && !isGroupPractice(s)) empty.km = s.km;
  return empty;
}

export interface Entry { id: number; status: string; hours: string; km: string; /** giờ chạy tối (chỉ buổi DAT; không gửi = tự tính theo giờ buổi) */ night?: string }
export type Valid = { error: string } | { rows: Map<number, { status: string; hours: number; km: number; night: number | null }> };
/** biz_attendance_validate: kiểm tra từng dòng rồi tổng giờ/km. `eligibleErr(id)` trả lý do học viên không thuộc buổi (hoặc null). */
export function validateAttendance(s: SessionLite, now: { date: string; time: string }, entries: Entry[], old: number[], eligibleErr: (id: number) => string | null): Valid {
  const duration = hoursBetween(s.start, s.end);
  if (!(duration > 0 && sessionEnded(s, now))) return { error: 'Chỉ điểm danh buổi đã diễn ra, có giờ hợp lệ.' };
  if (!entries.length) return { error: 'Cần nhập danh sách điểm danh.' };
  const rows = new Map<number, { status: string; hours: number; km: number; night: number | null }>();
  let sumh = 0, sumkm = 0;
  for (const e of entries) {
    const bad = eligibleErr(e.id); if (bad) return { error: bad };
    if (!['co_mat', 'vang'].includes(e.status)) return { error: 'Trạng thái điểm danh không hợp lệ.' };
    const conv = (v: string) => { if (e.status === 'vang') return 0; const c = toCents(v === '' ? '0' : v) as any; return c.ok ? c.value / 100 : NaN; };
    const h = conv(e.hours), km = conv(e.km);
    if (Number.isNaN(h) || Number.isNaN(km)) return { error: 'Số tiền không hợp lệ.' };
    const hourCap = isDatSession(s) ? DAT_MAX_HOURS : duration;   // DAT: tối đa 8 giờ, giáo viên tự chốt theo phiên chạy
    if (!(h <= hourCap + 0.001 && (e.status === 'co_mat' || (h === 0 && km === 0)))) return { error: isDatSession(s) ? `Giờ thực học buổi DAT tối đa ${DAT_MAX_HOURS} giờ, hoặc học viên vắng còn được cộng giờ/km.` : 'Giờ vượt thời lượng hoặc học viên vắng còn được cộng giờ/km.' };
    if (s.type !== 'Thực hành' && km !== 0) return { error: 'Chỉ thực hành mới ghi quãng đường.' };
    let night: number | null = null;
    if (isDatSession(s) && e.night !== undefined) {
      night = conv(e.night);
      if (Number.isNaN(night) || night < 0) return { error: 'Giờ chạy tối không hợp lệ.' };
      if (night > h + 0.001) return { error: 'Giờ chạy tối không được lớn hơn giờ thực học.' };
    }
    rows.set(e.id, { status: e.status, hours: h, km, night }); sumh += h; sumkm += km;
  }
  for (const id of old) if (!rows.has(id)) return { error: 'Không được bỏ mất điểm danh cũ; cần ghi trạng thái mới.' };
  if (s.type === 'Thực hành' && !isGroupPractice(s)) {
    if (!isDatSession(s) && sumh > duration + 0.001) return { error: `Tổng giờ của các học viên vượt thời lượng buổi (${duration} giờ).` };
    if (sumkm > Math.max(s.km, sumh * 120) + 0.001) return { error: 'Số km quá lớn so với số giờ thực học (tối đa 120 km/giờ). Hãy kiểm tra lại.' };
  }
  return { rows };
}
