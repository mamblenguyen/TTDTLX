/**
 * Nhập dữ liệu QLĐT từ WordPress cũ vào database mới (xem docs/MIGRATION.md).
 *
 * Nguồn: một database MySQL chứa các bảng wp_dtlx_* + wp_posts/wp_postmeta/wp_options của bản cũ
 *        (nạp từ file backup UpdraftPlus), chỉ ĐỌC. Đặt WP_SOURCE_URL, ví dụ mysql://root@localhost:3306/ttdtlx_wpsrc
 * Đích:  DATABASE_URL (đã chạy prisma migrate deploy).
 *
 * Quy ước: GIỮ NGUYÊN mã gốc — thực thể dạng bài viết (nhân sự, khóa, lớp, học viên, xe, buổi, phiếu thu) lấy id = wp_post_id,
 * các bảng còn lại giữ id của bảng wp_dtlx_*. Nhờ vậy mọi tham chiếu lồng trong JSON (giao_vien_id, xe_id, source_session_id,
 * approvals, lịch sử đổi lịch, nhật ký…) vẫn đúng mà không phải dò sửa.
 * Giờ của bản cũ là giờ Việt Nam (+07:00) → đổi sang UTC cho cột DateTime; cột DATE giữ nguyên.
 *
 *   WP_SOURCE_URL=... npx ts-node prisma/import-wp.ts --dry-run   # chỉ đọc nguồn, đếm/kiểm tra, KHÔNG ghi đích
 *   WP_SOURCE_URL=... npx ts-node prisma/import-wp.ts --reset     # XÓA toàn bộ dữ liệu đích rồi nhập
 */
import '../src/env';
import { Prisma, PrismaClient } from '@prisma/client';

const target = new PrismaClient();
const srcUrl = process.env.WP_SOURCE_URL;
if (!srcUrl) throw new Error('Đặt WP_SOURCE_URL trỏ tới database chứa các bảng WordPress (wp_dtlx_*, wp_posts, wp_postmeta, wp_options).');
const source = new PrismaClient({ datasourceUrl: srcUrl });

const DRY = process.argv.includes('--dry-run');
type Row = Record<string, any>;
/** Bản backup cũ có thể chưa có một số bảng (QLĐT các phiên bản trước): bảng thiếu coi như rỗng và báo ở cuối. */
const missing = new Set<string>();
const q = async (sql: string): Promise<Row[]> => {
  try { return await source.$queryRawUnsafe<Row[]>(sql); } catch (e: any) {
    const t = /Table '[^']*?.?([w]+)' doesn't exist/.exec(String(e?.message ?? e))?.[1];
    if (!t) throw e;
    missing.add(t); return [];
  }
};

