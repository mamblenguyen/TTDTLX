/** Cảnh báo học viên học thiếu / chậm tiến độ: quy tắc và câu chữ. Hàm thuần, không đụng CSDL. */
import { ProgressAlertConfig } from './notify-schedule';

/** Tiêu đề tin tiến độ gửi học viên; hàng đợi báo Zalo giữ nguyên xuống dòng cho tin có tiêu đề này. */
export const PROGRESS_ALERT_TITLE = 'Nhắc tiến độ học';

export type AlertKind = 'ly_thuyet_vang' | 'cho_thuc_hanh' | 'lau_khong_hoc' | 'treo_gio' | 'sap_het_khoa' | 'khong_chon_lich' | 'thu';   // 'thu': tin gửi thử, không do tiêu chí nào sinh ra

export interface AlertFacts {
  /** Số buổi lý thuyết đã qua mà học viên được GHI vắng (lý thuyết mặc định không điểm danh, không ghi thì không tính), liên tiếp từ buổi gần nhất. */
  vangLienTiep: number;
  /** Ngày buổi lý thuyết đầu và ngày kết thúc chuỗi lý thuyết (null = chưa có lịch). */
  theoryStart: string | null;
  theoryEnd: string | null;
  /** Đã xong chuỗi lý thuyết. */
  theoryDone: boolean;
  /** Còn thiếu nội dung thực hành bắt buộc, và số buổi thực hành đã xếp sắp tới. */
  hasNeeds: boolean;
  needsText: string;
  practiceUpcoming: number;
  /** Ngày gần nhất có buổi học (điểm danh có mặt, xác nhận lý thuyết, sân thô đã kết thúc); null nếu chưa có. */
  lastActive: string | null;
  /** Mốc tính khi chưa có buổi học nào được ghi nhận: ngày kết thúc lý thuyết (nếu đã xong) hoặc ngày vào lớp (học viên không có lịch lý thuyết). null = chưa đủ dữ liệu để kết luận, không báo. */
  baseline: string | null;
  /** Có buổi học đã xếp trong vài ngày tới. */
  upcomingSoon: boolean;
  /** Chương trình có mục lý thuyết online (treo giờ) và chưa đủ giờ. */
  onlineOpen: boolean;
  onlineNeed: number;
  onlineHours: number;
  /** Ngày kết thúc khóa học của lớp (null = không có) và các nội dung bắt buộc còn thiếu. */
  classEnd: string | null;
  missing: string[];
  /** Học viên đã báo "chưa có tài khoản" treo giờ. */
  tkChuaCo: boolean;
  /** Chọn lịch theo tuần: loại buổi đã mời liên tiếp đủ số lần tối đa mà học viên không chọn (đã dừng mời). */
  khongChon?: { ten: string; lan: number }[];
}

export interface AlertIssue { kind: AlertKind; student: string; staff: string }

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const dmy = (d: string) => d.split('-').reverse().join('/');

/** Các vấn đề tiến độ của một học viên hôm nay (rỗng = đúng tiến độ). */
export function evaluateAlerts(f: AlertFacts, today: string, c: ProgressAlertConfig): AlertIssue[] {
  const out: AlertIssue[] = [];
  if (f.vangLienTiep >= c.vangLienTiep) {
    out.push({ kind: 'ly_thuyet_vang', student: `Vắng ${f.vangLienTiep} buổi lý thuyết liên tiếp.`, staff: `được ghi vắng ${f.vangLienTiep} buổi lý thuyết liên tiếp` });
  }
  if (f.theoryDone && f.theoryEnd && f.hasNeeds && f.practiceUpcoming === 0) {
    const d = daysBetween(f.theoryEnd, today);
    if (d >= c.choThucHanhDays) out.push({ kind: 'cho_thuc_hanh', student: `Đã xong lý thuyết ${d} ngày, chưa có lịch thực hành. Hãy đăng ký lịch thực hành.`, staff: `xong lý thuyết ${d} ngày, chưa có lịch thực hành` });
  }
  const ref = f.lastActive ?? f.baseline;
  if (ref && !f.upcomingSoon) {
    const d = daysBetween(ref, today);
    if (d >= c.lauKhongHocDays) out.push({ kind: 'lau_khong_hoc', student: `Đã ${d} ngày chưa tham gia buổi học nào.`, staff: `${d} ngày chưa tham gia buổi học nào` });
  }
  if (f.onlineOpen && f.theoryStart) {
    const d = daysBetween(f.theoryStart, today);
    if (d >= c.treoGioDays) out.push({ kind: 'treo_gio', student: `Đã ${d} ngày kể từ buổi lý thuyết đầu, chưa đủ ${f.onlineNeed} giờ lý thuyết online (hiện ${f.onlineHours} giờ).`, staff: `chưa đủ giờ treo giờ (${f.onlineHours}/${f.onlineNeed}) sau ${d} ngày${f.tkChuaCo ? ', báo chưa có tài khoản: cần cấp' : ''}` });
  }
  if (f.classEnd && f.missing.length) {
    const d = daysBetween(today, f.classEnd);
    if (d >= 0 && d <= c.hetKhoaDays) out.push({ kind: 'sap_het_khoa', student: `Khóa học kết thúc ngày ${dmy(f.classEnd)} (còn ${d} ngày).`, staff: `khóa kết thúc ${dmy(f.classEnd)} (còn ${d} ngày), còn thiếu ${f.missing.length} nội dung bắt buộc` });
  }
  for (const k of f.khongChon ?? []) out.push({ kind: 'khong_chon_lich', student: `Đã ${k.lan} lần được mời chọn lịch ${k.ten} mà chưa chọn. Vui lòng chọn lịch hoặc liên hệ trung tâm.`, staff: `${k.lan} tuần không chọn lịch ${k.ten} (đã dừng mời, cần gọi học viên)` });
  return out;
}

