/** Quy tắc gửi thông báo ra ngoài (email/SMS) – thuần hàm, port của notify.php + lifecycle.php. */

export interface NotifySettings { email_enabled?: any; email_delivery_verified?: any; sms_enabled?: any; sms_api_key?: string; sms_api_secret?: string; sms_brandname?: string; admin_email?: string }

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
