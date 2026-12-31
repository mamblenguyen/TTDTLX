/** Lịch gửi thông báo tự động: giờ gửi và thời gian báo của từng loại, chỉnh ở Cài đặt. Hàm thuần, không đụng CSDL. */
import { loiOSo } from './moc-nhac';
import { isHM, toMinutes } from './time';

export type JobKey = 'classReminder' | 'theoryApproval' | 'practiceReady' | 'debt' | 'installment' | 'expiry' | 'progressAlert';
export const JOB_KEYS: JobKey[] = ['classReminder', 'theoryApproval', 'practiceReady', 'debt', 'installment', 'expiry', 'progressAlert'];

export interface ScheduleConfig {
  /** Nhắc lịch học (buổi của lớp và buổi lý thuyết) cho học viên và giáo viên: gửi trước `daysBefore` ngày (0 = ngay sáng hôm học). */
  classReminder: { enabled: boolean; time: string; daysBefore: number };
  /** Nhắc văn phòng duyệt lịch lý thuyết vào thứ `weekday` (1 = Thứ Hai … 7 = Chủ nhật). */
  theoryApproval: { enabled: boolean; time: string; weekday: number };
  /** Học viên vừa xong chuỗi lý thuyết: báo học viên phần thực hành còn thiếu và báo người sắp lịch (mỗi học viên một lần). */
  practiceReady: { enabled: boolean; time: string };
  /** Nhắc học phí còn nợ mỗi tuần vào thứ `weekday`. */
  debt: { enabled: boolean; time: string; weekday: number };
  /** Nhắc hạn đóng từng đợt: số ngày so với hạn (dương = trước hạn, 0 = đúng hạn, âm = trễ). */
  installment: { enabled: boolean; time: string; marks: number[] };
  /** Quét giấy tờ / giấy phép sắp hết hạn trong `withinDays` ngày tới. */
  expiry: { enabled: boolean; time: string; withinDays: number };
  /** Cảnh báo học viên học thiếu / chậm tiến độ: báo học viên và người phụ trách. Mặc định TẮT. Các ngưỡng tính theo ngày (riêng `vangLienTiep` tính theo buổi). */
  progressAlert: ProgressAlertConfig;
}
export interface ProgressAlertConfig {
  enabled: boolean; time: string;
  /** Vắng từ bấy nhiêu buổi lý thuyết liên tiếp. */
  vangLienTiep: number;
  /** Xong lý thuyết quá bấy nhiêu ngày mà chưa có lịch thực hành. */
  choThucHanhDays: number;
  /** Quá bấy nhiêu ngày không có buổi học nào. */
  lauKhongHocDays: number;
  /** Quá bấy nhiêu ngày kể từ buổi lý thuyết đầu mà chưa đủ giờ treo giờ. */
  treoGioDays: number;
  /** Khóa học kết thúc trong bấy nhiêu ngày tới mà học viên còn thiếu nội dung bắt buộc. */
  hetKhoaDays: number;
  /** Cùng một học viên, cùng nhóm vấn đề: báo lại sau bấy nhiêu ngày nếu vẫn chưa khắc phục. */
  lapLaiDays: number;
  baoHocVien: boolean; baoNhanVien: boolean;
  /** Báo nhân viên thêm qua Zalo (n8n đăng vào nhóm): 'tat' = chỉ trong ứng dụng; 'tung_nguoi' = mỗi người phụ trách một tin; 'tong' = một tin tổng hợp mỗi ngày. Cần bật báo người phụ trách. */
  zaloNhanVien: ZaloNhanVien;
  /** Tên hoặc mã nhóm Zalo nhân viên: chỉ để ghi nhớ và gửi kèm cho n8n (du_lieu.nhom); việc đăng vào nhóm nào do n8n quyết. */
  zaloNhom: string;
  /** Chỉ áp cho các hv_id này (cách nhau dấu phẩy); để trống = mọi học viên. Dùng để thử. */
  chiHoSo: string;
}
/** "4T35, 4t3h; zz!!" → danh sách hv_id hợp lệ (chữ thường, không trùng). */
export const parseHvIds = (v: unknown): string[] => [...new Set(String(v ?? '').toLowerCase().split(/[\s,;]+/).filter((x) => /^[0-9a-z]{1,10}$/.test(x)))];
export type ZaloNhanVien = 'tat' | 'tung_nguoi' | 'tong';
export const ZALO_NHAN_VIEN: ZaloNhanVien[] = ['tat', 'tung_nguoi', 'tong'];
export const DEFAULT_PROGRESS_ALERT: ProgressAlertConfig = { enabled: false, time: '08:00', vangLienTiep: 2, choThucHanhDays: 7, lauKhongHocDays: 14, treoGioDays: 30, hetKhoaDays: 14, lapLaiDays: 7, baoHocVien: true, baoNhanVien: true, zaloNhanVien: 'tat', zaloNhom: '', chiHoSo: '' };

