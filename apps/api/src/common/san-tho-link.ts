/**
 * Link đăng ký sân thô không cần đăng nhập: `<id36>.<hạn36>.<chữ ký>`. Chữ ký HMAC theo khóa bí mật của hệ thống;
 * hạn tính theo "số ngày kể từ 1970 (giờ Việt Nam)" nên link tự hết hạn và sửa số trong link thì chữ ký sai.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import { publicOrigin } from './tin-text';

export const SAN_THO_LINK_DAYS = 14;
/** Chữ ký thô (base64url có thể chứa `-` và `_`: chat/Zalo hay cắt ký tự đó ở cuối link làm link hỏng). */
const rawSig = (studentId: number, exp: number, secret: string) => createHmac('sha256', secret).update(`san-tho-link:${studentId}:${exp}`).digest('base64url').slice(0, 24);
/** Chữ ký dùng cho mã MỚI: chỉ chữ và số (`-` → `x`, `_` → `y`). Mã cũ (có `-`, `_`) vẫn được chấp nhận khi kiểm tra. */
export const alnum = (s: string) => s.replace(/-/g, 'x').replace(/_/g, 'y');
const sig = (studentId: number, exp: number, secret: string) => alnum(rawSig(studentId, exp, secret));
const sameSig = (given: string, studentId: number, exp: number, secret: string) => [sig(studentId, exp, secret), rawSig(studentId, exp, secret)].some((w) => { const a = Buffer.from(given), b = Buffer.from(w); return a.length === b.length && timingSafeEqual(a, b); });
/** Số ngày (giờ Việt Nam) kể từ 1970-01-01. */
export const dayNumberVN = (now = Date.now()) => Math.floor((now + 7 * 3600e3) / 86400e3);

export function makeSanThoToken(studentId: number, secret: string, now = Date.now(), days = SAN_THO_LINK_DAYS): { token: string; exp: number } {
  const exp = dayNumberVN(now) + days;
  return { token: `${studentId.toString(36)}.${exp.toString(36)}.${sig(studentId, exp, secret)}`, exp };
}

export type SanThoTokenState = { ok: true; studentId: number; exp: number } | { ok: false; reason: 'invalid' | 'expired' };
export function checkSanThoToken(token: unknown, secret: string, now = Date.now()): SanThoTokenState {
  const m = /^([0-9a-z]{1,10})\.([0-9a-z]{1,8})\.([A-Za-z0-9_-]{24})$/.exec(String(token ?? ''));
  if (!m) return { ok: false, reason: 'invalid' };
  const studentId = parseInt(m[1], 36), exp = parseInt(m[2], 36);
  if (!(studentId > 0) || !(exp > 0)) return { ok: false, reason: 'invalid' };
  if (!sameSig(m[3], studentId, exp, secret)) return { ok: false, reason: 'invalid' };
  return exp < dayNumberVN(now) ? { ok: false, reason: 'expired' } : { ok: true, studentId, exp };
}

/** Ngày hết hạn của link dạng YYYY-MM-DD (giờ Việt Nam). */
export const expDate = (exp: number) => new Date(exp * 86400e3).toISOString().slice(0, 10);

/** Địa chỉ đầy đủ của link; rỗng nếu chưa cấu hình WEB_ORIGIN. */
export function sanThoLinkUrl(studentId: number, secret: string, origin = publicOrigin(), page = 'dang-ky-san-tho'): { url: string; exp: number } {
  const base = origin.split(',')[0].trim().replace(/\/+$/, '');
  const { token, exp } = makeSanThoToken(studentId, secret);
  return { url: base ? `${base}/admin/${page}?t=${token}` : '', exp };
}
