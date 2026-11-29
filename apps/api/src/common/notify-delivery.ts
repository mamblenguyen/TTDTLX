/** Quy tắc gửi thông báo ra ngoài (email/SMS) – thuần hàm, port của notify.php + lifecycle.php. */

export interface NotifySettings {
  email_enabled?: any; email_delivery_verified?: any; sms_enabled?: any; sms_api_key?: string; sms_api_secret?: string; sms_brandname?: string; admin_email?: string;
  /** Loại thông báo gửi qua email ("" = tất cả); Zalo mặc định chỉ gửi các loại dưới đây. Ví dụ: "debt,installment,schedule" */
  email_types?: string; zalo_types?: string; push_enabled?: any; push_types?: string;
  /** Zalo Notification Service (ZNS) của Zalo Official Account: gửi theo SỐ ĐIỆN THOẠI bằng mẫu tin (template) đã được Zalo duyệt. */
  zalo_oa_enabled?: any; zalo_oa_token?: string; zalo_refresh_token?: string; zalo_app_id?: string; zalo_app_secret?: string; zalo_template_id?: string;
  /** Tin tư vấn (tự soạn) qua OA cho học viên đã nhắn OA: bật/tắt, khóa bí mật OA để xác thực webhook, khung giờ cho phép gửi sau lần tương tác gần nhất. */
  zalo_cs_enabled?: any; zalo_oa_secret?: string; zalo_cs_hours?: any;
  zalo_templates?: string; zalo_param_name?: string; zalo_param_title?: string; zalo_param_content?: string; zalo_dev_mode?: any;
}

/** Loại thông báo gửi Zalo mặc định: báo nợ/nhắc hạn, lịch học (đặt/đổi/hủy/đề nghị), điểm danh. */
export const ZALO_DEFAULT_TYPES = 'debt,installment,schedule,reminder';
/** `csv` rỗng/undefined: dùng mặc định (`dflt`); "*" hoặc "all" = mọi loại. */
export function typeAllowed(csv: string | undefined, type: string, dflt = ''): boolean {
  const list = String(csv ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean), d = dflt.split(',').filter(Boolean);
  const use = list.length ? list : d;
  return !use.length || use.includes('*') || use.includes('all') || use.includes(String(type).toLowerCase());
}

/** 0912… → 84912…; null nếu số không hợp lệ. */
export function zaloPhone(phone: string | null | undefined): string | null {
  let p = String(phone ?? '').replace(/[^0-9]/g, '');
  if (p.startsWith('0')) p = '84' + p.slice(1);
  return /^84[0-9]{9,10}$/.test(p) ? p : null;
}
/** "debt=111,schedule=222" → { debt: '111', schedule: '222' }: mỗi loại thông báo có thể dùng một mẫu tin ZNS riêng (Zalo duyệt mẫu theo mục đích). */
export function zaloTemplateMap(csv: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of String(csv ?? '').split(/[,;\n]/)) { const m = /^\s*([a-z0-9_]+)\s*[=:]\s*([0-9]+)\s*$/i.exec(part); if (m) out[m[1].toLowerCase()] = m[2]; }
  return out;
}
/** Mẫu tin dùng cho một loại thông báo: mẫu riêng của loại đó, không có thì mẫu mặc định. */
export const zaloTemplateFor = (s: NotifySettings, type: string): string => zaloTemplateMap(s.zalo_templates)[String(type).toLowerCase()] || String(s.zalo_template_id ?? '');
export const zaloReady = (s: NotifySettings): boolean => !!(s.zalo_oa_enabled && s.zalo_oa_token && (s.zalo_template_id || Object.keys(zaloTemplateMap(s.zalo_templates)).length));

