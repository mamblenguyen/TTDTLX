/** Lịch lý thuyết cố định: cấu hình chung, tính 6 buổi liên tiếp theo ngày đăng ký, cửa sổ xác nhận tham gia, nội dung báo Zalo. Hàm thuần, không đụng CSDL. */
import { createHmac, timingSafeEqual } from 'crypto';
import { addDays, isDate, isHM, toMinutes, weekdayOf } from './time';
import { taiKhoanCccd } from './tin-text';

export type TheoryMode = 'online' | 'offline';
export const THEORY_MODES: TheoryMode[] = ['online', 'offline'];
export const MODE_LABEL: Record<TheoryMode, string> = { online: 'Học online', offline: 'Học trực tiếp' };
export const WEEKDAY_LABEL = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
/** Hạng từ B trở lên (không gồm A1, A). */
export const THEORY_LICENSES = ['B1', 'B', 'C1', 'C', 'D1', 'D2', 'D', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'];

export interface TheoryModeCfg { weekday: number; start: string; end: string; place: string; joinUrl: string; passcode: string }
/** Học online 120 giờ tại trung tâm (hệ thống học trực tuyến riêng): link, cách đăng nhập và mật khẩu mặc định gửi cho học viên. */
export interface LmsCfg { url: string; account: string; password: string }
export const DEFAULT_LMS: LmsCfg = { url: 'https://shlxcgdbtaydo.huelms.com', account: 'số CCCD của học viên', password: '123456' };
export interface TheoryConfig { lms: LmsCfg; /** Tự cho học thực hành sớm (sân thô, sa hình) sau bấy nhiêu ngày kể từ buổi lý thuyết đầu; 0 = tắt (chỉ khi người sắp lịch bật cho từng học viên). */ earlyAfterDays: number; enabled: boolean; /** Tùy chọn: tự xếp lịch ngay khi chọn hình thức (bỏ qua bước duyệt của văn phòng). Mặc định tắt. */ autoApprove: boolean; sessions: number; licenses: string[]; leadHours: number; teacherId: number; online: TheoryModeCfg; offline: TheoryModeCfg }

export const DEFAULT_THEORY: TheoryConfig = {
  lms: { ...DEFAULT_LMS }, enabled: true, autoApprove: false, sessions: 6, licenses: THEORY_LICENSES, leadHours: 3, teacherId: 0, earlyAfterDays: 7,
  online: { weekday: 4, start: '18:00', end: '21:00', place: '', joinUrl: '', passcode: '' }, // online: thứ 5 lúc 18:00, 3 tiếng
  offline: { weekday: 7, start: '09:30', end: '12:30', place: '', joinUrl: '', passcode: '' }, // trực tiếp: Chủ nhật lúc 9:30, 3 tiếng
};

const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
function cleanMode(raw: any, def: TheoryModeCfg): TheoryModeCfg {
  const r = raw && typeof raw === 'object' ? raw : {};
  const wd = Math.trunc(Number(r.weekday)), start = isHM(r.start) ? r.start : def.start;
  return {
    weekday: wd >= 1 && wd <= 7 ? wd : def.weekday,
    start,
    end: isHM(r.end) && r.end > start ? r.end : '', // thiếu/sai → tự đặt sau 3 giờ
    place: text(r.place, 500), joinUrl: text(r.joinUrl, 500), passcode: text(r.passcode, 100),
  };
}
function cleanLms(raw: any): LmsCfg {
  const r = raw && typeof raw === 'object' ? raw : {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(r, k);
  const url = has('url') ? text(r.url, 300) : DEFAULT_LMS.url;
  return { url: url && !/^https?:\/\//i.test(url) ? 'https://' + url : url, account: has('account') ? text(r.account, 200) : DEFAULT_LMS.account, password: has('password') ? text(r.password, 100) : DEFAULT_LMS.password };
}
/** Khóa cài đặt lịch lý thuyết. */
export const THEORY_KEY = 'theory_schedule';
/** Các dòng thông tin học online 120 giờ đưa vào tin nhắn cho học viên (rỗng nếu chưa cấu hình link). */
export function lmsLines(lms: LmsCfg | undefined, cccd?: string | null, kemMatKhau = true): string[] {
  if (!lms?.url) return [];
  const acc = lms.account ? (cccd && /số\s*CCCD/i.test(lms.account) ? taiKhoanCccd(cccd) : lms.account) : '';
  return ['Học online 120 giờ tại trung tâm:', `Link học: ${lms.url}`, ...(acc ? [`Tài khoản: ${acc}`] : []), ...(!kemMatKhau ? ['Mật khẩu: trung tâm gửi riêng cho bạn'] : lms.password ? [`Mật khẩu mặc định: ${lms.password}`] : []), 'Học xong 120 giờ, bạn báo cho người sắp lịch để được ghi nhận hoàn thành.'];
}
/** Chuẩn hóa cấu hình đọc từ CSDL / form; giá trị sai quay về mặc định. */
export function normalizeTheoryConfig(raw: unknown): TheoryConfig {
  const r: any = raw && typeof raw === 'object' ? raw : {};
  const n = Math.trunc(Number(r.sessions));
  const lead = Number(r.leadHours);
  const lic = Array.isArray(r.licenses) ? [...new Set(r.licenses.map((x: unknown) => String(x).toUpperCase()))].filter((x): x is string => THEORY_LICENSES.includes(x as string)) : null;
  const cfg: TheoryConfig = {
    enabled: r.enabled === undefined ? true : r.enabled === true || r.enabled === '1' || r.enabled === 'on',
    lms: cleanLms(r.lms),
    autoApprove: r.autoApprove === undefined ? false : r.autoApprove === true || r.autoApprove === '1' || r.autoApprove === 'on',
    sessions: n >= 1 && n <= 24 ? n : DEFAULT_THEORY.sessions,
    licenses: lic && lic.length ? lic : [...DEFAULT_THEORY.licenses],
    leadHours: Number.isFinite(lead) && lead >= 0 && lead <= 168 ? lead : DEFAULT_THEORY.leadHours,
    earlyAfterDays: r.earlyAfterDays === undefined || r.earlyAfterDays === '' ? DEFAULT_THEORY.earlyAfterDays : Math.min(60, Math.max(0, Math.trunc(Number(r.earlyAfterDays)) || 0)),
    teacherId: Math.max(0, Math.trunc(Number(r.teacherId)) || 0),
    online: cleanMode(r.online, DEFAULT_THEORY.online), offline: cleanMode(r.offline, DEFAULT_THEORY.offline),
  };
  for (const m of THEORY_MODES) if (!cfg[m].end) cfg[m].end = addHours(cfg[m].start, 3);
  return cfg;
}
function addHours(hm: string, h: number): string { const t = Math.min(23 * 60 + 59, toMinutes(hm) + h * 60); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; }
/** Lỗi nhập cấu hình (trả cho admin sửa); rỗng nếu hợp lệ. */
export function theoryConfigErrors(raw: any): string[] {
  const e: string[] = [];
  for (const m of THEORY_MODES) {
    const r = raw?.[m];
    if (!r) continue;
    if (!isHM(r.start) || !isHM(r.end)) e.push(`${MODE_LABEL[m]}: cần nhập giờ bắt đầu và kết thúc hợp lệ (HH:MM).`);
    else if (r.end <= r.start) e.push(`${MODE_LABEL[m]}: giờ kết thúc phải sau giờ bắt đầu.`);
    const wd = Math.trunc(Number(r.weekday));
    if (!(wd >= 1 && wd <= 7)) e.push(`${MODE_LABEL[m]}: ngày trong tuần không hợp lệ.`);
    if (r.joinUrl && !/^https?:\/\//i.test(String(r.joinUrl).trim())) e.push('Link học online phải bắt đầu bằng http:// hoặc https://.');
  }
  const n = Math.trunc(Number(raw?.sessions));
  if (raw?.sessions !== undefined && !(n >= 1 && n <= 24)) e.push('Số buổi lý thuyết phải từ 1 đến 24.');
  return e;
}

export const isTheoryMode = (v: unknown): v is TheoryMode => v === 'online' || v === 'offline';
export const theoryLicenseOk = (cfg: TheoryConfig, license?: string | null) => cfg.licenses.includes(String(license ?? '').toUpperCase());

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

/**
 * Ngày của các buổi lý thuyết: buổi đầu là ngày đúng thứ cấu hình mà giờ học còn cách thời điểm đăng ký ít nhất `leadHours` giờ,
 * rồi mỗi tuần một buổi. Đăng ký T7 chọn online → CN hôm sau; chọn trực tiếp → T5 tuần sau.
 */
export function theoryDates(today: string, nowMin: number, m: TheoryModeCfg, count: number, leadHours: number): string[] {
  if (!isDate(today) || count < 1) return [];
  const startMin = toMinutes(m.start);
  let d = today;
  for (let i = 0; i < 15; i++, d = addDays(d, 1)) {
    if (weekdayOf(d) !== m.weekday) continue;
    if (daysBetween(today, d) * 1440 + startMin - nowMin >= leadHours * 60) break;
  }
  return Array.from({ length: count }, (_, i) => addDays(d, 7 * i));
}

/** Nhãn ngắn của hình thức kèm lịch cố định, vd "Học online (Thứ Năm 18:00)". */
export const modeWithSchedule = (mode: TheoryMode, m: TheoryModeCfg) => `${MODE_LABEL[mode]} (${WEEKDAY_LABEL[m.weekday]} ${m.start})`;

/**
 * Xác nhận tham gia: mở ngay khi đã có lịch, đóng sau ngày học. Chỉ để học viên báo sẽ đến học, KHÔNG ảnh hưởng tiến độ.
 * (Giữ tham số giờ bắt đầu để không đổi chỗ gọi.)
 */
export function confirmState(date: string, _start: string, now: { date: string; minutes: number }): 'open' | 'closed' {
  return now.date > date ? 'closed' : 'open';
}

/** Chuỗi 6 buổi đã học xong chưa (ngày + giờ kết thúc của buổi cuối đã qua). */
export function theoryFinished(th: { endDate?: string; endTime?: string } | null | undefined, now: { date: string; minutes: number }): boolean {
  if (!th?.endDate || !isDate(th.endDate)) return false;
  if (now.date !== th.endDate) return now.date > th.endDate;
  const e = toMinutes(th.endTime);
  return e >= 0 && now.minutes >= e;
}

export interface PlanSession { date: string; start: string; end: string }
const dmyOf = (d: string) => d.split('-').reverse().join('/');
export function sessionLine(s: PlanSession): string { return `${WEEKDAY_LABEL[weekdayOf(s.date)]} ${dmyOf(s.date)} lúc ${s.start}`; }

/** Nội dung thông báo / tin Zalo gửi tay kèm link Zoom hoặc địa chỉ. Link học online 120 giờ gửi riêng khi xếp khóa, không kèm ở đây. */
/** `numbers`: số thứ tự thật của từng buổi (khi chỉ liệt kê các buổi còn lại); `conLai`: ghi "còn N buổi" thay vì "N buổi, mỗi tuần một buổi". */
export function theoryMessage(mode: TheoryMode, sessions: PlanSession[], m: TheoryModeCfg, confirmUrl = '', opts: { numbers?: number[]; conLai?: boolean } = {}): { title: string; message: string } {
  const where = mode === 'online'
    ? (m.joinUrl ? `Link học: ${m.joinUrl}${m.passcode ? ` (mật khẩu: ${m.passcode})` : ''}` : 'Link học online sẽ được gửi sau.')
    : (m.place ? `Địa điểm: ${m.place}` : 'Địa điểm học sẽ được thông báo sau.');
  const lines = sessions.map((s, i) => `Buổi ${opts.numbers?.[i] ?? i + 1}: ${sessionLine(s)}`);
  return { title: `Lịch học lý thuyết (${MODE_LABEL[mode].toLowerCase()})`, message: [opts.conLai ? `Còn ${sessions.length} buổi lý thuyết:` : `${sessions.length} buổi lý thuyết, mỗi tuần một buổi:`, ...lines, where, (confirmUrl ? `Bấm vào link này để xác nhận bạn sẽ tham gia (không cần đăng nhập): ${confirmUrl}` : 'Vào ứng dụng bấm "Xác nhận tham gia" để báo bạn sẽ đến học.')].join('\n') };
}

/* ---------- Link xác nhận tham gia không cần đăng nhập (gửi qua Zalo / tin nhắn) ---------- */
const rawConfirmSig = (studentId: number, enrolledAt: string, secret: string) => createHmac('sha256', secret).update(`theory-confirm:${studentId}:${enrolledAt}`).digest('base64url').slice(0, 24);
/** Mã MỚI chỉ gồm chữ và số (`-` → `x`, `_` → `y`) để không bị cắt ký tự cuối khi gửi link; mã cũ vẫn được chấp nhận. */
const confirmSig = (studentId: number, enrolledAt: string, secret: string) => rawConfirmSig(studentId, enrolledAt, secret).replace(/-/g, 'x').replace(/_/g, 'y');
/** Mã riêng của từng học viên; đổi khi học viên được xếp lịch lại (enrolledAt đổi) nên mã cũ tự vô hiệu. */
export const makeConfirmToken = (studentId: number, enrolledAt: string, secret: string) => `${studentId.toString(36)}.${confirmSig(studentId, enrolledAt, secret)}`;
export function parseConfirmToken(token: unknown): { studentId: number; sig: string } | null {
  const m = /^([0-9a-z]{1,10})\.([A-Za-z0-9_-]{24})$/.exec(String(token ?? ''));
  const id = m ? parseInt(m[1], 36) : 0;
  return m && id > 0 ? { studentId: id, sig: m[2] } : null;
}
export function verifyConfirmToken(parsed: { studentId: number; sig: string } | null, enrolledAt: unknown, secret: string): boolean {
  if (!parsed || !enrolledAt) return false;
  const a = Buffer.from(parsed.sig);
  return [confirmSig(parsed.studentId, String(enrolledAt), secret), rawConfirmSig(parsed.studentId, String(enrolledAt), secret)].some((w) => { const b = Buffer.from(w); return a.length === b.length && timingSafeEqual(a, b); });
}

/* ---------- Học thực hành trong lúc học lý thuyết ---------- */
/**
 * Quyền học thực hành của học viên:
 * - 'full': đã xong lý thuyết, hoặc hạng không học lý thuyết theo lịch cố định → xếp mọi hạng mục;
 * - 'early': đang học lý thuyết và người sắp lịch đã bật "học thực hành sớm" → chỉ sân thô và sa hình. Cài đặt `earlyAfterDays` (xem earlyByDays) chỉ mở cho học viên TỰ đăng ký bằng link/ứng dụng, không đổi danh sách xếp lịch của người sắp lịch;
 * - 'blocked': đang học lý thuyết, chưa được bật → chưa xếp thực hành.
 * `unscheduled`: học viên chưa có lịch lý thuyết nào trong hệ thống (ví dụ học viên cũ học lý thuyết ngoài hệ thống): không chặn gì
 * (giữ như trước đây), nhưng cũng không tự vào danh sách chờ xếp thực hành.
 */
export type PracticeAccess = 'full' | 'early' | 'blocked';
export const EARLY_CATEGORIES: readonly string[] = ['san_tho', 'sa_hinh'];
export function practiceAccess(cfg: TheoryConfig, license: string | null | undefined, th: { endDate?: string; endTime?: string } | null | undefined, early: boolean, now: { date: string; minutes: number }): { access: PracticeAccess; noTheory: boolean; unscheduled: boolean } {
  if (!cfg.enabled || !theoryLicenseOk(cfg, license)) return { access: 'full', noTheory: true, unscheduled: false };
  if (!th) return { access: 'full', noTheory: false, unscheduled: true };
  if (theoryFinished(th, now)) return { access: 'full', noTheory: false, unscheduled: false };
  return { access: early ? 'early' : 'blocked', noTheory: false, unscheduled: false };
}
/**
 * Ngày mở đăng ký sân thô / sa hình. null = chưa có lịch lý thuyết trong hệ thống.
 * - `earlyAfterDays` dài bằng cả chuỗi lý thuyết trở lên (6 buổi = 36 ngày) hoặc bằng 0: ý là "học xong lý thuyết mới mở", nên tính theo buổi CUỐI của lịch hiện tại
 *   (đổi lịch thì ngày mở dời theo), không cộng ngày từ buổi đầu;
 * - ngắn hơn (học sớm): ngày đến sớm hơn giữa (buổi đầu + `earlyAfterDays`) và (ngày sau buổi cuối).
 */
export function sanThoMoTu(cfg: { earlyAfterDays: number; sessions: number }, th: { startDate?: string; endDate?: string } | null | undefined): string | null {
  const byDays = cfg.earlyAfterDays > 0 && th?.startDate && isDate(th.startDate) ? addDays(th.startDate, cfg.earlyAfterDays) : '';
  const byEnd = th?.endDate && isDate(th.endDate) ? addDays(th.endDate, 1) : '';
  if (byEnd && cfg.earlyAfterDays >= (cfg.sessions - 1) * 7 + 1) return byEnd;
  return [byDays, byEnd].filter(Boolean).sort()[0] ?? null;
}
/** Học viên tự đăng ký (link, ứng dụng): tới ngày mở (sanThoMoTu) thì được học sớm sân thô, sa hình như khi người sắp lịch bật "học sớm". */
export const earlyByDays = (cfg: TheoryConfig, th: { startDate?: string; endDate?: string } | null | undefined, now: { date: string }): boolean => { const mo = cfg.earlyAfterDays > 0 && th?.startDate && isDate(th.startDate) ? sanThoMoTu(cfg, th) : null; return !!mo && now.date >= mo; };
/** `earlyDat` (cài đặt): cho học viên học sớm cũng được xếp đường trường (DAT). */
export const categoryAllowed = (access: PracticeAccess, category: string, earlyDat = false): boolean => access === 'full' || (access === 'early' && (EARLY_CATEGORIES.includes(category) || (earlyDat && category === 'duong_truong')));