export const DEFAULT_SCHEDULE: ScheduleConfig = {
  classReminder: { enabled: true, time: '18:00', daysBefore: 1 },
  theoryApproval: { enabled: true, time: '08:00', weekday: 1 },
  practiceReady: { enabled: true, time: '08:00' },
  debt: { enabled: true, time: '18:00', weekday: 1 },
  installment: { enabled: true, time: '18:00', marks: [3, 0, -1, -7] },
  expiry: { enabled: true, time: '18:00', withinDays: 30 },
  progressAlert: DEFAULT_PROGRESS_ALERT,
};

export const JOB_LABEL: Record<JobKey, string> = {
  classReminder: 'Nhắc lịch học (học viên và giáo viên)', theoryApproval: 'Nhắc văn phòng duyệt lịch lý thuyết', practiceReady: 'Xong lý thuyết → báo chờ xếp thực hành',
  debt: 'Nhắc học phí còn nợ', installment: 'Nhắc hạn đóng từng đợt', expiry: 'Cảnh báo giấy tờ sắp hết hạn', progressAlert: 'Cảnh báo học viên chậm tiến độ (báo học viên và nhân viên)',
};

const bool = (v: unknown, def: boolean) => (v === undefined || v === null ? def : v === true || v === 1 || v === '1' || v === 'on' || v === 'true');
const time = (v: unknown, def: string) => (isHM(v) ? v : def);
const int = (v: unknown, def: number, min: number, max: number) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && String(v ?? '').trim() !== '' && n >= min && n <= max ? n : def; };

/** "3, 0, -1, -7" hoặc mảng → danh sách số ngày không trùng, sắp xếp giảm dần; rỗng/sai → mặc định. */
export function parseMarks(v: unknown, def: number[]): number[] {
  const raw = Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/).filter(Boolean);
  const nums = [...new Set(raw.map((x) => Math.trunc(Number(x))).filter((n) => Number.isFinite(n) && n >= -60 && n <= 60))].sort((a, b) => b - a).slice(0, 10);
  return nums.length ? nums : def;
}

/** Chuẩn hóa cấu hình đọc từ CSDL / form; giá trị sai quay về mặc định (`defaults` cho phép giữ giờ theo biến môi trường cũ). */
export function normalizeSchedule(raw: unknown, defaults: ScheduleConfig = DEFAULT_SCHEDULE): ScheduleConfig {
  const r: any = raw && typeof raw === 'object' ? raw : {}, d = defaults;
  const c = r.classReminder ?? {}, t = r.theoryApproval ?? {}, pr = r.practiceReady ?? {}, b = r.debt ?? {}, i = r.installment ?? {}, e = r.expiry ?? {}, pa = r.progressAlert ?? {}, dp = d.progressAlert;
  return {
    classReminder: { enabled: bool(c.enabled, d.classReminder.enabled), time: time(c.time, d.classReminder.time), daysBefore: int(c.daysBefore, d.classReminder.daysBefore, 0, 14) },
    theoryApproval: { enabled: bool(t.enabled, d.theoryApproval.enabled), time: time(t.time, d.theoryApproval.time), weekday: int(t.weekday, d.theoryApproval.weekday, 1, 7) },
    practiceReady: { enabled: bool(pr.enabled, d.practiceReady.enabled), time: time(pr.time, d.practiceReady.time) },
    debt: { enabled: bool(b.enabled, d.debt.enabled), time: time(b.time, d.debt.time), weekday: int(b.weekday, d.debt.weekday, 1, 7) },
    installment: { enabled: bool(i.enabled, d.installment.enabled), time: time(i.time, d.installment.time), marks: parseMarks(i.marks, d.installment.marks) },
    expiry: { enabled: bool(e.enabled, d.expiry.enabled), time: time(e.time, d.expiry.time), withinDays: int(e.withinDays, d.expiry.withinDays, 1, 365) },
    progressAlert: {
      enabled: bool(pa.enabled, dp.enabled), time: time(pa.time, dp.time), vangLienTiep: int(pa.vangLienTiep, dp.vangLienTiep, 1, 6), choThucHanhDays: int(pa.choThucHanhDays, dp.choThucHanhDays, 1, 90),
      lauKhongHocDays: int(pa.lauKhongHocDays, dp.lauKhongHocDays, 3, 180), treoGioDays: int(pa.treoGioDays, dp.treoGioDays, 1, 365), hetKhoaDays: int(pa.hetKhoaDays, dp.hetKhoaDays, 1, 90),
      lapLaiDays: int(pa.lapLaiDays, dp.lapLaiDays, 1, 60), baoHocVien: bool(pa.baoHocVien, dp.baoHocVien), baoNhanVien: bool(pa.baoNhanVien, dp.baoNhanVien),
      zaloNhanVien: (ZALO_NHAN_VIEN as string[]).includes(pa.zaloNhanVien) ? pa.zaloNhanVien : dp.zaloNhanVien,
      zaloNhom: pa.zaloNhom === undefined ? dp.zaloNhom : String(pa.zaloNhom ?? '').trim().slice(0, 100), chiHoSo: pa.chiHoSo === undefined ? dp.chiHoSo : parseHvIds(pa.chiHoSo).join(','),
    },
  };
}

