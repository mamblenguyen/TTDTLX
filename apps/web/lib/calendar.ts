import { mins, clock } from './schedule';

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

export interface CalEvent {
  id: number; date: string; start: string; end: string; type: string; class_id?: number; class_name: string; teacher_id?: number; teacher_name?: string; vehicle_id?: number; vehicle_name?: string;
  location?: string; content?: string; distance?: number; participants?: number[]; category?: string; room?: string; revision?: string; editable?: boolean; attendance_locked?: boolean; attendance_url?: string;
  adjust_revision?: string; changed?: { at: string; by?: string; parts: string[] }; theory?: boolean; confirm?: { state: string; done: boolean }; student_name?: string; pending?: boolean; request_id?: number; kind?: string;
}
export interface CalClass { id: number; name: string; license?: string; location?: string; teachers_th?: number[]; teachers_lt?: number[]; practice_teacher?: number; theory_teacher?: number }
export interface CalStudent { id: number; name: string; class_id: number; prog?: Record<string, { have: number; need: number; unit: string }>; done?: Record<string, number> }
export interface CalConfig {
  events: CalEvent[]; date: string; today: string; from: string; to: string; student: boolean; admin: boolean; token: string; initial_event: number; initial_view: 'month' | 'week' | 'day';
  class_filter: number | string; teacher_filter: number | string; vehicle_filter: number | string; type_filter: string;
  classes: CalClass[]; teachers: { id: number; name: string; type?: string }[]; vehicles: { id: number; name: string; off?: boolean }[]; students: CalStudent[]; practice_categories: Record<string, string>;
}
export const TYPE_CLS: Record<string, string> = { 'Lý thuyết': 'border-emerald-300 bg-emerald-100 text-emerald-950', 'Thực hành': 'border-blue-300 bg-blue-100 text-blue-950', Thi: 'border-rose-300 bg-rose-100 text-rose-950' };
export const typeCls = (t: string): string => TYPE_CLS[t] ?? 'border-amber-300 bg-amber-100 text-amber-950';
