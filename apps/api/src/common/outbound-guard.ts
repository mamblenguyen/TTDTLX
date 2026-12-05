import { hostname } from 'os';

/**
 * Chặn gửi thông báo ra ngoài (Web Push, Email, SMS, Zalo) khi chạy ở máy dev.
 * DB local thường là bản sao DB thật, chứa đăng ký thiết bị và khóa VAPID thật nên nếu không chặn,
 * thao tác thử ở local sẽ đẩy thông báo tới điện thoại người dùng thật.
 *
 * Thứ tự ưu tiên:
 *  1. Biến môi trường NOTIFY_SEND_ENABLED = 1/true → bật; 0/false → tắt (khóa cứng, nút ở Cài đặt không đổi được).
 *  2. Nút "Gửi thông báo ra ngoài" ở Cài đặt, nhưng chỉ có hiệu lực trên đúng máy đã bấm (lưu kèm tên máy), để khi sao chép DB
 *     sang máy khác thì trạng thái "bật" không đi theo.
 *  3. Mặc định: bật khi NODE_ENV là "production" (server thật) hoặc "test" (test e2e giả lập web-push), còn lại tắt.
 */
export interface OutboundSwitch { on: boolean; host: string }
export const OUTBOUND_KEY = 'dtlx_outbound_switch';

const flag = (v: string | undefined): boolean | null => {
  const x = (v ?? '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(x) ? true : ['0', 'false', 'no', 'off'].includes(x) ? false : null;
};
export function outboundDefault(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === 'production' || env.NODE_ENV === 'test';
}
/** Trạng thái hiện hành và nguồn quyết định (để hiển thị ở Cài đặt). */
export function outboundState(sw: OutboundSwitch | null | undefined, env: Record<string, string | undefined> = process.env, host: string = hostname()): { enabled: boolean; source: 'env' | 'switch' | 'default'; locked: boolean } {
  const f = flag(env.NOTIFY_SEND_ENABLED);
  if (f !== null) return { enabled: f, source: 'env', locked: true };
  if (sw && typeof sw.on === 'boolean' && sw.host === host) return { enabled: sw.on, source: 'switch', locked: false };
  return { enabled: outboundDefault(env), source: 'default', locked: false };
}
export function outboundEnabled(env: Record<string, string | undefined> = process.env, sw?: OutboundSwitch | null, host: string = hostname()): boolean {
  return outboundState(sw, env, host).enabled;
}

/** Đọc nút ở Cài đặt (nhớ 5 giây để không truy vấn DB ở mỗi lần gửi). */
let cache: { at: number; v: OutboundSwitch | null } | null = null;
export const resetOutboundCache = () => { cache = null; };
export async function outboundAllowed(settings: { get<T>(key: string): Promise<T | null> }): Promise<boolean> {
  if (!cache || Date.now() - cache.at > 5000) cache = { at: Date.now(), v: await settings.get<OutboundSwitch>(OUTBOUND_KEY).catch(() => null) };
  return outboundEnabled(process.env, cache.v);
}
