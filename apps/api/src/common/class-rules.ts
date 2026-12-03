/** Lớp học – port của biz_validate_class (business-training.php), teacher_issues (staff-rules.php), class_teacher_removal_blockers (class-teachers.php). */
import { isDate } from './time';

export const EXAM_PARTS: [string, string][] = [['ly_thuyet', 'Lý thuyết'], ['mo_phong', 'Mô phỏng (bỏ theo TT 108/2026/TT-BCA)'], ['sa_hinh', 'Sa hình'], ['duong_truong', 'Đường trường']];
export const CLASS_STATUS = ['Đang mở', 'Đã kết thúc'];
export const REQ_KEYS = ['gio_lt', 'gio_th', 'gio_mp', 'km_th'] as const;

export interface ClassInput { ten_lop?: unknown; course_id?: unknown; ngay_khai_giang?: unknown; ngay_ket_thuc?: unknown; si_so_toi_da?: unknown; exam_parts?: unknown; gio_lt?: unknown; gio_th?: unknown; gio_mp?: unknown; km_th?: unknown; trang_thai?: unknown }
export interface ClassCtx {
  /** Hạng của các khóa học đang mở (publish). */
  openLicenses: string[];
  /** Hạng của khóa được chọn (null nếu không có / không hợp lệ). */
  courseLicense: string | null;
  /** Lớp đang sửa: null khi thêm mới. */
  existing: null | { grade: string; students: number; inTraining: number; signed: number; req: Record<string, number>; parts: string[] };
}
export type Res<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = (error: string): { ok: false; error: string } => ({ ok: false, error });
const text = (v: unknown, key: string, required: boolean, max: number): Res<string> => {
  if (v !== undefined && v !== null && typeof v === 'object') return bad(`Dữ liệu ${key} không hợp lệ.`);
  const s = String(v ?? '').trim();
  return (required && s === '') || s.length > max ? bad(`Vui lòng kiểm tra ${key}.`) : { ok: true, value: s };
};

/** Toàn bộ kiểm tra của form lớp, trả về giá trị đã chuẩn hóa hoặc câu lỗi đầu tiên. */
export function validateClass(input: ClassInput, ctx: ClassCtx) {
  const name = String(input.ten_lop ?? '').replace(/<[^>]*>/g, '').trim();
  if (!name) return bad('Vui lòng nhập Tên lớp.');
  if (!ctx.courseLicense) return bad('Chọn khóa học cho lớp (hạng và nội dung học lấy theo khóa).');
  const grade = ctx.courseLicense;
  if (!ctx.openLicenses.includes(grade) && !(ctx.existing && grade === ctx.existing.grade)) return bad('Chọn hạng từ khóa học đã mở.');
  const from = text(input.ngay_khai_giang, 'ngay_khai_giang', true, 10); if (!from.ok) return from;
  if (from.value && !isDate(from.value)) return bad('Ngày không hợp lệ: ngay_khai_giang.');
  const to = text(input.ngay_ket_thuc, 'ngay_ket_thuc', false, 10); if (!to.ok) return to;
  if (to.value && !isDate(to.value)) return bad('Ngày không hợp lệ: ngay_ket_thuc.');
  if (to.value && to.value < from.value) return bad('Ngày kết thúc lớp phải từ ngày khai giảng trở đi.');
  const size = input.si_so_toi_da;
  if (typeof size === 'object' || !/^[1-9][0-9]{0,3}$/.test(String(size ?? ''))) return bad('Sĩ số tối đa phải từ 1–9999.');
  const req: Record<string, number> = {};
  for (const k of REQ_KEYS) {
    const raw = (input as any)[k] ?? '';
    if (typeof raw === 'object' || String(raw).trim() === '' || !Number.isFinite(Number(raw)) || Number(raw) < 0 || Number(raw) > 100000) return bad('Chỉ tiêu đào tạo không hợp lệ.');
    req[k] = Number(raw);
  }
  const parts = input.exam_parts;
  const ex = ctx.existing;
  if (ex) {
    if (Number(size) < ex.students) return bad('Sĩ số tối đa thấp hơn số học viên hiện tại.');
    if (ex.students && grade !== ex.grade) return bad('Lớp đã có học viên không được đổi hạng; tạo lớp mới.');
    if (ex.signed || (ex.inTraining && Math.max(...Object.values(ex.req)) > 0)) {
      for (const k of REQ_KEYS) if (ex.req[k] !== req[k]) return bad('Lớp đã vận hành/ký hợp đồng: không đổi chỉ tiêu hồi tố. Tạo lớp mới và chuyển qua phụ lục.');
      const old = ex.parts.length ? ex.parts : EXAM_PARTS.map(([k]) => k);
      if (JSON.stringify(Array.isArray(parts) ? parts.map(String) : []) !== JSON.stringify(old)) return bad('Không đổi phần thi hồi tố cho lớp đã vận hành.');
    }
  }
  const valid = EXAM_PARTS.map(([k]) => k);
  if (!Array.isArray(parts) || !parts.length || parts.some((p) => !valid.includes(String(p)))) return bad('Chọn ít nhất một phần sát hạch hợp lệ.');
  const status = CLASS_STATUS.includes(String(input.trang_thai ?? '')) ? String(input.trang_thai) : 'Đang mở';
  return { ok: true as const, value: { name, grade, from: from.value, to: to.value || null, size: Number(size), req, parts: [...new Set(parts.map(String))], status } };
}

