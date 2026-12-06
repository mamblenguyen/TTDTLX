/**
 * Bot đặt/đổi giờ học qua Zalo OA: phần logic thuần (không phụ thuộc DB) để kiểm thử.
 * Hội thoại KHÔNG lưu trạng thái: mọi lựa chọn nằm trong payload của nút bấm (dạng `b~hành-động~đối-số…`).
 */

export const SEP = '~';
/** Zalo chưa công bố rõ số nút tối đa mỗi tin; dùng 5 (số nút trong các ví dụ chính thức) cho an toàn. */
export const MAX_BUTTONS = 5;
export const MAX_TITLE = 100;
export const MAX_PAYLOAD = 1000;
export const PAGE_SIZE = MAX_BUTTONS - 1;   // chừa 1 nút cho "Xem thêm"

export interface BotButton { title: string; payload: string }
export interface BotMsg { text: string; buttons?: BotButton[] }

/** Dựng payload nút: `b~reg`, `b~times~sa_hinh~2026-12-18~0`… Đối số không được chứa dấu ~. */
export const enc = (...parts: (string | number)[]): string => ['b', ...parts].join(SEP);
export const btn = (title: string, ...parts: (string | number)[]): BotButton => ({ title: title.slice(0, MAX_TITLE), payload: enc(...parts).slice(0, MAX_PAYLOAD) });

/** Tin của học viên có phải là bấm nút của bot không (payload do chính ta dựng). */
export function parsePayload(text: string): { act: string; args: string[] } | null {
  const t = String(text ?? '').trim();
  if (!t.startsWith('b' + SEP)) return null;
  const [, act, ...args] = t.split(SEP);
  return act ? { act, args } : null;
}

/** Bỏ dấu, hạ chữ thường để so khớp từ khóa. */
export const plain = (s: string): string => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();

export type Intent = 'reg' | 'chg' | 'mine' | 'menu' | 'unknown';
/** Ý định từ tin gõ tay, chỉ bằng từ khóa rõ ràng; không đoán ngày giờ (ngày giờ luôn do học viên bấm chọn từ danh sách còn trống). */
export function intentOf(text: string): Intent {
  const t = plain(text);
  if (!t) return 'unknown';
  if (/^(menu|bat dau|start|help|giup|xin chao|chao|hi|hello|alo)\b/.test(t)) return 'menu';
  if (/(doi|dich|chuyen|hoan|thay doi|doi gio|doi lich|xin doi)/.test(t)) return 'chg';
  if (/(lich cua toi|xem lich|lich hoc cua|buoi hoc cua|lich minh|lich cua em|lich cua anh|lich cua chi)/.test(t)) return 'mine';
  if (/(dang ky|dat lich|dat gio|xin hoc|muon hoc|hoc sa hinh|hoc san tho|hoc dat|dang ki)/.test(t)) return 'reg';
  return 'unknown';
}

export const WEEKDAY = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
export const dmy = (d: string): string => String(d).split('-').reverse().join('/');
export const dmShort = (d: string): string => dmy(d).slice(0, 5);
export const weekday = (d: string): string => WEEKDAY[new Date(d + 'T00:00:00Z').getUTCDay()] ?? '';
export const dayLabel = (d: string): string => `${weekday(d)} ${dmShort(d)}`;

export const addDaysStr = (d: string, n: number): string => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/** Cắt một trang: trả các phần tử của trang và có còn trang sau không. */
export function pageOf<T>(items: T[], page: number, per = PAGE_SIZE): { rows: T[]; more: boolean } {
  const p = Number.isInteger(page) && page > 0 ? page : 0;
  return { rows: items.slice(p * per, (p + 1) * per), more: items.length > (p + 1) * per };
}

/** Ngữ cảnh đặt/đổi: `c<hạng mục>` hoặc `m<mã buổi học cần đổi>`. */
export type Ctx = { kind: 'book'; cat: string } | { kind: 'move'; sessionId: number };
export const ctxOf = (s: string): Ctx | null => {
  if (/^m\d+$/.test(s)) return { kind: 'move', sessionId: +s.slice(1) };
  if (/^c[a-z_]{2,30}$/.test(s)) return { kind: 'book', cat: s.slice(1) };
  return null;
};
export const ctxKey = (c: Ctx): string => (c.kind === 'move' ? 'm' + c.sessionId : 'c' + c.cat);

/** Chuỗi khung giờ của hệ thống: `giáoviên|xe|ngày|bắt đầu|kết thúc`. */
export const SLOT_RE = /^\d+\|\d+\|\d{4}-\d{2}-\d{2}\|\d{2}:\d{2}\|\d{2}:\d{2}$/;
export const slotParts = (s: string) => { const [teacher, vehicle, date, start, end] = String(s).split('|'); return { teacher: +teacher, vehicle: +vehicle, date, start, end }; };

/** Mỗi cửa sổ giờ chỉ giữ một khung (giáo viên/xe đầu tiên còn trống), sắp theo giờ bắt đầu. */
export function uniqueWindows<T extends { start: string; end: string }>(slots: T[]): T[] {
  const seen = new Set<string>(), out: T[] = [];
  for (const s of [...slots].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))) {
    const k = s.start + '-' + s.end;
    if (!seen.has(k)) { seen.add(k); out.push(s); }
  }
  return out;
}

/** Bảo đảm mỗi tin có tối đa MAX_BUTTONS nút và tiêu đề/payload không vượt giới hạn Zalo. */
export function sanitize(m: BotMsg): BotMsg {
  const buttons = (m.buttons ?? []).slice(0, MAX_BUTTONS).map((b) => ({ title: String(b.title).slice(0, MAX_TITLE), payload: String(b.payload).slice(0, MAX_PAYLOAD) }));
  return { text: String(m.text).slice(0, 2000), ...(buttons.length ? { buttons } : {}) };
}

/** Dựng thân yêu cầu gửi tin tư vấn (có nút bấm nếu có). Nút dùng `oa.query.hide`: bấm xong Zalo gửi payload về OA như một tin của học viên, không hiện ra khung chat. */
export function csBody(userId: string, m: BotMsg) {
  const s = sanitize(m);
  return {
    recipient: { user_id: userId },
    message: {
      text: s.text,
      ...(s.buttons ? { attachment: { type: 'template', payload: { buttons: s.buttons.map((b) => ({ title: b.title, type: 'oa.query.hide', payload: b.payload })) } } } : {}),
    },
  };
}

/** Khóa API của bot (n8n gọi vào): so sánh thời gian không đổi; chưa cấu hình khóa thì từ chối mọi yêu cầu. */
export function botKeyOk(expected: string | undefined, got: string | undefined): boolean {
  const a = Buffer.from(String(expected ?? '')), b = Buffer.from(String(got ?? ''));
  if (!a.length || a.length < 16) return false;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return a.length === b.length && require('crypto').timingSafeEqual(a, b);
}

/** Bộ nhớ nhỏ chống xử lý trùng một tin (Zalo/n8n có thể gửi lại). Trả true nếu đã thấy. */
export class SeenSet {
  private ids = new Set<string>();
  constructor(private max = 500) {}
  seen(id: string): boolean {
    if (!id) return false;
    if (this.ids.has(id)) return true;
    this.ids.add(id);
    if (this.ids.size > this.max) this.ids.delete(this.ids.values().next().value as string);
    return false;
  }
}
