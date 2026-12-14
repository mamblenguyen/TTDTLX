/**
 * Quy tắc nghiệp vụ lịch học (hàm thuần, không chạm CSDL) – chuyển từ bản WordPress
 * (calendar.php, training-flow.php, staff-rules.php, business-scheduling.php).
 */
import { LICENSE_CLASSES, SESSION_CATEGORIES } from './constants';
import { norm, overlaps, toMinutes, weekdayOf } from './time';

export interface RowSession {
  id: number; label: string; date: string; classId: number | null; teacherId: number | null; vehicleId: number | null;
  start: string; end: string; room?: string | null; studentId?: number | null;
  participants: number[]; excluded: number[]; guests: number[]; attended: number[];
  /** Buổi đường trường (DAT): dùng để xếp sân thô của học viên ở tỉnh vào ngày đã có DAT (ghép rước). */
  dat?: boolean;
}
export interface Candidate { classId: number | null; teacherId: number | null; vehicleId?: number | null; date: string; start: string; end: string; room?: string | null; studentIds: number[] }
export interface StudentCtx { id: number; name: string; classId: number | null; joinedAt?: string | null }

/** Học viên có nằm trong buổi đã có hay không (buổi cả lớp, chọn riêng, loại trừ, khách). */
export function eligible(row: RowSession, st: StudentCtx): boolean {
  if (row.attended.includes(st.id)) return true;
  if (row.excluded.includes(st.id)) return false;
  const guest = row.guests.includes(st.id);
  if (!guest && (row.classId ?? 0) !== (st.classId ?? 0)) return false;
  const parts = [...new Set([...row.participants, ...(row.studentId ? [row.studentId] : [])])];
  if (parts.length) return parts.includes(st.id);
  if (!row.classId && !guest) return false;   // buổi không thuộc lớp nào chỉ dành cho người có tên trong buổi (không phải "cả lớp")
  return !st.joinedAt || !row.date || st.joinedAt <= row.date;
}

/**
 * Xung đột của buổi mới với các buổi đã có trong ngày: giáo viên, xe, phòng không được trùng giờ; lớp chỉ xung đột khi
 * cả hai là buổi cả lớp; học viên không được ở hai buổi cùng lúc. Buổi cũ thiếu giờ hợp lệ giữ tài nguyên cho đến khi hoàn tất.
 */
export function sessionConflicts(c: Candidate, rows: RowSession[], students: Map<number, StudentCtx>): string[] {
  const errors: string[] = [];
  const room = norm(c.room);
  for (const r of rows) {
    const s = toMinutes(r.start), e = toMinutes(r.end);
    const valid = s >= 0 && e > s;
    if (valid && !overlaps(toMinutes(c.start), toMinutes(c.end), s, e)) continue;
    if (c.teacherId && r.teacherId === c.teacherId) errors.push('Giáo viên đã có lịch trùng hoặc chưa đủ giờ tại ' + r.label);
    if (c.vehicleId && r.vehicleId === c.vehicleId) errors.push('Xe đã có lịch trùng hoặc chưa đủ giờ tại ' + r.label);
    if (room && room === norm(r.room)) errors.push('Phòng học đã có lịch trùng tại ' + r.label);
    if (!c.studentIds.length) {
      if ((r.classId ?? 0) === (c.classId ?? 0) && c.classId) errors.push('Lớp đã có lịch trùng hoặc chưa đủ giờ tại ' + r.label);
    } else {
      for (const id of c.studentIds) {
        const st = students.get(id);
        if (st && eligible(r, st)) errors.push(`${st.name} đã có lịch học trùng giờ tại ${r.label}`);
      }
    }
  }
  return [...new Set(errors)];
}

