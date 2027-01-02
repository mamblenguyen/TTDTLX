/** Xếp thực hành sau lý thuyết: tính phần còn thiếu theo nội dung học và gợi ý giờ rảnh (thầy + xe + học viên). Hàm thuần, không đụng CSDL. */
import { loiOSo } from './moc-nhac';
import { WEEK_CFG_DEFAULT, WeekCfg, normalizeWeekCfg } from './week-booking';
import { RowSession, SlotLite, StudentCtx, TeacherLite, VehicleLite, availabilityErrors, sessionConflicts, teacherIssues, vehicleErrors, offHit } from './rules';
import type { ProgressItem } from './progress';

/** Hạng mục thực hành theo dõi trong danh sách chờ. */
export const PRACTICE_LOAI = ['sa_hinh', 'duong_truong', 'ban_dem', 'xe_tu_dong', 'xe_tai', 'cam_ung', 'thi_thu'] as const;
/** Hạng mục xếp được buổi trực tiếp từ gợi ý. */
export const SUGGEST_CATEGORIES = ['san_tho', 'sa_hinh', 'duong_truong', 'thi_thu'] as const;
export type SuggestCategory = (typeof SUGGEST_CATEGORIES)[number];

export interface Need { loai: string; label: string; sessions: number; km: number; hours: number; text: string }
const r1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => String(r1(n)).replace('.', ',');

/** Phần còn thiếu của các mục thực hành BẮT BUỘC (rỗng = đã đủ thực hành). `kem`: các mục không bắt buộc cũng lấy (nhân viên chủ động xếp sa hình). */
export function practiceNeeds(items: ProgressItem[], kem: readonly string[] = []): Need[] {
  const out: Need[] = [];
  for (const p of items) {
    const row = p.row;
    if (!(PRACTICE_LOAI as readonly string[]).includes(row.loai) || (!row.bat_buoc && !kem.includes(row.loai)) || !p.tracked || p.ok) continue;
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
  /** Buổi không bắt buộc có xe (thi thử hạng A/A1): có xe phù hợp thì dùng, không có vẫn xếp. */
  vehicleOptional?: boolean;
  days: string[];                                       // các ngày xét, theo thứ tự
  durationMin: number;                                  // thời lượng buổi
  startTimes: string[];                                 // giờ bắt đầu thử, theo thứ tự ưu tiên
  classId: number; classHang: string | null;
  student: StudentCtx;
  teachers: (TeacherLite & { name: string })[];          // thứ tự = ưu tiên (thầy của lớp trước)
  vehicles: (VehicleLite & { id: number; auto: boolean; /** Biển số kèm tên thường gọi để hiển thị. */ label?: string })[];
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
        const v = okVehicles.find((x) => !offHit(x, date, start, end) && !sessionConflicts({ classId: i.classId, teacherId: t.id, vehicleId: x.id, date, start, end, studentIds: [i.student.id] }, rows, students).length);
        if (!v && !i.vehicleOptional) continue;
        found = { date, start, end, teacherId: t.id, teacherName: t.name, vehicleId: v?.id ?? 0, plate: v?.label ?? v?.plateNumber ?? '', night: isNight(start, end), auto: !!v?.auto };
        break;
      }
      if (found) { out.push(found); today++; }
    }
    if (out.length >= limit) break;
  }
  return out;
}

