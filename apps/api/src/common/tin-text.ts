/** Làm sạch nội dung tin gửi học viên: địa chỉ website công khai và che số CCCD. Hàm thuần. */

const LOCAL_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
export const PUBLIC_ORIGIN_DEFAULT = 'https://admin.trungtamdaylaixe.vn';
export const isLocalOrigin = (o: string) => LOCAL_RE.test(String(o ?? '').trim());

/**
 * Địa chỉ gốc công khai của website để đưa vào link trong tin: PUBLIC_ORIGIN, rồi WEB_ORIGIN (lấy địa chỉ đầu tiên không phải localhost).
 * Ở production mà chỉ có localhost (hoặc chưa cấu hình) thì dùng địa chỉ mặc định của trung tâm, không bao giờ đưa localhost vào tin.
 */
export function publicOrigin(env: Record<string, string | undefined> = process.env): string {
  const list = [env.PUBLIC_ORIGIN, env.WEB_ORIGIN].flatMap((v) => String(v ?? '').split(',')).map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const good = list.find((o) => !isLocalOrigin(o));
  if (good) return good;
  return env.NODE_ENV === 'production' ? PUBLIC_ORIGIN_DEFAULT : list[0] ?? '';
}

/** Thay địa chỉ localhost trong tin (tạo lúc cấu hình sai) bằng địa chỉ công khai hiện tại. */
export function fixLocalLinks(text: string, origin = publicOrigin()): string {
  const o = String(origin ?? '').trim().replace(/\/+$/, '');
  return !o || isLocalOrigin(o) ? String(text ?? '') : String(text ?? '').replace(/https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/gi, o);
}

/** "…1234" (4 số cuối); rỗng nếu không có số CCCD hợp lệ. */
export const cccdCuoi = (cccd: unknown): string => { const d = String(cccd ?? '').replace(/\D/g, ''); return d.length >= 9 ? '…' + d.slice(-4) : ''; };
/** Chữ ghi ở dòng "Tài khoản": không ghi đủ số CCCD. */
export const taiKhoanCccd = (cccd: unknown): string => { const m = cccdCuoi(cccd); return m ? `số CCCD của bạn (${m})` : 'số CCCD của bạn'; };
/** Che mọi chuỗi đúng 12 chữ số (số CCCD) còn sót trong tin đã tạo từ trước. */
export const maskCccdInText = (text: string): string => String(text ?? '').replace(/(?<!\d)\d{8}(\d{4})(?!\d)/g, '…$1');

/** Làm sạch một đoạn tin: link localhost → địa chỉ công khai, che số CCCD. */
export const cleanTinText = (text: string, origin = publicOrigin()): string => maskCccdInText(fixLocalLinks(text, origin));