/** Lỗi nhập (báo cho admin sửa); rỗng nếu hợp lệ. */
export function scheduleErrors(raw: any): string[] {
  const out: string[] = [];
  for (const k of JOB_KEYS) {
    const j = raw?.[k];
    if (j && j.time !== undefined && !isHM(j.time)) out.push(`${JOB_LABEL[k]}: giờ gửi không hợp lệ (HH:MM).`);
  }
  const db = raw?.classReminder?.daysBefore;
  if (db !== undefined && db !== '' && !(Number.isInteger(Number(db)) && Number(db) >= 0 && Number(db) <= 14)) out.push('Nhắc lịch học: số ngày báo trước phải từ 0 đến 14.');
  const wi = raw?.expiry?.withinDays;
  if (wi !== undefined && wi !== '' && !(Number.isInteger(Number(wi)) && Number(wi) >= 1 && Number(wi) <= 365)) out.push('Giấy tờ hết hạn: số ngày cảnh báo trước phải từ 1 đến 365.');
  const so = (v: unknown, min: number, max: number, ten: string) => { if (v === undefined || (typeof v === 'number' && v >= min && v <= max && Number.isInteger(v))) return; const e = loiOSo(v, min, max); if (e) out.push(`${ten}: ${e}`); };
  so(raw?.theoryApproval?.weekday, 1, 7, 'Duyệt lý thuyết, thứ trong tuần'); so(raw?.debt?.weekday, 1, 7, 'Nhắc nợ, thứ trong tuần');
  const pa = raw?.progressAlert;
  so(pa?.vangLienTiep, 1, 6, 'Cảnh báo tiến độ, số buổi vắng liên tiếp'); so(pa?.choThucHanhDays, 1, 90, 'Cảnh báo tiến độ, chờ thực hành (ngày)'); so(pa?.lauKhongHocDays, 3, 180, 'Cảnh báo tiến độ, lâu không học (ngày)');
  so(pa?.treoGioDays, 1, 365, 'Cảnh báo tiến độ, treo giờ (ngày)'); so(pa?.hetKhoaDays, 1, 90, 'Cảnh báo tiến độ, sắp hết khóa (ngày)'); so(pa?.lapLaiDays, 1, 60, 'Cảnh báo tiến độ, lặp lại sau (ngày)');
  return out;
}

/**
 * Đến lúc chạy việc chưa? Đã qua giờ đặt và hôm nay chưa chạy. Việc đúng giờ (trong 5 phút) luôn chạy; chạy bù (máy chủ khởi động
 * lại sau giờ đặt) chỉ khi `catchUp` (ban ngày) để ban đêm không làm điện thoại rung. Mọi thông báo có khóa nguồn nên chạy lại không gửi trùng.
 */
export function dueNow(cfgTime: string, now: { date: string; minutes: number }, lastRunDate: string | undefined, catchUp: boolean): boolean {
  if (lastRunDate === now.date) return false;
  const late = now.minutes - toMinutes(cfgTime);
  return late >= 0 && (late < 5 || catchUp);
}

/** Câu chỉ thời điểm của buổi học trong tin nhắc: 0 → hôm nay, 1 → ngày mai, n → sau n ngày. */
export const dayWord = (daysBefore: number) => (daysBefore <= 0 ? 'hôm nay' : daysBefore === 1 ? 'ngày mai' : `${daysBefore} ngày nữa`);
