import { mins, clock } from './schedule';
import type { PickupItem } from '@/components/schedule/PickupBox';

/** Ngày địa phương (giờ trưa) để tránh lệch múi giờ khi cộng trừ ngày. */
export const parseDate = (v: string): Date => { const a = v.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2], 12); };
export const keyOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (v: string, n: number): string => { const d = parseDate(v); d.setDate(d.getDate() + n); return keyOf(d); };
export const addMonths = (v: string, n: number): string => { const d = parseDate(v), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return keyOf(d); };
export const weekStart = (v: string): string => addDays(v, -((parseDate(v).getDay() + 6) % 7));
export const monthRange = (v: string): [string, string] => { const d = parseDate(v); return [`${v.slice(0, 7)}-01`, keyOf(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12))]; };
export const display = (v: string): string => parseDate(v).toLocaleDateString('vi-VN');

/** Dời một buổi sang ngày/giờ mới giữ nguyên độ dài; null nếu giờ không hợp lệ hoặc vượt nửa đêm. */
export function shift(ev: { start: string; end: string }, date: string, time?: string | null): { ngay: string; gio_bat_dau: string; gio_ket_thuc: string } | null {
  const s = mins(ev.start), e = mins(ev.end), n = time ? mins(time) : s;
  if (s < 0 || e < 0 || n < 0 || e <= s || n + (e - s) > 1439) return null;
  return { ngay: date, gio_bat_dau: clock(n), gio_ket_thuc: clock(n + (e - s)) };
}

export interface DatRideItem { ma_ghep: string; trang_thai: string; gio_don: string; tra_loi?: string; hoc_vien?: string; sdt?: string; diem_don: { ten: string; dia_chi: string; tinh: string; lat: number; lng: number; ghi_chu: string } | null }
export interface CalEvent {
  id: number; date: string; start: string; end: string; type: string; class_id?: number; class_name: string; teacher_id?: number; teacher_name?: string; vehicle_id?: number; vehicle_name?: string;
  location?: string; /** Điểm đến (tỉnh) của buổi DAT; trống = tỉnh mặc định. */ destination?: string; /** Điểm đến tự gán theo tỉnh nơi ở của học viên. */ destination_auto?: boolean; /** Học viên ngoài vùng: nhân viên cần chọn điểm đến. */ can_chon_diem_den?: boolean; /** Buổi ghép có học viên tỉnh khác điểm đến. */ lech_diem_den?: boolean; content?: string; distance?: number; participants?: number[]; student_id?: number; hang?: string[]; category?: string; room?: string; revision?: string; editable?: boolean; attendance_locked?: boolean; attendance_url?: string;
  pickups?: PickupItem[]; pickup_source?: PickupItem[];
  /** Ghép rước DAT của buổi: học viên được đón (nhân viên / thầy thấy tên, SĐT; học viên chỉ thấy lượt của mình). */
  dat_rides?: DatRideItem[];   // thông tin rước: buổi DAT (học viên phải đón) / buổi sân thô, cảm ứng (học viên cần rước)
  adjust_revision?: string; changed?: { at: string; by?: string; parts: string[] }; theory?: boolean; confirm?: { state: string; done: boolean }; student_name?: string; thu?: boolean; pending?: boolean; request_id?: number; kind?: string;
}
export interface CalClass { id: number; name: string; license?: string; location?: string; teachers_th?: number[]; teachers_lt?: number[]; practice_teacher?: number; theory_teacher?: number }
export interface CalStudent { id: number; name: string; phone?: string; cccd?: string; code?: string; hang?: string; class_id: number; prog?: Record<string, { have: number; need: number; unit: string }>; done?: Record<string, number> }
export interface CalConfig {
  events: CalEvent[]; date: string; today: string; from: string; to: string; student: boolean; admin: boolean; token: string; initial_event: number; initial_view: 'month' | 'week' | 'day';
  class_filter: number | string; teacher_filter: number | string; vehicle_filter: number | string; type_filter: string;
  classes: CalClass[]; teachers: { id: number; name: string; type?: string }[]; vehicles: { id: number; name: string; off?: boolean }[]; students: CalStudent[]; practice_categories: Record<string, string>; /** Tỉnh chọn làm điểm đến buổi DAT (Ghép rước DAT → Cài đặt). */ destinations?: string[]; destination_default?: string;
}
export const TYPE_CLS: Record<string, string> = { 'Lý thuyết': 'border-emerald-300 bg-emerald-100 text-emerald-950', 'Thực hành': 'border-blue-300 bg-blue-100 text-blue-950', Thi: 'border-rose-300 bg-rose-100 text-rose-950' };
/** Mỗi loại buổi học một màu và một tên riêng để nhìn lịch là biết ngay đó là buổi gì. */
export const KIND_LIST: { key: string; label: string; cls: string; dot: string }[] = [
  { key: 'ly_thuyet_online', label: 'Lý thuyết online', cls: 'border-emerald-400 bg-emerald-100 text-emerald-950', dot: 'bg-emerald-500' },
  { key: 'ly_thuyet_offline', label: 'Lý thuyết trực tiếp', cls: 'border-teal-400 bg-teal-100 text-teal-950', dot: 'bg-teal-500' },
  { key: 'san_tho', label: 'Sân thô', cls: 'border-orange-400 bg-orange-100 text-orange-950', dot: 'bg-orange-500' },
  { key: 'sa_hinh', label: 'Sa hình', cls: 'border-blue-400 bg-blue-100 text-blue-950', dot: 'bg-blue-500' },
  { key: 'duong_truong', label: 'Đường trường (DAT)', cls: 'border-violet-400 bg-violet-100 text-violet-950', dot: 'bg-violet-500' },
  { key: 'thi_thu', label: 'Thi thử', cls: 'border-pink-400 bg-pink-100 text-pink-950', dot: 'bg-pink-500' },
  { key: 'cam_ung', label: 'Cảm ứng (mô phỏng)', cls: 'border-cyan-400 bg-cyan-100 text-cyan-950', dot: 'bg-cyan-500' },
  { key: 'thi', label: 'Thi', cls: 'border-rose-400 bg-rose-100 text-rose-950', dot: 'bg-rose-500' },
  { key: 'khac', label: 'Khác', cls: 'border-amber-300 bg-amber-100 text-amber-950', dot: 'bg-amber-500' },
];
export function kindOf(e: { type: string; category?: string; theory?: boolean; content?: string }): { key: string; label: string; cls: string; dot: string } {
  const c = e.category ?? '';
  let key = 'khac';
  if (c === 'ly_thuyet' || e.type === 'Lý thuyết' || e.theory) key = /online/i.test(e.content ?? '') ? 'ly_thuyet_online' : 'ly_thuyet_offline';
  else if (c === 'san_tho' || c === 'sa_hinh' || c === 'duong_truong' || c === 'thi_thu') key = c;
  else if (c === 'cam_ung' || c === 'cam_ung_duong_truong' || e.type === 'Mô phỏng') key = 'cam_ung';
  else if (c === 'thi' || e.type === 'Thi') key = 'thi';
  return KIND_LIST.find((k) => k.key === key) ?? KIND_LIST[KIND_LIST.length - 1];
}
export const typeCls = (t: string): string => TYPE_CLS[t] ?? 'border-amber-300 bg-amber-100 text-amber-950';
