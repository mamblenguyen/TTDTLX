import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';
import { jwtSecret } from '../auth/auth.service';

/**
 * Mã hóa một chuỗi bí mật (vd khóa tài khoản dịch vụ Google) trước khi lưu vào cơ sở dữ liệu: AES-256-GCM, khóa suy ra từ JWT_SECRET của server.
 * Lấy được bản sao cơ sở dữ liệu cũng không đọc được khóa nếu không có JWT_SECRET. Đổi JWT_SECRET thì khóa cũ không giải mã được (phải nhập lại).
 */
const key = () => scryptSync(jwtSecret(), 'ttdtlx-secret-box-v1', 32);
export function sealSecret(plain: string): string {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv), enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), enc.toString('base64url')].join(':');
}
export function openSecret(sealed: string): string | null {
  try {
    const [v, iv, tag, enc] = String(sealed ?? '').split(':');
    if (v !== 'v1' || !iv || !tag || !enc) return null;
    const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url')); d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}