export interface SlotLite { slotType: string; timeFrom: string; timeTo: string; dateFrom: string; dateTo: string; weekdays?: string | null; status?: string; /** khung "bận" suy ra từ Google Sheet (không phải đơn nghỉ) */ busy?: boolean }
/** Các khung đã duyệt áp dụng cho ngày $date (có xét thứ trong tuần). */
export function slotsFor(slots: SlotLite[], date: string): SlotLite[] {
  const dow = weekdayOf(date);
  return slots.filter((s) => (s.status ?? 'approved') === 'approved' && s.dateFrom <= date && s.dateTo >= date
    && (!s.weekdays || s.weekdays.split(',').map(Number).includes(dow)));
}
/** Lỗi lịch rảnh/nghỉ: trùng khung nghỉ hoặc nằm ngoài khung nhận dạy đã khai báo. */
export function availabilityErrors(slots: SlotLite[], date: string, start: string, end: string): string[] {
  const errors: string[] = []; let declared = false, fits = false;
  for (const s of slotsFor(slots, date)) {
    if (s.slotType === 'unavailable' && start < s.timeTo && end > s.timeFrom) errors.push(s.busy ? 'Giáo viên đang bận buổi khác (theo lịch Google Sheet).' : 'Giáo viên đã có lịch nghỉ/không nhận dạy.');
    if (s.slotType === 'available') { declared = true; if (start >= s.timeFrom && end <= s.timeTo) fits = true; }
  }
  if (declared && !fits) errors.push('Buổi học ngoài khung giờ nhận dạy đã khai báo.');
  return [...new Set(errors)];
}

