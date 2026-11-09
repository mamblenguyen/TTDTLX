import { AsyncLocalStorage } from 'node:async_hooks';

/** Ngữ cảnh của request hiện tại (IP người dùng) để nhật ký thao tác ghi được địa chỉ mà không đổi chữ ký các hàm. */
export interface RequestContext { ip: string | null }
const store = new AsyncLocalStorage<RequestContext>();

/** IP thật: Next (tầng tin cậy) chuyển qua x-forwarded-for; gọi trực tiếp thì lấy địa chỉ kết nối. */
export function clientIpOf(headers: Record<string, unknown>, remote?: string | null): string | null {
  const fwd = String(headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  const raw = fwd || String(remote ?? '').trim();
  const ip = raw.replace(/^::ffff:/, '');
  return /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
}

export const requestContext = (req: any, _res: any, next: () => void) => store.run({ ip: clientIpOf(req.headers ?? {}, req.socket?.remoteAddress) }, next);
export const currentIp = () => store.getStore()?.ip ?? null;
