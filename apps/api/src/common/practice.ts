/** Xếp thực hành sau lý thuyết: tính phần còn thiếu theo nội dung học và gợi ý giờ rảnh (thầy + xe + học viên). Hàm thuần, không đụng CSDL. */
import { RowSession, SlotLite, StudentCtx, TeacherLite, VehicleLite, availabilityErrors, sessionConflicts, teacherIssues, vehicleErrors } from './rules';
import type { ProgressItem } from './progress';

/** Hạng mục thực hành theo dõi trong danh sách chờ. */
export const PRACTICE_LOAI = ['sa_hinh', 'duong_truong', 'ban_dem', 'xe_tu_dong', 'xe_tai', 'cam_ung', 'thi_thu'] as const;
/** Hạng mục xếp được buổi trực tiếp từ gợi ý. */
export const SUGGEST_CATEGORIES = ['sa_hinh', 'duong_truong'] as const;
export type SuggestCategory = (typeof SUGGEST_CATEGORIES)[number];

export interface Need { loai: string; label: string; sessions: number; km: number; hours: number; text: string }
const r1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => String(r1(n)).replace('.', ',');

/** Phần còn thiếu của các mục thực hành BẮT BUỘC (rỗng = đã đủ thực hành). */
export function practiceNeeds(items: ProgressItem[]): Need[] {
  const out: Need[] = [];
  for (const p of items) {
    const row = p.row;
    if (!(PRACTICE_LOAI as readonly string[]).includes(row.loai) || !row.bat_buoc || !p.tracked || p.ok) continue;
    const left = Math.max(0, row.so_luong - p.value), hoursLeft = row.gio_kem ? Math.max(0, row.gio_kem - p.hours) : 0;
    const need: Need = { loai: row.loai, label: row.ten, sessions: 0, km: 0, hours: 0, text: '' };
    const parts: string[] = [];
    if (row.don_vi === 'buoi' && left > 0) { need.sessions = Math.ceil(left); parts.push(`${need.sessions} buổi`); }
    if (row.don_vi === 'km' && left > 0) { need.km = r1(left); parts.push(`${fmt(left)} km`); }
    if (row.don_vi === 'gio' && left > 0) { need.hours = r1(left); parts.push(`${fmt(left)} giờ`); }
    if (row.don_vi === 'ngay' && left > 0) parts.push(`${Math.ceil(left)} ngày`);
    if (hoursLeft > 0) { need.hours = r1(Math.max(need.hours, hoursLeft)); parts.push(`${fmt(hoursLeft)} giờ`); }
    if (!parts.length) continue;
    need.text = `${row.ten}: còn ${parts.join(' · ')}`;
    out.push(need);
  }
  return out;
}

/** Nội dung nhắc học viên phần còn thiếu. */
export function needsMessage(needs: Need[], upcoming: number): string {
  if (!needs.length) return 'Bạn đã đủ các nội dung thực hành bắt buộc.';
  return ['Phần thực hành bạn còn thiếu:', ...needs.map((n) => '• ' + n.text), upcoming ? `Bạn đã có ${upcoming} buổi thực hành sắp tới.` : 'Trung tâm sẽ liên hệ xếp lịch thực hành cho bạn.'].join('\n');
}

export interface Suggestion { date: string; start: string; end: string; teacherId: number; teacherName: string; vehicleId: number; plate: string; night: boolean; auto: boolean }
export interface SuggestInput {
  days: string[];                                       // các ngày xét, theo thứ tự
  durationMin: number;                                  // thời lượng buổi
  startTimes: string[];                                 // giờ bắt đầu thử, theo thứ tự ưu tiên
  classId: number; classHang: string | null;
  student: StudentCtx;
  teachers: (TeacherLite & { name: string })[];          // thứ tự = ưu tiên (thầy của lớp trước)
  vehicles: (VehicleLite & { id: number; auto: boolean })[];
  rowsByDay: Record<string, RowSession[]>;              // các buổi đã có trong ngày (kiểm tra trùng)
  slotsByTeacherDay: Record<string, SlotLite[]>;        // khóa `${teacherId}|${date}`
  preferAuto?: boolean;                                 // còn thiếu giờ xe số tự động → ưu tiên xe tự động
  limit?: number; perDay?: number;
}
const toMin = (t: string) => { const m = /^(\d{2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : -1; };
const toHM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Buổi có phần lớn thời gian sau 18:00 thì tính là buổi tối (giúp đủ giờ chạy ban đêm). */
export const isNight = (start: string, end: string) => toMin(end) - 18 * 60 >= (toMin(end) - toMin(start)) / 2;

/**
 * Gợi ý buổi thực hành: mỗi ngày, mỗi giờ bắt đầu, lấy thầy (ưu tiên thầy của lớp) và xe đầu tiên không vướng: lịch nghỉ / ngoài
 * khung nhận dạy, trùng buổi khác của thầy / xe / học viên, điều kiện thầy (giấy phép, chuyên môn) và xe (hạn kiểm định, bảo hiểm, hạng).
 */
export function suggestSlots(i: SuggestInput): Suggestion[] {
  const out: Suggestion[] = [], limit = i.limit ?? 10, perDay = i.perDay ?? 2;
  const vehicles = i.preferAuto ? [...i.vehicles].sort((a, b) => Number(b.auto) - Number(a.auto)) : i.vehicles;
  const students = new Map([[i.student.id, i.student]]);
  for (const date of i.days) {
    let today = 0;
    const rows = i.rowsByDay[date] ?? [];
    const okTeachers = i.teachers.filter((t) => !teacherIssues(t, 'Thực hành', i.classHang, date).length);
    const okVehicles = vehicles.filter((v) => !vehicleErrors(v, i.classHang, date).length);
    for (const start of i.startTimes) {
      if (today >= perDay || out.length >= limit) break;
      const s = toMin(start), e = s + i.durationMin;
      if (s < 0 || e > 23 * 60) continue;
      const end = toHM(e);
      // học viên đã có buổi trùng giờ thì bỏ giờ này
      if (sessionConflicts({ classId: i.classId, teacherId: null, vehicleId: null, date, start, end, studentIds: [i.student.id] }, rows, students).length) continue;
      let found: Suggestion | null = null;
      for (const t of okTeachers) {
        if (availabilityErrors(i.slotsByTeacherDay[`${t.id}|${date}`] ?? [], date, start, end).length) continue;
        if (sessionConflicts({ classId: i.classId, teacherId: t.id, vehicleId: null, date, start, end, studentIds: [i.student.id] }, rows, students).length) continue;
        const v = okVehicles.find((x) => !sessionConflicts({ classId: i.classId, teacherId: t.id, vehicleId: x.id, date, start, end, studentIds: [i.student.id] }, rows, students).length);
        if (!v) continue;
        found = { date, start, end, teacherId: t.id, teacherName: t.name, vehicleId: v.id, plate: v.plateNumber, night: isNight(start, end), auto: v.auto };
        break;
      }
      if (found) { out.push(found); today++; }
    }
    if (out.length >= limit) break;
  }
  return out;
}

/** Các giờ bắt đầu thử: ban ngày 07:00–17:00 mỗi giờ; cần chạy ban đêm thì thêm 18:00, 19:00 và ưu tiên trước. */
export function startTimesFor(night: boolean): string[] {
  const day = ['07:00', '08:00', '09:00', '10:00', '13:00', '14:00', '15:00', '16:00', '17:00'];
  return night ? ['18:00', '19:00', ...day] : day;
}
