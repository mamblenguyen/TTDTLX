/**
 * Zalo OA "tin tư vấn": gửi tin tự soạn cho người dùng đã tương tác với OA, theo user_id (không theo số điện thoại).
 * Hàm thuần để kiểm thử: đọc sự kiện webhook, khớp học viên, kiểm tra khung thời gian, dựng yêu cầu gửi.
 */
import { createHash, timingSafeEqual } from 'crypto';
import { zaloPhone } from './notify-delivery';

export const CS_DEFAULT_HOURS = 24;
export const CS_URL = 'https://openapi.zalo.me/v3.0/oa/message/cs';

export interface ZaloEvent { kind: 'follow' | 'unfollow' | 'text' | 'other'; userId: string; text: string; at: Date | null; raw: string }

/** Sự kiện webhook của OA: follow / unfollow / user_send_text. Các sự kiện khác (ảnh, file…) vẫn tính là tương tác. */
export function parseZaloEvent(body: any): ZaloEvent | null {
  if (!body || typeof body !== 'object') return null;
  const name = String(body.event_name ?? ''), userId = String(body.sender?.id ?? body.follower?.id ?? body.user_id_by_app ?? '');
  if (!name || !/^[0-9A-Za-z_-]{3,64}$/.test(userId)) return null;
  const ts = Number(body.timestamp), at = Number.isFinite(ts) && ts > 0 ? new Date(ts < 1e12 ? ts * 1000 : ts) : null;
  if (name === 'follow') return { kind: 'follow', userId, text: '', at, raw: name };
  if (name === 'unfollow') return { kind: 'unfollow', userId, text: '', at, raw: name };
  if (name === 'user_send_text') return { kind: 'text', userId, text: String(body.message?.text ?? '').slice(0, 1000), at, raw: name };
  if (name.startsWith('user_send_') || name.startsWith('user_')) return { kind: 'other', userId, text: '', at, raw: name };
  return null;
}

/** Số điện thoại và mã hồ sơ viết trong tin nhắn học viên (để tự gắn user_id với hồ sơ). */
export function keysFromText(text: string): { phones: string[]; codes: string[] } {
  const s = String(text ?? '');
  const phones = [...new Set((s.match(/(?:\+?84|0)[\s.-]?\d(?:[\s.-]?\d){7,9}/g) ?? []).map((m) => m.replace(/[\s.-]/g, '')).map((p) => p.replace(/^\+?84/, '0')).filter((p) => /^0\d{9,10}$/.test(p)))];
  const codes = [...new Set((s.match(/HV[-\s]?\d{3,8}/gi) ?? []).map((c) => c.toUpperCase().replace(/\s/g, '-').replace(/^HV(?=\d)/, 'HV-')))];
  return { phones, codes };
}

/** Số điện thoại lưu trong hồ sơ về dạng 0xxxxxxxxx để so khớp. */
export const localPhone = (p: string | null | undefined): string => { const z = zaloPhone(p); return z ? '0' + z.slice(2) : ''; };

/** Chữ ký webhook: sha256(app_id + nội dung gốc + timestamp + khóa bí mật OA), dạng hex; header có thể có tiền tố "mac=". */
export function zaloSignature(appId: string, rawBody: string, timestamp: string | number, secret: string): string {
  return createHash('sha256').update(String(appId) + rawBody + String(timestamp) + secret).digest('hex');
}
export function signatureOk(appId: string, rawBody: string, timestamp: string | number, secret: string, header: string | undefined): boolean {
  if (!secret) return true;            // chưa cấu hình khóa bí mật thì không xác thực được
  if (!header) return false;
  const got = String(header).replace(/^mac=/i, '').trim().toLowerCase(), want = zaloSignature(appId, rawBody, timestamp, secret);
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/** Còn trong khung cho phép gửi tin tư vấn kể từ lần tương tác gần nhất của học viên. */
export function windowOk(lastAt: Date | null | undefined, now: Date, hours: number): boolean {
  if (!lastAt) return false;
  const h = Number.isFinite(hours) && hours > 0 ? hours : CS_DEFAULT_HOURS;
  return now.getTime() - lastAt.getTime() <= h * 3600_000 && now.getTime() >= lastAt.getTime() - 60_000;
}

export function csRequest(userId: string, text: string) {
  return { url: CS_URL, body: { recipient: { user_id: userId }, message: { text: String(text).slice(0, 2000) } } };
}
export type CsRequest = ReturnType<typeof csRequest>;

/** Nội dung gửi: tiêu đề và nội dung gộp trong một tin. */
export const csText = (title: string, message: string) => (title ? `${title}\n${message}` : message).slice(0, 2000);

/** Chế độ thử (biến ZALO_TEST_USERS, user_id Zalo cách nhau dấu phẩy): chỉ xử lý những người này, mọi người khác bị bỏ qua hoàn toàn. Trống = xử lý tất cả. */
export function testUsers(raw: string | undefined): Set<string> | null {
  const list = String(raw ?? '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  return list.length ? new Set(list) : null;
}
export const testUserAllowed = (userId: string, raw: string | undefined = process.env.ZALO_TEST_USERS): boolean => { const set = testUsers(raw); return !set || set.has(userId); };