/** Chữ ký nhóm vấn đề (không phụ thuộc thứ tự): đổi nhóm vấn đề thì được báo lại ngay. */
export const alertSignature = (issues: { kind: AlertKind }[]) => issues.map((i) => i.kind).sort().join(',');

/** Số thứ tự "đợt báo": cùng học viên, cùng nhóm vấn đề chỉ báo một lần trong mỗi `lapLaiDays` ngày. */
export const alertBucket = (today: string, lapLaiDays: number) => Math.floor(Date.parse(today + 'T00:00:00Z') / 86400000 / Math.max(1, lapLaiDays));

const UNIT: Record<string, string> = { buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' };
const fmt = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
/** Nội dung bắt buộc còn thiếu của một mục chương trình, dạng "DAT: còn 10 giờ". */
export function remainText(p: { row: { ten: string; so_luong: number; don_vi: string; gio_kem?: number }; value: number; hours: number }): string {
  const left = Math.max(0, p.row.so_luong - p.value), parts: string[] = [];
  if (left > 0) parts.push(`${fmt(left)} ${UNIT[p.row.don_vi] ?? ''}`.trim());
  const hl = p.row.gio_kem ? Math.max(0, p.row.gio_kem - p.hours) : 0;
  if (hl > 0) parts.push(`${fmt(hl)} giờ`);
  return `${p.row.ten}: còn ${parts.join(' · ') || 'chưa đạt'}`;
}
const cut = (xs: string[], max: number, sep: string) => xs.slice(0, max).join(sep) + (xs.length > max ? `… (+${xs.length - max})` : '');

/**
 * Tin gửi học viên, mỗi mục một hàng: các vấn đề (không dùng dấu đầu dòng), rồi "Bạn còn thiếu:" với mỗi nội dung còn thiếu một hàng (tối đa 6).
 * Không có lời chào: tiêu đề tin là "Nhắc tiến độ học"; khi gộp vào tin Zalo thì lời chào do bản gộp thêm. `name` giữ lại cho tương thích.
 */
export function studentAlertText(_name: string, issues: AlertIssue[], thieu: string[] = []): string {
  const more = thieu.length > 6 ? [`- … và ${thieu.length - 6} mục khác`] : [];
  return [...issues.map((i) => i.student), ...(thieu.length ? ['', 'Bạn còn thiếu:', ...thieu.slice(0, 6).map((x) => `- ${x}`), ...more] : []), '', 'Hãy sắp xếp học bổ sung hoặc liên hệ trung tâm để được hỗ trợ.'].join('\n');
}

export interface DigestItem { name: string; code: string; issues: AlertIssue[]; thieu?: string[] }
/** Tin gộp gửi người phụ trách: mỗi học viên một dòng, tối đa `max` dòng. */
export function staffDigestText(items: DigestItem[], max = 30): string {
  const shown = items.slice(0, max).map((x) => `• ${x.name}${x.code ? ` (${x.code})` : ''}: ${x.issues.map((i) => i.staff).join('; ')}${x.thieu?.length ? ` — còn thiếu: ${cut(x.thieu, 4, ', ')}` : ''}`);
  if (items.length > max) shown.push(`… và ${items.length - max} học viên khác (xem Cài đặt → Lịch gửi thông báo → Xem trước).`);
  return shown.join('\n');
}

export interface StaffDigestRow { owner: string; title: string; message: string }
/** Tin Zalo gửi nhóm nhân viên cho một người phụ trách. */
export const staffZaloOne = (r: StaffDigestRow) => `Người phụ trách: ${r.owner}\n${r.title}\n${r.message}`;
/** Một tin tổng hợp: mọi người phụ trách trong ngày, mỗi người một đoạn. */
export function staffZaloAll(rows: StaffDigestRow[]): string {
  const total = rows.reduce((n, r) => n + (Number(/\((\d+)\)\s*$/.exec(r.title)?.[1]) || 0), 0);
  return [`Học viên chậm tiến độ (${total})`, ...rows.map((r) => `\nNgười phụ trách: ${r.owner}\n${r.message}`)].join('\n');
}
