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

/** Giữ xuống dòng gốc của tin: bỏ khoảng trắng thừa ở đầu, cuối và trong mỗi dòng; bỏ dòng trống ở hai đầu và gộp nhiều dòng trống liền nhau thành một. */
const keepLines = (s: string) => s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
/** Tin có cần học viên trả lời để xác nhận đã nhận không: chỉ tin thay đổi lịch học (loại schedule); tin tiến độ, học phí, nhắc hạn thì không. */
export const needsReply = (x: QueueItem) => x.type === 'schedule' && x.title !== PROGRESS_ALERT_TITLE;

/**
 * Nội dung gửi cho khách: MỘT tin duy nhất gộp mọi thay đổi đang chờ.
 * - Một lời chào ở đầu; mỗi tin con là một đoạn riêng (cách nhau một dòng trống), giữ xuống dòng gốc; không dùng dấu đầu dòng.
 * - Chỉ có tin "Nhắc tiến độ học": dùng chính câu của tin đó làm lời chào, không thêm tiêu đề.
 * - Câu "phản hồi để xác nhận đã nhận tin" chỉ có khi trong tin có thay đổi lịch học.
 */
export function composeZaloText(name: string, items: QueueItem[], center = ''): string {
  const who = (name || 'Anh/chị').trim(), onlyProgress = items.length === 1 && items[0].title === PROGRESS_ALERT_TITLE && !!items[0].message;
  const greet = onlyProgress ? `Chào ${who}, trung tâm nhận thấy tiến độ học của bạn đang chậm:` : `Chào ${who}, ${center ? center + ' ' : 'trung tâm '}xin thông báo:`;
  const paras = onlyProgress ? [keepLines(items[0].message)] : items.map((x) => {
    const m = keepLines(x.message || '');
    return !m ? x.title : m.includes('\n') ? `${x.title}:\n${m}` : `${x.title}: ${m}`;
  });
  return [greet, '', paras.join('\n\n'), ...(items.some(needsReply) ? ['', 'Anh/chị vui lòng phản hồi để xác nhận đã nhận tin. Cảm ơn!'] : [])].join('\n');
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

/**
 * Thời điểm buổi học mà một tin lịch nhắc tới, đọc từ chữ trong tin: lấy ngày dd/mm/yyyy MUỘN NHẤT trong tin (tin đổi lịch có thể nhắc cả ngày cũ lẫn ngày mới)
 * và giờ bắt đầu hh:mm đầu tiên đứng sau ngày đó. null nếu tin không nêu ngày.
 */
export function eventOf(text: string): { date: string; start: string } | null {
  let best: { date: string; at: number; len: number } | null = null;
  for (const m of text.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)) {
    const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!best || date > best.date) best = { date, at: m.index ?? 0, len: m[0].length };
  }
  if (!best) return null;
  const t = /(\d{1,2}):(\d{2})/.exec(text.slice(best.at + best.len));
  return { date: best.date, start: t ? `${t[1].padStart(2, '0')}:${t[2]}` : '' };
}
/** Loại buổi nhắc tới trong tin (để gắn mã buổi và nhận ra buổi được thay thế). */
export function kindOfText(text: string): 'cam_ung' | 'sa_hinh' | 'dat' | 'san_tho' | 'lt' | '' {
  if (/cảm ứng/i.test(text)) return 'cam_ung';
  if (/sa hình/i.test(text)) return 'sa_hinh';
  if (/DAT|đường trường/.test(text)) return 'dat';
  if (/sân thô/i.test(text)) return 'san_tho';
  if (/lý thuyết/i.test(text)) return 'lt';
  return '';
}
const isNewItem = (x: QueueItem) => x.type === 'schedule' && /^(Lịch học thực hành mới|Lịch học mới|Giờ học đã được xếp|Lịch học đã thay đổi|Đổi lịch thực hành|Thầy \/ xe buổi học đã đổi)$/.test(x.title.trim());
const isCancelItem = (x: QueueItem) => /đã được hủy|đã hủy/i.test(`${x.title} ${x.message}`);
const isPlacedItem = (x: QueueItem) => !isCancelItem(x) && /đã được xếp|đã xếp|lịch chính thức/i.test(`${x.title} ${x.message}`);

/**
 * Tin còn giá trị để gửi cho học viên: bỏ tin lịch học (loại schedule) về buổi đã qua giờ bắt đầu (hoặc đã qua ngày nếu tin không nêu giờ) và tin "đã xếp"
 * của buổi đã có tin "đã hủy" (chỉ giữ tin hủy). Tin tiến độ, học phí và tin không nêu ngày luôn được giữ.
 */
export function liveItems(items: QueueItem[], now: { date: string; minutes: number }, existing?: Set<string>): QueueItem[] {
  const ev = (x: QueueItem) => (x.type === 'schedule' && x.title !== PROGRESS_ALERT_TITLE ? eventOf(`${x.title} ${x.message}`) : null);
  const key = (e: { date: string; start: string }) => `${e.date} ${e.start}`;
  const cancelled = new Set(items.filter(isCancelItem).map(ev).filter((e): e is { date: string; start: string } => !!e).map(key));
  return items.filter((x) => {
    const e = ev(x);
    if (!e) return true;
    const mm = /^(\d{2}):(\d{2})$/.exec(e.start), started = e.date < now.date || (e.date === now.date && (mm ? +mm[1] * 60 + +mm[2] <= now.minutes : false)), pastDay = e.date < now.date;
    if (mm ? started : pastDay) return false;
    if (isPlacedItem(x) && cancelled.has(key(e))) return false;
    if (!existing || !e.start) return true;
    // Chỉ tin về buổi CÒN TỒN TẠI mới có giá trị: buổi đã bị hủy, đổi giờ hoặc xếp lại thì bỏ tin lịch cũ của buổi đó
    if (isNewItem(x) && !existing.has(key(e))) return false;
    if (isCancelItem(x)) {
      if (items.some((y) => isNewItem(y) && ev(y) && key(ev(y)!) === key(e))) return false;   // học viên chưa từng nhận tin về buổi này: không báo "đã hủy"
      const kind = kindOfText(`${x.title} ${x.message}`);
      if (kind && items.some((y) => { const ey = isNewItem(y) ? ev(y) : null; return !!ey && ey.start !== '' && existing.has(key(ey)) && kindOfText(`${y.title} ${y.message}`) === kind; })) return false;   // đã có buổi mới thay thế: chỉ gửi lịch mới
    }
    return true;
  });
}