// ---------- chuyển kiểu ----------
const num = (v: any) => (v === null || v === undefined || v === '' ? 0 : Number(v));
const int = (v: any) => Math.trunc(num(v));
const idOrNull = (v: any) => (int(v) > 0 ? int(v) : null);
const str = (v: any) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const isYmd = (s: any) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && s !== '0000-00-00';
/** Cột DATE: chuỗi "YYYY-MM-DD" hoặc Date do driver trả về (đã là UTC 00:00). */
const day = (v: any): Date | null => {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()));
  const s = v === null || v === undefined ? '' : String(v).slice(0, 10);
  return isYmd(s) ? new Date(s + 'T00:00:00Z') : null;
};
/** Cột DATETIME của WordPress lưu giờ VN không kèm múi giờ; driver đọc như UTC → trừ 7 giờ để ra UTC thật. */
const VN_OFFSET = 7 * 3600e3;
const ts = (v: any): Date | null => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : new Date(v.getTime() - VN_OFFSET);
  const s = String(v);
  if (s.startsWith('0000')) return null;
  const d = new Date(s.replace(' ', 'T') + '+07:00');
  return isNaN(d.getTime()) ? null : d;
};
const tsOr = (v: any, fb: Date) => ts(v) ?? fb;
const json = (v: any): any => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(String(v)); } catch { return phpUnserialize(String(v)) ?? null; }
};
/** Giá trị meta/option của WordPress: chỉ giải mã khi là serialize PHP hoặc JSON mảng/đối tượng; còn lại giữ nguyên chuỗi. */
const meta = (v: any): any => {
  if (v === null || v === undefined) return v;
  const s = String(v);
  if (/^(a|O):\d+:\{/.test(s) || s === 'N;' || /^[bisd]:/.test(s)) { const o = phpUnserialize(s); return o === null && s !== 'N;' ? s : o; }
  if (/^\s*[[{]/.test(s)) { try { return JSON.parse(s); } catch { return s; } }
  return s;
};
const jsonOrNull =(v: any) => (v === null || v === undefined ? Prisma.DbNull : v);
const obj = (v: any): Row => { const o = json(v); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; };
const omit = (o: Row, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const nonEmpty = (o: Row) => (Object.keys(o).length ? o : null);

/** Giải mã chuỗi serialize() của PHP (mảng/chuỗi/số/bool/null). Mảng liệt kê 0..n-1 → mảng JS, còn lại → object. */
function phpUnserialize(input: string): any {
  const buf = Buffer.from(input, 'utf8');
  let i = 0;
  const readUntil = (ch: string) => { const j = buf.indexOf(ch, i); if (j < 0) throw new Error('php'); const s = buf.toString('utf8', i, j); i = j + 1; return s; };
  const parse = (): any => {
    const t = String.fromCharCode(buf[i]); i += 2; // "x:"
    switch (t) {
      case 'N': return null; // "N;" (đã đọc đủ 2 ký tự)
      case 'b': return readUntil(';') === '1';
      case 'i': return parseInt(readUntil(';'), 10);
      case 'd': return parseFloat(readUntil(';'));
      case 's': { const len = parseInt(readUntil(':'), 10); i += 1; const s = buf.toString('utf8', i, i + len); i += len + 2; return s; }
      case 'a': {
        const n = parseInt(readUntil(':'), 10); i += 1; // "{"
        const entries: [any, any][] = [];
        for (let k = 0; k < n; k++) { const key = parse(); entries.push([key, parse()]); }
        i += 1; // "}"
        return entries.every(([k], idx) => k === idx) ? entries.map(([, v]) => v) : Object.fromEntries(entries);
      }
      default: throw new Error('php type ' + t);
    }
  };
  try { if (input === 'N;') return null; return parse(); } catch { return null; }
}

// ---------- tiện ích ----------
const log = (name: string, n: number, extra = '') => console.log(`  ${name.padEnd(22)} ${String(n).padStart(5)}${extra ? '  ' + extra : ''}`);
async function insert(name: string, delegate: any, rows: Row[]) {
  if (DRY) { log(name, rows.length, '(thử, không ghi)'); return; }
  for (let k = 0; k < rows.length; k += 200) await delegate.createMany({ data: rows.slice(k, k + 200) });
  log(name, rows.length);
}
async function postMeta(type: string) {
  const posts = await q(`SELECT ID, post_title, post_status, post_date, post_modified, menu_order FROM wp_posts WHERE post_type='${type}' AND post_status NOT IN ('trash','auto-draft') ORDER BY ID`);
  const meta = posts.length ? await q(`SELECT post_id, meta_key, meta_value FROM wp_postmeta WHERE post_id IN (${posts.map((p) => p.ID).join(',')})`) : [];
  const by = new Map<number, Row>();
  for (const m of meta) { const o = by.get(Number(m.post_id)) ?? {}; o[m.meta_key] = m.meta_value; by.set(Number(m.post_id), o); }
  return posts.map((p): Row & { ID: number; meta: Row } => ({ ...p, ID: Number(p.ID), meta: by.get(Number(p.ID)) ?? {} }));
}
const option = async (name: string) => { const r = await q(`SELECT option_value FROM wp_options WHERE option_name='${name}'`); return r.length ? meta(r[0].option_value) : null; };

async function resetTarget() {
  const tables = (await target.$queryRawUnsafe<Row[]>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations'`)).map((r) => String(r.t ?? r.TABLE_NAME));
  await target.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=0');
    for (const t of tables) await tx.$executeRawUnsafe(`DELETE FROM \`${t}\``);
    for (const t of tables) await tx.$executeRawUnsafe(`ALTER TABLE \`${t}\` AUTO_INCREMENT = 1`).catch(() => undefined);
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=1');
  }, { timeout: 120000 });
  console.log(`Đã xóa dữ liệu của ${tables.length} bảng đích.`);
}

/** Cảnh báo khi một bước lọc bỏ bản ghi mồ côi (tham chiếu tới học viên/buổi/nhân sự không còn). */
const dropped: string[] = [];
const kept = (name: string, all: Row[], ok: Row[]) => { if (ok.length !== all.length) dropped.push(`${name}: bỏ ${all.length - ok.length}/${all.length} dòng mồ côi`); return ok; };

async function main() {
  if (DRY) console.log('CHẠY THỬ (--dry-run): chỉ đọc nguồn, không ghi đích.');
  else if (!process.argv.includes('--reset')) {
    const n = await target.account.count() + await target.student.count() + await target.staff.count();
    if (n) throw new Error('Database đích đã có dữ liệu. Chạy lại với --reset để XÓA toàn bộ rồi nhập (nhớ sao lưu trước).');
  } else await resetTarget();
  const now = new Date();
  console.log('Đang nhập…');

  // ===== Khóa học (bài viết khoa_hoc) =====
  const courses = await postMeta('khoa_hoc');
  const C = (m: Row, k: string) => m['_dtlx_course_' + k];
  const COURSE_COLS = ['license', 'price', 'sale_price', 'gio_lt', 'gio_th', 'gio_mp', 'km_th', 'featured', 'curriculum', 'document_requirements'];
  await insert('courses', target.course, courses.map((p) => {
    const m = p.meta, data: Row = {};
    for (const [k, v] of Object.entries(m)) if (k.startsWith('_dtlx_course_') && !COURSE_COLS.includes(k.slice(13))) data[k.slice(13)] = meta(v);
    data.menu_order = int(p.menu_order);
    if (m._thumbnail_id) data.wp_thumbnail_id = int(m._thumbnail_id);
    const sale = num(C(m, 'sale_price'));
    const docs = meta(C(m, 'document_requirements'));
    return {
      id: p.ID, wpPostId: p.ID, title: String(p.post_title).slice(0, 255), licenseClass: String(C(m, 'license') ?? '').slice(0, 20),
      price: num(C(m, 'price') ?? m._hoc_phi), salePrice: sale > 0 ? sale : null, hoursTheory: num(C(m, 'gio_lt')), hoursPractice: num(C(m, 'gio_th')), hoursSimulation: num(C(m, 'gio_mp')), kmPractice: num(C(m, 'km_th')),
      status: String(p.post_status), featured: String(C(m, 'featured') ?? '') === '1', curriculum: Array.isArray(meta(C(m, 'curriculum'))) ? meta(C(m, 'curriculum')) : Prisma.DbNull,
      documentRequirements: Array.isArray(docs) ? docs : Prisma.DbNull, data, createdAt: tsOr(p.post_date, now), updatedAt: tsOr(p.post_modified, now),
    };
  }));
  const courseIds = new Set(courses.map((c) => c.ID));

  // ===== Nhân sự (wp_dtlx_teachers ↔ dtlx_nhanvien) =====
  const teachers = await q('SELECT * FROM wp_dtlx_teachers ORDER BY id');
  const STAFF_KEYS = ['username', 'password_hash', 'vai_tro', 'sdt', 'email', 'chuyen_mon', 'loai_giao_vien', 'gp_day_so', 'gp_day_han', 'hang_gplx', 'module_quyen', 'staff_code', 'department', 'job_title', 'employment_start', 'employment_end', 'work_status', 'super_admin'];
  const staffRows = teachers.map((t) => {
    const d = obj(t.data), role = ['admin', 'giao_vien', 'sap_lich'].includes(d.vai_tro) ? d.vai_tro : 'giao_vien';
    const perms = Array.isArray(d.module_quyen) && d.module_quyen.length && role === 'admin' ? d.module_quyen.map(String) : null;
    return {
      id: int(t.wp_post_id), wpPostId: int(t.wp_post_id), fullName: String(t.full_name).slice(0, 255), role, staffCode: str(d.staff_code), phone: str(d.sdt), email: str(d.email),
      teacherType: str(d.loai_giao_vien ?? t.teacher_type), licenseClasses: str(d.hang_gplx ?? t.license_class), specialty: str(d.chuyen_mon), jobTitle: str(d.job_title), department: str(d.department),
      permitNo: str(d.gp_day_so), permitExpiry: day(d.gp_day_han) ?? day(t.permit_expiry), workStatus: str(d.work_status) ?? 'Đang làm việc',
      employmentStart: day(d.employment_start), employmentEnd: day(d.employment_end), superAdmin: String(d.super_admin ?? '') === '1',
      modulePermissions: perms ?? Prisma.DbNull, data: omit(d, STAFF_KEYS), updatedAt: tsOr(t.updated_at, now),
    };
  });
  // Bản cũ: chưa ai được đánh dấu → quản trị viên tạo sớm nhất là cấp cao. Ghi rõ cờ để không phụ thuộc thứ tự id.
  if (!staffRows.some((s) => s.superAdmin)) { const first = staffRows.filter((s) => s.role === 'admin').sort((a, b) => a.id - b.id)[0]; if (first) first.superAdmin = true; }
  const posts = new Map((await q(`SELECT ID, post_date FROM wp_posts WHERE ID IN (${[0, ...teachers.map((t) => int(t.wp_post_id))].join(',')})`)).map((p) => [Number(p.ID), p.post_date]));
  await insert('staff', target.staff, staffRows.map((s) => ({ ...s, createdAt: tsOr(posts.get(s.id), s.updatedAt) })));
  const staffIds = new Set(staffRows.map((s) => s.id));
  const staffId = (v: any) => (staffIds.has(int(v)) ? int(v) : null);

  // ===== Xe tập lái =====
  const vehicles = await q('SELECT v.*, p.post_title, p.post_date FROM wp_dtlx_vehicles v LEFT JOIN wp_posts p ON p.ID = v.wp_post_id ORDER BY v.id');
  await insert('vehicles', target.vehicle, vehicles.map((v) => {
    const d = obj(v.data);
    return {
      id: int(v.wp_post_id), wpPostId: int(v.wp_post_id), plateNumber: String(v.plate_number).toUpperCase(), name: null, vehicleType: str(d.loai_xe), licenseClass: str(d.hang_xe ?? v.license_class),
      inspectionExpiry: day(v.inspection_expiry), insuranceExpiry: day(v.insurance_expiry), permitExpiry: day(v.permit_expiry),
      data: { ghi_chu: d.ghi_chu ?? '', ...omit(d, ['loai_xe', 'hang_xe', 'han_kiem_dinh', 'han_bao_hiem', 'han_giay_phep']) }, createdAt: tsOr(v.post_date, now), updatedAt: tsOr(v.updated_at, now),
    };
  }));
  const vehicleIds = new Set(vehicles.map((v) => int(v.wp_post_id)));
  const vehicleId = (v: any) => (vehicleIds.has(int(v)) ? int(v) : null);

  // ===== Lớp học (+ giáo viên phụ trách) =====
  const classes = await q('SELECT c.*, p.post_date FROM wp_dtlx_classes c LEFT JOIN wp_posts p ON p.ID = c.wp_post_id ORDER BY c.id');
  const CLASS_KEYS = ['course_id', 'hang_dao_tao', 'gv_lt_id', 'gv_th_id', 'san_tap', 'ngay_khai_giang', 'ngay_ket_thuc', 'si_so_toi_da', 'trang_thai'];
  const classTeachers: Row[] = [];
  await insert('classes', target.class, classes.map((c) => {
    const d = obj(c.data), id = int(c.wp_post_id);
    const add = (ids: any, kind: string) => { for (const s of Array.isArray(ids) ? ids : []) if (staffId(s) && !classTeachers.some((x) => x.classId === id && x.staffId === int(s) && x.kind === kind)) classTeachers.push({ classId: id, staffId: int(s), kind }); };
    add(d.gv_lt_ids ?? [d.gv_lt_id ?? c.theory_teacher_id], 'lt'); add(d.gv_th_ids ?? [d.gv_th_id ?? c.practice_teacher_id], 'th');
    return {
      id, wpPostId: id, name: String(c.class_name).slice(0, 255), licenseClass: str(d.hang_dao_tao ?? c.license_class), courseId: courseIds.has(int(d.course_id)) ? int(d.course_id) : null,
      theoryTeacherId: staffId(d.gv_lt_id ?? c.theory_teacher_id), practiceTeacherId: staffId(d.gv_th_id ?? c.practice_teacher_id), status: str(d.trang_thai ?? c.status) ?? 'Đang mở',
      capacity: int(d.si_so_toi_da), startDate: day(d.ngay_khai_giang), endDate: day(d.ngay_ket_thuc), location: str(d.san_tap), data: omit(d, CLASS_KEYS),
      createdAt: tsOr(c.post_date, now), updatedAt: tsOr(c.updated_at, now),
    };
  }));
  await insert('class_teachers', target.classTeacher, classTeachers);
  const classIds = new Set(classes.map((c) => int(c.wp_post_id)));
  const classId = (v: any) => (classIds.has(int(v)) ? int(v) : null);

  // ===== Học viên =====
  const students = await q('SELECT s.*, p.post_date FROM wp_dtlx_students s LEFT JOIN wp_posts p ON p.ID = s.wp_post_id ORDER BY s.id');
  const STUDENT_KEYS = ['ma_ho_so', 'lop_id', 'course_id', 'hang_dang_ky', 'gplx_cu_hang', 'trang_thai', 'nguoi_phu_trach', 'sdt', 'email', 'dia_chi', 'ngay_sinh', 'gioi_tinh', 'cccd', 'cccd_ngay_cap', 'cccd_noi_cap', 'intake_date', 'hocphi_tong', 'fee_schedule', 'curriculum_snapshot', 'emergency_name', 'emergency_phone', 'online_hours'];
  await insert('students', target.student, students.map((s) => {
    const d = obj(s.data), id = int(s.wp_post_id);
    const snap = d.curriculum_snapshot && typeof d.curriculum_snapshot === 'object' ? { ...d.curriculum_snapshot, courseId: d.curriculum_snapshot.courseId ?? d.curriculum_snapshot.course_id, takenAt: d.curriculum_snapshot.takenAt ?? d.curriculum_snapshot.at } : null;
    const joined = (Array.isArray(d.student_events) ? d.student_events : []).filter((e: any) => e?.changes?.['Lớp']).map((e: any) => String(e.at).slice(0, 10)).pop();
    return {
      id, wpPostId: id, fullName: String(s.full_name).slice(0, 255), profileCode: str(d.ma_ho_so ?? s.profile_code), classId: classId(d.lop_id ?? s.class_id), courseId: courseIds.has(int(d.course_id)) ? int(d.course_id) : null,
      licenseClass: str(d.hang_dang_ky ?? s.license_class), currentLicense: str(d.gplx_cu_hang), status: str(d.trang_thai ?? s.status) ?? 'Mới tiếp nhận',
      ownerId: staffId(d.nguoi_phu_trach), phone: str(d.sdt), email: str(d.email), address: str(d.dia_chi), dob: day(d.ngay_sinh), gender: str(d.gioi_tinh), cccd: str(d.cccd),
      cccdIssuedAt: day(d.cccd_ngay_cap), cccdIssuedPlace: str(d.cccd_noi_cap), intakeDate: day(d.intake_date ?? d.don_ngay), classJoinedAt: classId(d.lop_id ?? s.class_id) ? day(joined) : null,
      tuitionTotal: num(d.hocphi_tong), feeSchedule: Array.isArray(d.fee_schedule) && d.fee_schedule.length ? d.fee_schedule : Prisma.DbNull,
      extraFees: Array.isArray(d.extra_fees) && d.extra_fees.length ? d.extra_fees : Prisma.DbNull, onlineHours: num(d.online_hours), curriculumSnapshot: jsonOrNull(snap),
      emergencyName: str(d.emergency_name), emergencyPhone: str(d.emergency_phone),
      data: { ...omit(d, STUDENT_KEYS), ...(d.opening_paid !== undefined ? { openingPaid: num(d.opening_paid) } : {}) }, createdAt: tsOr(s.post_date, now), updatedAt: tsOr(s.updated_at, now),
    };
  }));
  const studentIds = new Set(students.map((s) => int(s.wp_post_id)));
  const studentId = (v: any) => (studentIds.has(int(v)) ? int(v) : null);

  // ===== Tài khoản =====
  const accounts = await q('SELECT * FROM wp_dtlx_accounts ORDER BY id');
  const okAccounts = accounts.filter((a) => (a.role === 'hoc_vien' ? studentIds : staffIds).has(int(a.entity_id)));
  await insert('accounts', target.account, okAccounts.map((a) => ({
    id: int(a.id), username: String(a.username), passwordHash: String(a.password_hash), role: String(a.role), entityId: int(a.entity_id), active: !!int(a.active), failedAttempts: int(a.failed_attempts),
    lockedUntil: ts(a.locked_until), lastLogin: ts(a.last_login), createdAt: tsOr(a.created_at, now), updatedAt: tsOr(a.updated_at, now),
  })));
  kept('accounts', accounts, okAccounts);

  // ===== Buổi học (+ học viên tham gia) =====
  const sessions = await q('SELECT s.*, p.post_date FROM wp_dtlx_sessions s LEFT JOIN wp_posts p ON p.ID = s.wp_post_id ORDER BY s.id');
  const SESSION_KEYS = ['lop_id', 'giao_vien_id', 'xe_id', 'ngay', 'gio_bat_dau', 'gio_ket_thuc', 'loai', 'noi_dung', 'san_tap', 'so_km', 'hoc_vien_id', 'participants', 'hang_muc', 'phong', 'allocation_mode', 'request_id', 'session_completed', 'lich_su_doi'];
  const participants: Row[] = [];
  const sessionData = new Map<number, Row>();
  await insert('sessions', target.session, sessions.map((s) => {
    const d = obj(s.data), id = int(s.wp_post_id);
    sessionData.set(id, d);
    const add = (ids: any, kind: string) => { for (const x of Array.isArray(ids) ? ids : []) if (studentId(x) && !participants.some((p) => p.sessionId === id && p.studentId === int(x) && p.kind === kind)) participants.push({ sessionId: id, studentId: int(x), kind }); };
    add(d.participants, 'participant'); add(d.excluded, 'excluded'); add(d.guests, 'guest');
    return {
      id, wpPostId: id, classId: classId(d.lop_id ?? s.class_id), teacherId: staffId(d.giao_vien_id ?? s.teacher_id), vehicleId: vehicleId(d.xe_id ?? s.vehicle_id), studentId: studentId(d.hoc_vien_id),
      date: day(d.ngay ?? s.session_date) ?? day(s.session_date)!, startTime: String(d.gio_bat_dau ?? '').slice(0, 5), endTime: String(d.gio_ket_thuc ?? '').slice(0, 5), type: String(d.loai ?? s.session_type ?? '').slice(0, 30),
      category: str(d.hang_muc), content: str(d.noi_dung), location: str(d.san_tap), room: str(d.phong), km: num(d.so_km), allocationMode: str(d.allocation_mode), requestId: idOrNull(d.request_id),
      completed: String(d.session_completed ?? '') === '1', history: Array.isArray(d.lich_su_doi) && d.lich_su_doi.length ? d.lich_su_doi : Prisma.DbNull,
      data: omit(d, SESSION_KEYS), createdAt: tsOr(s.post_date, now), updatedAt: tsOr(s.updated_at, now),
    };
  }));
  await insert('session_participants', target.sessionParticipant, participants);
  const sessionIds = new Set(sessionData.keys());

  // ===== Điểm danh =====
  const attAll = await q('SELECT * FROM wp_dtlx_attendance ORDER BY id'), att = kept('attendance', attAll, attAll.filter((a) => sessionIds.has(int(a.session_id)) && studentIds.has(int(a.student_id))));
  await insert('attendance', target.attendance, att.map((a) => {
    const k = sessionData.get(int(a.session_id))?.ket_qua_thuc_hanh?.[String(a.student_id)];
    return {
      id: int(a.id), sessionId: int(a.session_id), studentId: int(a.student_id), attendanceStatus: String(a.attendance_status), hours: num(a.hours), distanceKm: num(a.distance_km),
      result: str(k?.ket_qua), note: str(k?.nhan_xet), checkinIp: str(a.checkin_ip), deviceHash: str(a.device_hash), checkedAt: ts(a.checked_at), updatedAt: tsOr(a.updated_at, now),
    };
  }));

  // ===== Lịch rảnh/nghỉ giáo viên =====
  const slotsAll = await q('SELECT * FROM wp_dtlx_teacher_slots ORDER BY id'), slots = kept('teacher_slots', slotsAll, slotsAll.filter((s) => staffIds.has(int(s.teacher_id))));
  await insert('teacher_slots', target.teacherSlot, slots.map((s) => ({
    id: int(s.id), teacherId: int(s.teacher_id), slotType: String(s.slot_type), dateFrom: day(s.date_from)!, dateTo: day(s.date_to)!, timeFrom: String(s.time_from), timeTo: String(s.time_to),
    weekdays: str(s.weekdays), status: String(s.status), reason: str(s.reason), reviewedBy: idOrNull(s.reviewed_by), createdBy: int(s.teacher_id), createdAt: tsOr(s.created_at, now), updatedAt: tsOr(s.updated_at, now),
  })));

  // ===== Yêu cầu của học viên =====
  const reqsAll = await q('SELECT * FROM wp_dtlx_requests ORDER BY id'), reqs = kept('requests', reqsAll, reqsAll.filter((r) => studentIds.has(int(r.student_id))));
  await insert('requests', target.request, reqs.map((r) => ({
    id: int(r.id), studentId: int(r.student_id), requestType: String(r.request_type), dateFrom: day(r.date_from), dateTo: day(r.date_to), reason: str(r.reason), makeupSessionId: idOrNull(r.makeup_session_id),
    paymentAmount: num(r.payment_amount), attachmentId: idOrNull(r.attachment_id), status: String(r.status), adminNote: str(r.admin_note), proposedData: jsonOrNull(json(r.proposed_data)),
    operationToken: str(r.operation_token), handledBy: idOrNull(r.handled_by), createdAt: tsOr(r.created_at, now), updatedAt: tsOr(r.updated_at, now),
  })));

  // ===== Phiếu thu học phí =====
  const paysAll = await q('SELECT * FROM wp_dtlx_payments ORDER BY id'), pays = kept('payments', paysAll, paysAll.filter((p) => studentIds.has(int(p.student_id))));
  await insert('payments', target.payment, pays.map((p) => {
    const d = obj(p.data);
    return {
      id: int(p.wp_post_id), wpPostId: int(p.wp_post_id), receiptCode: String(p.receipt_code), studentId: int(p.student_id), amount: num(p.amount), paidDate: day(p.paid_date), collectorId: staffId(p.collector_id), method: str(p.method),
      data: { ...d, note: d.note ?? d.ghi_chu ?? '', allocation: d.allocation ?? d.payment_allocation ?? null }, updatedAt: tsOr(p.updated_at, now),
    };
  }));

  // ===== Các bảng chuyển nguyên (giữ id gốc) =====
  const copy = async (name: string, src: string, delegate: any, map: (r: Row) => Row) => insert(name, delegate, (await q(`SELECT * FROM ${src} ORDER BY 1`)).map(map));
  await copy('people', 'wp_dtlx_people', target.person, (r) => ({ id: int(r.id), primaryStudentId: int(r.primary_student_id), cccd: String(r.cccd), fullName: String(r.full_name), data: jsonOrNull(json(r.data)), createdAt: tsOr(r.created_at, now), updatedAt: tsOr(r.updated_at, now) }));
  await copy('contracts', 'wp_dtlx_contracts', target.contract, (r) => ({ id: int(r.id), studentId: int(r.student_id), contractNo: String(r.contract_no), signedDate: day(r.signed_date), tuitionAmount: num(r.tuition_amount), status: String(r.status), signatureData: jsonOrNull(json(r.signature_data) ?? (str(r.signature_data) ? { png: String(r.signature_data) } : null)), privateFileId: int(r.private_file_id), attachmentId: int(r.attachment_id), terms: str(r.terms), createdAt: tsOr(r.created_at, now), updatedAt: tsOr(r.updated_at, now) }));
  await copy('documents', 'wp_dtlx_documents', target.document, (r) => ({ id: int(r.id), ownerType: String(r.owner_type), ownerId: int(r.owner_id), documentType: String(r.document_type), documentNo: str(r.document_no), issueDate: day(r.issue_date), expiryDate: day(r.expiry_date), issuer: str(r.issuer), attachmentId: int(r.attachment_id), status: String(r.status), privateFileId: int(r.private_file_id), supersedesId: int(r.supersedes_id), reviewedBy: int(r.reviewed_by), reviewedAt: ts(r.reviewed_at), reviewNote: str(r.review_note), note: str(r.note), createdAt: tsOr(r.created_at, now), updatedAt: tsOr(r.updated_at, now) }));
  await copy('exam_sessions', 'wp_dtlx_exam_sessions', target.examSession, (r) => ({ id: int(r.wp_post_id), wpPostId: int(r.wp_post_id), examDate: day(r.exam_date), location: str(r.location), data: jsonOrNull(json(r.data)), updatedAt: tsOr(r.updated_at, now) }));
  await copy('exam_results', 'wp_dtlx_exam_results', target.examResult, (r) => ({ id: int(r.wp_post_id), wpPostId: int(r.wp_post_id), examSessionId: int(r.exam_session_id), studentId: int(r.student_id), overallResult: str(r.overall_result), attemptNo: int(r.attempt_no) || 1, data: jsonOrNull(json(r.data)), updatedAt: tsOr(r.updated_at, now) }));
  await copy('feedback', 'wp_dtlx_student_feedback', target.studentFeedback, (r) => ({ id: int(r.id), studentId: int(r.student_id), sessionId: int(r.session_id), teacherId: int(r.teacher_id), feedbackDate: day(r.feedback_date), content: String(r.content), completionStatus: str(r.completion_status), createdAt: tsOr(r.created_at, now), updatedAt: tsOr(r.updated_at, now) }));
  await copy('notifications', 'wp_dtlx_notifications', target.notification, (r) => ({ id: int(r.id), recipientRole: String(r.recipient_role), recipientId: int(r.recipient_id), notificationType: String(r.notification_type), title: String(r.title), message: str(r.message), sourceKey: str(r.source_key), isRead: !!int(r.is_read), createdAt: tsOr(r.created_at, now) }));
  await copy('audit_logs', 'wp_dtlx_audit_logs', target.auditLog, (r) => ({ id: int(r.id), accountId: int(r.account_id), actorName: str(r.actor_name), actionName: String(r.action_name), moduleName: String(r.module_name), entityId: int(r.entity_id), entityTitle: str(r.entity_title), ipAddress: str(r.ip_address), createdAt: tsOr(r.created_at, now) }));
  await copy('data_versions', 'wp_dtlx_data_versions', target.dataVersion, (r) => ({ id: int(r.id), moduleName: String(r.module_name), entityId: int(r.entity_id), actionName: String(r.action_name), snapshot: jsonOrNull(json(r.snapshot)), accountId: int(r.account_id), createdAt: tsOr(r.created_at, now) }));
  await copy('business_tokens', 'wp_dtlx_business_tokens', target.businessToken, (r) => ({ token: String(r.token), actionName: String(r.action_name), accountId: int(r.account_id), createdAt: tsOr(r.created_at, now) }));
  await copy('business_operations', 'wp_dtlx_business_operations', target.businessOperation, (r) => ({ id: int(r.id), kind: String(r.kind), entityId: int(r.entity_id), status: String(r.status), payload: jsonOrNull(json(r.payload)), reason: String(r.reason ?? ''), attachmentId: int(r.attachment_id), privateFileId: int(r.private_file_id), requestedBy: int(r.requested_by), reviewedBy: int(r.reviewed_by), reviewNote: str(r.review_note), createdAt: tsOr(r.created_at, now), reviewedAt: ts(r.reviewed_at) }));
  await copy('qr_tokens', 'wp_dtlx_qr_tokens', target.qrToken, (r) => ({ id: int(r.id), sessionId: int(r.session_id), tokenHash: String(r.token_hash), expiresAt: tsOr(r.expires_at, now), active: !!int(r.active), createdBy: int(r.created_by), createdAt: tsOr(r.created_at, now) }));
  await copy('private_files', 'wp_dtlx_private_files', target.privateFile, (r) => ({ id: int(r.id), ownerType: String(r.owner_type), ownerId: int(r.owner_id), storageName: String(r.storage_name), originalName: String(r.original_name), mimeType: String(r.mime_type), fileSize: int(r.file_size), checksum: String(r.checksum), createdBy: int(r.created_by), createdAt: tsOr(r.created_at, now) }));
  await copy('vehicle_costs', 'wp_dtlx_vehicle_costs', target.vehicleCost, (r) => ({ id: int(r.id), vehicleId: int(r.vehicle_id), costType: String(r.cost_type), costDate: day(r.cost_date)!, amount: num(r.amount), odometer: num(r.odometer), quantity: num(r.quantity), note: str(r.note), attachmentId: int(r.attachment_id), createdBy: int(r.created_by), createdAt: tsOr(r.created_at, now), status: String(r.status), classId: int(r.class_id), counterparty: str(r.counterparty), method: str(r.method), voucherNo: str(r.voucher_no), privateFileId: int(r.private_file_id), reviewedBy: int(r.reviewed_by), reviewedAt: ts(r.reviewed_at), reversalOf: idOrNull(r.reversal_of), sourceId: int(r.source_id), operationToken: str(r.operation_token) }));
  await copy('maintenance', 'wp_dtlx_vehicle_maintenance', target.vehicleMaintenance, (r) => ({ id: int(r.id), vehicleId: int(r.vehicle_id), maintenanceType: String(r.maintenance_type), dueDate: day(r.due_date), dueOdometer: num(r.due_odometer), lastDate: day(r.last_date), status: String(r.status), note: str(r.note), createdBy: int(r.created_by), createdAt: tsOr(r.created_at, now), updatedAt: tsOr(r.updated_at, now) }));
  await copy('finance_entries', 'wp_dtlx_finance_entries', target.financeEntry, (r) => ({ id: int(r.id), direction: String(r.direction), category: String(r.category), entryDate: day(r.entry_date)!, amount: num(r.amount), note: str(r.note), operationToken: String(r.operation_token), reversalOf: idOrNull(r.reversal_of), sourceId: int(r.source_id), obligationId: int(r.obligation_id), rentalOrderId: int(r.rental_order_id), cashAmount: r.cash_amount === null ? null : num(r.cash_amount), status: String(r.status), classId: int(r.class_id), studentId: int(r.student_id), counterparty: str(r.counterparty), method: str(r.method), voucherNo: str(r.voucher_no), privateFileId: int(r.private_file_id), reviewedBy: int(r.reviewed_by), reviewedAt: ts(r.reviewed_at), categoryId: int(r.category_id), createdBy: int(r.created_by), createdAt: tsOr(r.created_at, now) }));
  await copy('obligations', 'wp_dtlx_obligations', target.obligation, (r) => ({ id: int(r.id), direction: String(r.direction), counterparty: String(r.counterparty), description: String(r.description), amount: num(r.amount), settledAmount: num(r.settled_amount), dueDate: day(r.due_date)!, incurredDate: day(r.incurred_date)!, classId: int(r.class_id), status: String(r.status), createdBy: int(r.created_by), createdAt: tsOr(r.created_at, now) }));
  await copy('payroll', 'wp_dtlx_payroll', target.payroll, (r) => ({ id: int(r.id), teacherId: int(r.teacher_id), dateFrom: day(r.date_from)!, dateTo: day(r.date_to)!, rate: num(r.rate), hours: num(r.hours), amount: num(r.amount), sessionIds: jsonOrNull(json(r.session_ids)), status: String(r.status), financeEntryId: int(r.finance_entry_id), obligationId: int(r.obligation_id), createdBy: int(r.created_by), reviewedBy: int(r.reviewed_by), createdAt: tsOr(r.created_at, now), updatedAt: tsOr(r.updated_at, now) }));
  await copy('assets', 'wp_dtlx_assets', target.asset, (r) => ({ id: int(r.id), vehicleId: int(r.vehicle_id), cost: num(r.cost), residual: num(r.residual), usefulMonths: int(r.useful_months), startDate: day(r.start_date)!, endDate: day(r.end_date), classId: int(r.class_id), note: str(r.note), createdAt: tsOr(r.created_at, now) }));
  await copy('rental_orders', 'wp_dtlx_rental_orders', target.rentalOrder, (r) => ({ id: int(r.id), vehicleId: int(r.vehicle_id), customerName: String(r.customer_name), customerPhone: String(r.customer_phone), dateFrom: tsOr(r.date_from, now), dateTo: tsOr(r.date_to, now), rentalFee: num(r.rental_fee), extras: num(r.extras), depositRequired: num(r.deposit_required), status: String(r.status), handoverOut: str(r.handover_out), handoverIn: str(r.handover_in), terms: str(r.terms), privateFileId: int(r.private_file_id), createdBy: int(r.created_by), createdAt: tsOr(r.created_at, now), updatedAt: tsOr(r.updated_at, now) }));
  await copy('rental_movements', 'wp_dtlx_rental_movements', target.rentalMovement, (r) => ({ id: int(r.id), orderId: int(r.order_id), movementType: String(r.movement_type), amount: num(r.amount), movementDate: day(r.movement_date)!, reference: String(r.reference), note: str(r.note), financeEntryId: int(r.finance_entry_id), createdBy: int(r.created_by), createdAt: tsOr(r.created_at, now) }));
  await copy('revenue_entries', 'wp_dtlx_revenue_entries', target.revenueEntry, (r) => ({ id: int(r.id), sourceKind: String(r.source_kind), entityId: int(r.entity_id), classId: int(r.class_id), amount: num(r.amount), recognitionDate: day(r.recognition_date)!, reason: String(r.reason), operationToken: String(r.operation_token), createdBy: int(r.created_by), createdAt: tsOr(r.created_at, now) }));
  await copy('bank_transactions', 'wp_dtlx_bank_transactions', target.bankTransaction, (r) => ({ id: int(r.id), bankAccount: String(r.bank_account), reference: String(r.reference), transactionDate: day(r.transaction_date)!, amount: num(r.amount), direction: String(r.direction), counterparty: str(r.counterparty), status: String(r.status), matchedKind: str(r.matched_kind), matchedId: idOrNull(r.matched_id), reviewedBy: int(r.reviewed_by), reviewNote: str(r.review_note), reviewedAt: ts(r.reviewed_at), createdAt: tsOr(r.created_at, now) }));

  // ===== Xe cho thuê (bài viết dtlx_xethue) =====
  const rentals = await postMeta('dtlx_xethue');
  await insert('rental_vehicles', target.rentalVehicle, rentals.map((p) => ({ id: p.ID, name: String(p.post_title).slice(0, 255), vehicleType: str(p.meta._dtlx_xt_loai), price: str(p.meta._dtlx_xt_gia), sortOrder: int(p.menu_order), imageFileId: 0, createdAt: tsOr(p.post_date, now), updatedAt: tsOr(p.post_modified, now) })));

  // ===== Tùy chọn hệ thống (get_option → data_versions "option:<khóa>") =====
  const opts: [string, (v: any) => any][] = [
    ['dtlx_private_document_key', (v) => (typeof v === 'string' && /^[a-f0-9]{64}$/.test(v) ? v : null)],
    ['dtlx_qldt_notify_settings', (v) => (v && typeof v === 'object' ? v : null)],
    ['dtlx_thuexe_settings', (v) => (v && typeof v === 'object' ? v : null)],
    ['dtlx_thuexe_loai_options', (v) => (Array.isArray(v) ? v : null)],
    ['dtlx_course_benefit_options', (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : null)],
    ['dtlx_finance_categories', (v) => v],
    ['dtlx_qldt_document_requirements', (v) => v],
  ];
  let nOpt = 0;
  for (const [key, conv] of opts) {
    const v = conv(await option(key));
    if (v === null || v === undefined) continue;
    if (!DRY) await target.dataVersion.create({ data: { moduleName: ('option:' + key).slice(0, 50), entityId: 0, actionName: 'set', snapshot: v, accountId: 0 } });
    nOpt++;
  }
  log('tùy chọn (options)', nOpt);
  if (missing.size) console.log('Bảng không có trong nguồn (coi như rỗng): ' + [...missing].join(', '));
  if (dropped.length) { console.log('Cảnh báo bản ghi mồ côi bị bỏ:'); for (const d of dropped) console.log('  - ' + d); }
  console.log(DRY ? 'Chạy thử xong (đích không bị thay đổi).' : 'Hoàn tất.');
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => { await source.$disconnect(); await target.$disconnect(); });