/* ---------- Sân thô: 4 buổi bắt buộc, học thêm tới 6, buổi nhóm ---------- */
export const SAN_THO = 'san_tho';
/** Hạng mục học NHÓM: nhiều học viên chung một buổi (sân thô; thi thử thực hành của hạng A/A1). */
export const GROUP_CATEGORIES: readonly string[] = ['san_tho', 'thi_thu'];
/** Số học viên tối đa một buổi nhóm: sân thô theo cấu hình; thi thử không giới hạn. */
export const groupMax = (c: unknown, sanThoMax: number): number => (String(c) === 'san_tho' ? sanThoMax : Infinity);
export const isGroupCategory = (c: unknown): boolean => GROUP_CATEGORIES.includes(String(c));
/** DAT không phải "buổi nhóm" (xếp tự động vẫn một người một buổi), nhưng link/đề nghị của học viên được ghép thêm người cùng hạng. */
export const DAT = 'duong_truong';
export const canJoinSession = (c: unknown): boolean => isGroupCategory(c) || String(c) === DAT;
/** sanThoAuto: bật thì Xếp trọn gói và Chạy tự động toàn bộ tự xếp sân thô cho mọi học viên còn thiếu (trừ người đã ghi rõ không học). */
export interface PracticeConfig {
  /** Chọn lịch theo tuần trên link học viên tự đặt: sân thô / DAT (cấu hình riêng). */
  tuanSanTho: WeekCfg;
  tuanDat: WeekCfg;
  tuanSaHinh: WeekCfg;
  /** Sân thô cần điểm danh: bật = chỉ buổi điểm danh "có mặt" mới tính đã học; tắt (mặc định, như trước) = buổi đã qua giờ kết thúc, không bị ghi vắng, tự tính đã học. */
  sanThoCanDiemDanh: boolean;
  sanThoMax: number; sanThoDuration: number; sanThoAuto: boolean; /** Tự đề xuất sân thô cho học viên vừa xong lý thuyết (người sắp lịch duyệt). */ sanThoPropose: boolean; /** Đề xuất bắt đầu sau ngày xong lý thuyết bao nhiêu ngày. */ sanThoProposeDays: number; /** Cho học viên đang học sớm (chưa xong lý thuyết) cũng được xếp đường trường (DAT) như sân thô và sa hình. */ earlyDat: boolean; /** Link sân thô của học viên: xếp được là thành buổi chính thức ngay (không qua người sắp lịch duyệt). */ sanThoLinkAuto: boolean; /** Số học viên tối đa một buổi DAT học viên tự đặt (ghép cùng hạng, chia giờ); 1 = không ghép. */ datMax: number; /** Hồ sơ chưa có lịch lý thuyết trong hệ thống: 'dong' = chưa mở link thực hành, 'mo' = giữ như cũ (mở). */ chuaCoLichLyThuyet: 'dong' | 'mo'; /** Link DAT chỉ mở khi học viên đã học đủ số buổi sân thô bắt buộc (4). */ datCanXongSanTho: boolean }
