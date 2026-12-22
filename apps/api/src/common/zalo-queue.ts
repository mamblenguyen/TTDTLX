/** Hàng đợi "Cần báo Zalo" – quy tắc thuần hàm: khi nào một thông báo cho học viên phải để người sắp lịch báo tay qua Zalo. */
import { PROGRESS_ALERT_TITLE } from './progress-alert';
import { zaloPhone } from './notify-delivery';

/** Loại thông báo vào hàng đợi: lịch học (đặt/đổi/hủy), nhắc trước buổi học, nhắc học phí, nhắc hạn đóng đợt. */
export const ZALO_QUEUE_TYPES = ['schedule', 'reminder', 'debt', 'installment'];
/** Loại quan trọng: học viên đã cài app nhưng lâu không mở app thì vẫn phải báo thêm qua Zalo. */
export const ZALO_IMPORTANT_TYPES = ['schedule', 'reminder'];
/** Số ngày không đăng nhập thì coi là "lâu không mở app". */
export const STALE_APP_DAYS = 7;
/** Quá số giờ này mà chưa báo thì tô đỏ trong hàng đợi. */
export const OVERDUE_HOURS = 2;

export type ContactChannel = 'auto' | 'zalo' | 'app';
export type QueueReason = 'channel' | 'no_push' | 'stale_push' | 'zns_failed';
export const REASON_LABEL: Record<QueueReason, string> = { channel: 'Khách chọn nhận qua Zalo', no_push: 'Chưa cài app / chưa bật thông báo', stale_push: 'Lâu không mở app', zns_failed: 'Tin Zalo tự động gửi lỗi' };

export const normChannel = (v: unknown): ContactChannel => (['zalo', 'app'].includes(String(v)) ? (String(v) as ContactChannel) : 'auto');

export interface QueueInput {
  type: string; channel: ContactChannel;
  /** Số thiết bị đã gửi push thành công. */ pushSent: number;
  /** Lần đăng nhập gần nhất của học viên. */ lastLogin: Date | null; now: Date;
  /** ZNS (Zalo tự động) đã gửi thành công. */ znsSent: boolean; /** ZNS đã được thử gửi nhưng lỗi. */ znsTried: boolean;
}
/** Trả về lý do phải báo tay, hoặc null nếu không cần. */
export function queueReason(i: QueueInput): QueueReason | null {
  if (!ZALO_QUEUE_TYPES.includes(i.type)) return null;
  if (i.znsSent) return null;                                   // Zalo tự động đã đến khách
  if (i.channel === 'app') return null;                         // khách dặn chỉ nhận qua app
  if (i.channel === 'zalo') return 'channel';
  if (i.pushSent === 0) return i.znsTried ? 'zns_failed' : 'no_push';
  const idle = !i.lastLogin || i.now.getTime() - i.lastLogin.getTime() > STALE_APP_DAYS * 86400000;
  return idle && ZALO_IMPORTANT_TYPES.includes(i.type) ? 'stale_push' : null;
}

export interface QueueItem { type: string; title: string; message: string; at: string; key: string }

/** Gộp tin mới vào danh sách đang chờ: cùng khóa thì bỏ; cùng loại + cùng tiêu đề thì giữ bản mới nhất (đổi giờ rồi đổi lại). */
export function mergeItems(old: QueueItem[], add: QueueItem): QueueItem[] {
  if (old.some((x) => x.key === add.key)) return old;
  return [...old.filter((x) => !(x.type === add.type && x.title === add.title)), add].slice(-20);
}

/** Nội dung gửi cho khách: một tin duy nhất gộp mọi thay đổi đang chờ. */
export function composeZaloText(name: string, items: QueueItem[], center = ''): string {
  const who = (name || 'Anh/chị').trim();
  // Tin tiến độ học giữ mỗi mục một hàng (thụt vào dưới tiêu đề); các tin khác nối thành một dòng như trước.
  const lines = items.map((x) => x.title === PROGRESS_ALERT_TITLE && x.message ? `• ${x.title}:\n${x.message.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => '  ' + l).join('\n')}` : `• ${x.title}${x.message ? ': ' + x.message.replace(/\s+/g, ' ').trim() : ''}`);
  return [`Chào ${who}, ${center ? center + ' ' : 'trung tâm '}xin thông báo:`, ...lines, 'Anh/chị vui lòng phản hồi để xác nhận đã nhận tin. Cảm ơn!'].join('\n');
}

/** Liên kết mở khung chat Zalo theo số điện thoại; rỗng nếu số không hợp lệ. */
export function zaloChatLink(phone: string | null | undefined): string {
  const p = zaloPhone(phone);
  return p ? 'https://zalo.me/' + p : '';
}

export const isOverdue = (createdAt: Date, now: Date) => now.getTime() - createdAt.getTime() > OVERDUE_HOURS * 3600000;

/** Buổi học bắt đầu trong vòng số phút này mà chưa báo khách thì cảnh báo gấp. */
export const SOON_MINUTES = 180;
/** Số phút còn lại tới buổi học gần nhất (hôm nay hoặc ngày mai; buổi đã bắt đầu dưới 60 phút vẫn tính); null nếu không có. */
export function minutesToNext(sessions: { date: string; start: string }[], today: string, tomorrow: string, nowMin: number): number | null {
  let best: number | null = null;
  for (const s of sessions) {
    const m = /^(\d{2}):(\d{2})$/.exec(s.start); if (!m) continue;
    const at = +m[1] * 60 + +m[2], d = s.date === today ? at - nowMin : s.date === tomorrow ? 1440 + at - nowMin : null;
    if (d !== null && d >= -60 && (best === null || d < best)) best = d;
  }
  return best;
}
