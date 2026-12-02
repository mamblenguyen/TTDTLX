/**
 * Rước học viên ở tỉnh – quy tắc thuần hàm (không đụng CSDL) để kiểm thử.
 * Chuyến rước luôn ghép vào một buổi DAT có sẵn của thầy trong đúng ngày; hệ thống không tạo chuyến rước riêng
 * và không tự dời buổi DAT đã báo học viên.
 */
import { toMinutes } from './time';

export type PickupKind = 'san_tho' | 'cam_ung' | 'thi';
export const PICKUP_KIND_LABEL: Record<PickupKind, string> = { san_tho: 'Sân thô', cam_ung: 'Cảm ứng', thi: 'Thi' };
/** Thời gian rước cộng vào buổi DAT: giới hạn hợp lý khi nhập tay. */
export const PICKUP_MIN = 15, PICKUP_MAX = 360, PICKUP_DEFAULT = 90;

/** Học viên có tỉnh = ở xa, cần rước. */
/** Tên thầy/cô kèm danh xưng, không thêm "Thầy" nếu tên đã có sẵn danh xưng. */
export const teacherTitle = (name: string): string => (/^(Thầy|Cô)\s/i.test(String(name).trim()) ? String(name).trim() : 'Thầy ' + String(name).trim());
export const needsPickup = (province: unknown): boolean => String(province ?? '').trim().length > 0;
export const cleanProvince = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);

/** Hạng mục buổi học nào cần rước: sân thô và cảm ứng (lý thuyết, sa hình, DAT thì không). */
export function pickupKindOfSession(s: { type: string; category?: string | null }): PickupKind | null {
  if (s.category === 'san_tho') return 'san_tho';
  if (s.type === 'Mô phỏng' && (s.category === 'cam_ung' || s.category === 'cam_ung_duong_truong')) return 'cam_ung';
  return null;
}

export function normExtra(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : PICKUP_DEFAULT;
}
export const extraError = (n: number): string | null => (n < PICKUP_MIN || n > PICKUP_MAX ? `Thời gian đi rước phải từ ${PICKUP_MIN} đến ${PICKUP_MAX} phút.` : null);

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Giờ kết thúc mới sau khi cộng (delta > 0) hoặc bớt (delta < 0) phút; null nếu vượt 23:59 hoặc không còn sau giờ bắt đầu. */
export function shiftEnd(start: string, end: string, delta: number): string | null {
  const s = toMinutes(start), e = toMinutes(end);
  if (s < 0 || e < 0) return null;
  const n = e + delta;
  return n <= s || n > 23 * 60 + 59 ? null : hm(n);
}

const dmy = (d: string) => d.split('-').reverse().join('/');
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const wd = (d: string) => WD[new Date(d + 'T12:00:00Z').getUTCDay()];

export interface PickupLine { studentName: string; kind: PickupKind; address: string; phone?: string }

/** Tin cho học viên được rước. */
export function studentPickupMessage(p: { kind: PickupKind; date: string; teacherName: string; address: string; extra: number; start: string }): { title: string; message: string } {
  return {
    title: 'Lịch rước học viên',
    message: [`Trung tâm sẽ rước bạn để đi ${PICKUP_KIND_LABEL[p.kind].toLowerCase()} ngày ${wd(p.date)} ${dmy(p.date)}.`, `Điểm đón: ${p.address}.`, p.teacherName ? `Giáo viên phụ trách: ${teacherTitle(p.teacherName)}.` : '', 'Vui lòng giữ điện thoại, thầy sẽ liên hệ khi đến.'].filter(Boolean).join('\n'),
  };
}
/** Tin cho thầy: danh sách người cần rước trong buổi DAT. */
export function teacherPickupMessage(date: string, start: string, end: string, lines: PickupLine[]): { title: string; message: string } {
  return {
    title: `Buổi DAT kèm rước (${lines.length} học viên)`,
    message: [`Buổi DAT ${wd(date)} ${dmy(date)} ${start}–${end} có đi rước học viên. Thầy tự sắp tuyến cho hợp lý:`, ...lines.map((l) => `• ${l.studentName} (${PICKUP_KIND_LABEL[l.kind]}) – ${l.address}${l.phone ? ' · ' + l.phone : ''}`)].join('\n'),
  };
}