export const DEFAULT_PRACTICE_CONFIG: PracticeConfig = { tuanSanTho: { ...WEEK_CFG_DEFAULT }, tuanDat: { ...WEEK_CFG_DEFAULT }, tuanSaHinh: { ...WEEK_CFG_DEFAULT }, sanThoCanDiemDanh: false, sanThoMax: 3, sanThoDuration: 90, sanThoAuto: false, sanThoPropose: true, sanThoProposeDays: 2, earlyDat: false, sanThoLinkAuto: false, datMax: 2, chuaCoLichLyThuyet: 'dong', datCanXongSanTho: true };
export const PRACTICE_CONFIG_KEY = 'practice_config';
/** Link đăng ký sân thô của học viên: một BUỔI là cả khối giờ cố định, một thầy + một xe phụ trách, các học viên (tối đa sanThoMax) chia nhau học trong khối. */
export const SAN_THO_BLOCKS = [
  { key: 'sang', label: 'Sáng', start: '07:30', end: '11:00', time: '7h30–11h' },
  { key: 'chieu', label: 'Chiều', start: '13:00', end: '17:00', time: '13h–17h' },
  { key: 'toi', label: 'Tối', start: '17:30', end: '20:30', time: '17h30–20h30' },
] as const;
export function normalizePracticeConfig(raw: unknown): PracticeConfig {
  const r: any = raw && typeof raw === 'object' ? raw : {};
  const max = Math.trunc(Number(r.sanThoMax)), dat = Math.trunc(Number(r.datMax)), dur = Math.trunc(Number(r.sanThoDuration)), proposeDays = r.sanThoProposeDays === '' || r.sanThoProposeDays == null ? NaN : Math.trunc(Number(r.sanThoProposeDays));
  return { tuanSanTho: normalizeWeekCfg(r.tuanSanTho), tuanDat: normalizeWeekCfg(r.tuanDat), tuanSaHinh: normalizeWeekCfg(r.tuanSaHinh), sanThoCanDiemDanh: r.sanThoCanDiemDanh === true || r.sanThoCanDiemDanh === 'true', sanThoMax: max >= 1 && max <= 10 ? max : DEFAULT_PRACTICE_CONFIG.sanThoMax, sanThoDuration: [60, 75, 90, 120].includes(dur) ? dur : DEFAULT_PRACTICE_CONFIG.sanThoDuration, sanThoAuto: r.sanThoAuto === true || r.sanThoAuto === 'true', sanThoPropose: r.sanThoPropose === undefined ? DEFAULT_PRACTICE_CONFIG.sanThoPropose : r.sanThoPropose === true || r.sanThoPropose === 'true', sanThoProposeDays: proposeDays >= 0 && proposeDays <= 14 ? proposeDays : DEFAULT_PRACTICE_CONFIG.sanThoProposeDays, earlyDat: r.earlyDat === true || r.earlyDat === 'true', sanThoLinkAuto: r.sanThoLinkAuto === true || r.sanThoLinkAuto === 'true', datMax: dat >= 1 && dat <= 3 ? dat : DEFAULT_PRACTICE_CONFIG.datMax, chuaCoLichLyThuyet: r.chuaCoLichLyThuyet === 'mo' ? 'mo' : 'dong', datCanXongSanTho: r.datCanXongSanTho === undefined ? DEFAULT_PRACTICE_CONFIG.datCanXongSanTho : r.datCanXongSanTho === true || r.datCanXongSanTho === 'true' };
}
/** Ô số nhập sai (báo cho người nhập sửa, không tự đưa về mặc định). Chỉ xét ô có gửi lên. */
export function practiceConfigErrors(b: any): string[] {
  const out: string[] = [], so = (v: unknown, min: number, max: number, ten: string) => { if (v === undefined) return; const e = loiOSo(v, min, max); if (e) out.push(`${ten}: ${e}`); };
  so(b?.sanThoMax, 1, 10, 'Số học viên tối đa một buổi sân thô'); so(b?.sanThoProposeDays, 0, 14, 'Đề xuất sân thô sau (ngày)'); so(b?.datMax, 1, 3, 'Số học viên tối đa một buổi DAT');
  for (const [k, ten] of [['tuanSanTho', 'Sân thô'], ['tuanDat', 'DAT'], ['tuanSaHinh', 'Sa hình']] as const) { const w = b?.[k]; if (!w || typeof w !== 'object') continue; so(w.soBuoi, 1, 7, `${ten}, số buổi mỗi tuần`); if (w.hienThi === 'n_ngay') so(w.soNgay, 1, 30, `${ten}, số ngày hiển thị`); if (w.bat && Array.isArray(w.ngayMoi) && !w.ngayMoi.length) out.push(`${ten}: chọn ít nhất một thứ để gửi tin mời.`); }
  return out;
}
export type SanThoWant = 'yes' | 'no' | '';
export const normWant = (v: unknown): SanThoWant => (v === 'yes' || v === 'no' ? v : '');
export interface SanThoInfo { label: string; done: number; min: number; max: number; /** Đủ số buổi bắt buộc (4). */ enough: boolean; /** Đã học hết số buổi tối đa (6). */ complete: boolean }
/** Tiến độ sân thô của học viên (null nếu khóa học không có mục sân thô). */
export function sanThoInfo(items: ProgressItem[]): SanThoInfo | null {
  const p = items.find((x) => x.row.loai === SAN_THO);
  if (!p) return null;
  const min = Number(p.row.so_luong) || 0, max = Math.max(min, Number(p.row.toi_da) || 0);
  return { label: p.row.ten, done: p.value, min, max, enough: p.value + 1e-4 >= min, complete: p.value + 1e-4 >= max };
}
/** Còn nên xếp sân thô không: khóa có mục sân thô, học viên không từ chối, chưa học đủ số buổi tối đa. */
export const sanThoOpen = (info: SanThoInfo | null, want: SanThoWant) => !!info && want !== 'no' && !info.complete;
export const sanThoText = (info: SanThoInfo) => `Sân thô: đã học ${String(Math.round(info.done * 10) / 10).replace('.', ',')}/${info.min} buổi${info.max > info.min ? ` (tối đa ${info.max})` : ''}`;

/** Các giờ bắt đầu thử: ban ngày 07:00–17:00 mỗi giờ; cần chạy ban đêm thì thêm 17:30, 18:00, 19:00 và ưu tiên trước. */
export function startTimesFor(night: boolean): string[] {
  const day = ['07:00', '08:00', '09:00', '10:00', '13:00', '14:00', '15:00', '16:00', '17:00'];
  return night ? ['17:30', '18:00', '19:00', ...day] : day;
}