export interface TeacherLite {
  id: number; role: string; workStatus: string; teacherType?: string | null; specialty?: string | null; permitExpiry?: string | null;
  employmentStart?: string | null; employmentEnd?: string | null;
}
export function hangTokens(text?: string | null): string[] {
  const tokens = String(text ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  return LICENSE_CLASSES.filter((h) => tokens.includes(h));
}
/** Điều kiện của giáo viên cho buổi $kind (Lý thuyết | Thực hành) hạng $hang vào ngày $date. */
export function teacherIssues(t: TeacherLite | null | undefined, kind: string, hang: string | null | undefined, date: string): string[] {
  if (!t || !['giao_vien', 'admin'].includes(t.role)) return ['Giáo viên không hợp lệ.'];
  const issues: string[] = [];
  if (t.teacherType && ![kind, 'Cả hai'].includes(t.teacherType)) issues.push('Chuyên môn giáo viên không phù hợp.');
  if (t.workStatus && t.workStatus !== 'Đang làm việc') issues.push('Giáo viên đang tạm ngưng/ngừng công tác.');
  if ((t.employmentStart && date < t.employmentStart) || (t.employmentEnd && date > t.employmentEnd)) issues.push('Ngày dạy ngoài thời gian công tác.');
  if (kind === 'Thực hành') {
    if (t.permitExpiry && t.permitExpiry < date) issues.push('Giấy phép dạy thực hành đã hết hạn tại ngày học.');
    const allowed = String(t.specialty ?? '').split(/[,;\s]+/).filter(Boolean);
    if (hang && allowed.length && !/^(TẤT|TOÀN|ALL)/i.test(String(t.specialty ?? '').trim()) && !allowed.includes(hang)) issues.push('Chuyên môn phải khai báo mã hạng được dạy, phân cách bằng dấu phẩy.');
  }
  return issues;
}

export type OffPart = 'all' | 'sang' | 'chieu' | 'toi';
/** Lịch tắt xe theo ngày: từ ngày – đến ngày, cả ngày hoặc một buổi (Sáng trước 12h, Chiều 12h–17h30, Tối từ 17h30: khớp ba khối giờ 7h30–11h, 13h–17h30, 18h–21h). */
export interface OffRange { from: string; to: string; part: OffPart; reason?: string }
const PART_TIME: Record<Exclude<OffPart, 'all'>, [string, string]> = { sang: ['00:00', '12:00'], chieu: ['12:00', '17:30'], toi: ['17:30', '24:00'] };
export const OFF_PART_LABEL: Record<OffPart, string> = { all: 'cả ngày', sang: 'buổi sáng', chieu: 'buổi chiều', toi: 'buổi tối' };
/** Đọc an toàn danh sách lịch tắt từ dữ liệu xe (bỏ mục sai định dạng). */
export function offRangesOf(raw: unknown): OffRange[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(r?.from)) && /^\d{4}-\d{2}-\d{2}$/.test(String(r?.to)) && String(r.from) <= String(r.to) && ['all', 'sang', 'chieu', 'toi'].includes(String(r?.part ?? 'all')) ? [{ from: String(r.from), to: String(r.to), part: String(r.part ?? 'all') as OffPart, reason: String(r.reason ?? '').slice(0, 200) }] : []);
}
/** Lịch tắt đang chặn xe vào ngày đó (và đúng buổi nếu biết giờ; chưa biết giờ thì chỉ các mục "cả ngày" chặn). */
export function offHit(v: { offRanges?: OffRange[] | null } | null | undefined, date: string, start?: string, end?: string): OffRange | null {
  for (const r of v?.offRanges ?? []) {
    if (date < r.from || date > r.to) continue;
    if (r.part === 'all') return r;
    if (start && end) { const [a, b] = PART_TIME[r.part]; if (start < b && end > a) return r; }
  }
  return null;
}
export interface VehicleLite { plateNumber: string; licenseClass?: string | null; inspectionExpiry?: string | null; insuranceExpiry?: string | null; permitExpiry?: string | null; offRanges?: OffRange[] | null; trainingOff?: boolean }
export function vehicleErrors(v: VehicleLite | null | undefined, classHang: string | null | undefined, date: string, start?: string, end?: string): string[] {
  if (!v) return ['Xe tập lái không hợp lệ.'];
  const e: string[] = [];
  if (v.trainingOff) e.push(`Xe ${v.plateNumber} đang tắt khỏi lịch học (dùng riêng), không xếp được. Hãy chọn xe khác hoặc bật lại xe ở mục Xe tập lái.`);
  const off = offHit(v, date, start, end);
  if (off) e.push(`Xe ${v.plateNumber} tạm tắt ${OFF_PART_LABEL[off.part]} ngày ${date.split('-').reverse().join('/')}${off.reason ? ` (${off.reason})` : ''}, không xếp được. Hãy chọn xe khác.`);
  if (v.inspectionExpiry && v.inspectionExpiry < date) e.push('Xe hết hạn kiểm định tại ngày học.');
  if (v.insuranceExpiry && v.insuranceExpiry < date) e.push('Xe hết hạn bảo hiểm tại ngày học.');
  if (v.permitExpiry && v.permitExpiry < date) e.push('Xe hết hạn giấy phép tập lái tại ngày học.');
  const tokens = hangTokens(v.licenseClass);
  if (tokens.length && classHang && !tokens.includes(classHang)) e.push(`Xe ${v.plateNumber} (hạng ${tokens.join(', ')}) không phù hợp lớp hạng ${classHang}.`);
  return e;
}
/** Đặc điểm xe để tính giờ xe số tự động / xe tải. */
export function vehicleTraits(kind?: string | null, licenseClass?: string | null) {
  const k = String(kind ?? '').toLowerCase();
  return { auto: /tự động|tu dong|\bauto|điện/.test(k), truck: /tải|\btai\b|truck/.test(k) || hangTokens(licenseClass).some((h) => ['C', 'C1', 'CE'].includes(h)) };
}

/** Buổi mô phỏng: nội dung nhắc "đường trường" thì là cảm ứng đường trường, ngược lại cảm ứng sa hình. */
export function simulationCategory(content?: string | null) { return norm(content).includes('đường trường') ? 'cam_ung_duong_truong' : 'cam_ung'; }
export function categoryOf(type: string, content?: string | null, stored?: string | null): string {
  if (stored && SESSION_CATEGORIES[stored]) return stored;
  const c = norm(content);
  switch (type) {
    case 'Lý thuyết': return 'ly_thuyet';
    case 'Mô phỏng': return simulationCategory(content);
    case 'Thi': return 'thi';
    case 'Thực hành':
      if (c.includes('đường trường') || /\bdat\b/.test(c)) return 'duong_truong';
      if (c.includes('thi thử')) return 'thi_thu';
      if (c.includes('sa hình')) return 'sa_hinh';
      if (c.includes('sân thô')) return 'san_tho';
      return 'thuc_hanh';
  }
  return 'khac';
}
export const categoryLabel = (c: string) => SESSION_CATEGORIES[c]?.[0] ?? c;