export interface TeacherFacts { exists: boolean; type: string; workStatus: string; start: string; end: string; permitExpiry: string; licenseExpiry: string; specialty: string }
/** teacher_issues: chỉ chặn khi đã khai báo sai/hết hạn; để trống thì cho phép. */
export function teacherIssues(t: TeacherFacts, kind: 'Lý thuyết' | 'Thực hành', license: string, date: string): string[] {
  if (!t.exists) return ['Giáo viên không hợp lệ.'];
  const out: string[] = [];
  if (t.type !== '' && ![kind, 'Cả hai'].includes(t.type)) out.push('Chuyên môn giáo viên không phù hợp.');
  if (t.workStatus && t.workStatus !== 'Đang làm việc') out.push('Giáo viên đang tạm ngưng/ngừng công tác.');
  if ((t.start && date < t.start) || (t.end && date > t.end)) out.push('Ngày dạy ngoài thời gian công tác.');
  if (kind === 'Thực hành') {
    for (const e of [t.permitExpiry, t.licenseExpiry]) if (e !== '' && (!isDate(e) || e < date)) { out.push('Giấy phép/GPLX đã hết hạn tại ngày dạy.'); break; }
    const allowed = t.specialty.split(/[,;\s]+/u).filter(Boolean);
    if (license && allowed.length && !/^(TẤT|TOÀN|ALL)/i.test(t.specialty.trim()) && !allowed.includes(license)) out.push('Chuyên môn phải khai báo mã hạng được dạy, phân cách bằng dấu phẩy.');
  }
  return out;
}

/** Danh sách giáo viên của lớp theo loại: gồm cả người mặc định nếu chưa có trong danh sách. */
export function classTeacherIds(rows: { staffId: number; kind: string }[], defaults: { lt?: number | null; th?: number | null }, kind: 'lt' | 'th' | 'all' = 'all'): number[] {
  const out: number[] = [];
  for (const k of ['lt', 'th'] as const) {
    if (kind !== 'all' && kind !== k) continue;
    const ids = rows.filter((r) => r.kind === k).map((r) => r.staffId);
    const d = Number(defaults[k] ?? 0);
    if (d && !ids.includes(d)) ids.unshift(d);
    out.push(...ids);
  }
  return [...new Set(out.filter(Boolean))];
}

/** class_teacher_save: chuẩn hóa danh sách tick + người mặc định. */
export function normalizeTeacherPick(ids: unknown, def: unknown, validIds: Set<number>): { ids: number[]; def: number } {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map((v) => Math.abs(parseInt(String(v), 10)) || 0).filter((id) => id && validIds.has(id)))];
  let d = Math.abs(parseInt(String(def ?? '0'), 10)) || 0;
  if (list.length && !list.includes(d)) d = list[0];
  if (!list.length) d = 0;
  return { ids: list, def: d };
}

/** Tên giáo viên hiển thị ở danh sách lớp: "LT: A, B · TH: C" hoặc "—". */
export function teacherNames(lt: string[], th: string[]): string {
  const parts: string[] = [];
  if (lt.length) parts.push('LT: ' + lt.join(', '));
  if (th.length) parts.push('TH: ' + th.join(', '));
  return parts.length ? parts.join(' · ') : '—';
}