/** Yêu cầu gửi ZNS (https://business.openapi.zalo.me/message/template). Tên tham số lấy theo cấu hình mẫu tin đã duyệt; giá trị được cắt cho vừa giới hạn của mẫu. */
export function zaloRequest(s: NotifySettings, phone: string | null | undefined, m: { name: string; title: string; content: string; trackingId: string; type?: string }) {
  const p = zaloPhone(phone), tpl = zaloTemplateFor(s, m.type ?? '');
  if (!zaloReady(s) || !p || !tpl) return null;
  const cut = (v: string, n: number) => [...String(v ?? '')].slice(0, n).join('');
  const data: Record<string, string> = {};
  data[s.zalo_param_name || 'ten_hoc_vien'] = cut(m.name, 30) || 'Học viên';
  data[s.zalo_param_title || 'tieu_de'] = cut(m.title, 100);
  data[s.zalo_param_content || 'noi_dung'] = cut(m.content, 400);
  return { url: 'https://business.openapi.zalo.me/message/template', body: { phone: p, template_id: tpl, template_data: data, tracking_id: cut(m.trackingId, 48), ...(s.zalo_dev_mode ? { mode: 'development' } : {}) } };
}
export type ZaloRequest = NonNullable<ReturnType<typeof zaloRequest>>;

/** Mã lỗi ZNS cho biết access token hết hạn/không hợp lệ → cần làm mới bằng refresh token. */
export const zaloTokenExpired = (code: number) => [-124, -216, -14].includes(code);
export const maskTarget = (t: string) => (t.includes('@') ? t.replace(/^(.{2}).*(@.*)$/, '$1***$2') : t.replace(/^(.*)(.{3})$/, (_m, a, b) => '*'.repeat(Math.min(a.length, 7)) + b));

const STUDENT_NO_REMINDER = ['Bảo lưu', 'Nghỉ', 'Lưu trữ', 'Đã thi đạt', 'Đã cấp GPLX'];
const TEACHER_NO_REMINDER = ['Tạm ngưng', 'Ngừng công tác'];
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

/** Chỉ gửi email khi quản trị đã bật và xác nhận mailer chạy (tách lỗi SMTP khỏi nghiệp vụ). */
export const canEmail = (s: NotifySettings, to: string | null | undefined): boolean => !!(s.email_enabled && s.email_delivery_verified && to && isEmail(to));

/** 0912… → 84912…; null nếu chưa bật SMS hoặc thiếu cấu hình. */
export function smsRequest(s: NotifySettings, phone: string | null | undefined, text: string) {
  let p = String(phone ?? '').replace(/[^0-9]/g, '');
  if (!s.sms_enabled || !p || !s.sms_api_key || !s.sms_api_secret) return null;
  if (p.startsWith('0')) p = '84' + p.slice(1);
  return { ApiKey: s.sms_api_key, SecretKey: s.sms_api_secret, Phone: p, Content: [...text].slice(0, 900).join(''), SmsType: 2, Brandname: s.sms_brandname || '' };
}

/** reminder_owner_active: hồ sơ/nhân viên còn đủ điều kiện nhận nhắc tự động. */
export const studentCanBeReminded = (status: string) => !STUDENT_NO_REMINDER.includes(status);
export const teacherCanBeReminded = (workStatus: string) => !TEACHER_NO_REMINDER.includes(workStatus);

/** Số ngày từ a đến b (Y-m-d), âm nếu b trước a. */
export const daysUntil = (from: string, to: string) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);

/** Mốc nhắc hạn đóng học phí: trước 3 ngày, đúng hạn, trễ 1 ngày, trễ 7 ngày. */
export const INSTALLMENT_MARKS = [3, 0, -1, -7];

/** Số tuần ISO "oW" (năm ISO + tuần) để mỗi tuần chỉ nhắc nợ một lần. */
export function isoWeekKey(date: string): string {
  const d = new Date(date + 'T00:00:00Z'), day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const y = d.getUTCFullYear(), w = Math.ceil(((d.getTime() - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}${String(w).padStart(2, '0')}`;
}
/** Thứ trong tuần ISO: 1 = Thứ Hai. */
export const isoWeekday = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay() || 7;
