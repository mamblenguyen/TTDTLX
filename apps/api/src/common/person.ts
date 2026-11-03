/** Hồ sơ cá nhân dùng chung nhiều lần ghi danh – port business-enrollment.php (identity_keys, person_update, biz_cents). */
import { isDate } from './time';

export const IDENTITY_KEYS = ['cccd', 'gioi_tinh', 'ngay_sinh', 'cccd_ngay_cap', 'cccd_noi_cap', 'sdt', 'email', 'dia_chi', 'emergency_name', 'emergency_phone'] as const;
export const IDENTITY_LABELS: Record<string, string> = { cccd: 'CCCD', gioi_tinh: 'Giới tính', ngay_sinh: 'Ngày sinh', cccd_ngay_cap: 'Ngày cấp CCCD', cccd_noi_cap: 'Nơi cấp CCCD', sdt: 'Điện thoại', email: 'Thư điện tử', dia_chi: 'Địa chỉ', emergency_name: 'Người liên hệ khẩn cấp', emergency_phone: 'Điện thoại khẩn cấp' };
export type Res<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Số tiền dạng "123456" hoặc "123456.5" → số xu (biz_cents). */
export function toCents(value: unknown, positive = false): Res<number> {
  const m = typeof value === 'object' ? null : /^([0-9]{1,13})(?:\.([0-9]{1,2}))?$/.exec(String(value ?? ''));
  if (!m) return bad('Số tiền không hợp lệ.');
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
  return positive && cents <= 0 ? bad('Số tiền phải lớn hơn 0.') : { ok: true, value: cents };
}
export const centsToDecimal = (c: number) => (c < 0 ? '-' : '') + Math.floor(Math.abs(c) / 100) + '.' + String(Math.abs(c) % 100).padStart(2, '0');

/** Sửa form học viên có thay đổi thông tin dùng chung (khi có nhiều lần ghi danh) → bị chặn. */
export function identityChanged(name: string, before: { name: string; values: Record<string, string> }, posted: Record<string, unknown>): boolean {
  if (name !== before.name) return true;
  return IDENTITY_KEYS.some((k) => k in posted && posted[k] !== undefined && posted[k] !== null && String(posted[k]) !== String(before.values[k] ?? ''));
}

/** biz_person_update: kiểm tra và chuẩn hóa dữ liệu cá nhân dùng chung. */
export function validatePerson(input: Record<string, unknown>, today: string): Res<{ name: string; data: Record<string, string> }> {
  const text = (k: string, required: boolean, max: number): Res<string> => {
    const raw = input[k] ?? '';
    if (typeof raw === 'object') return bad(`Dữ liệu ${k} không hợp lệ.`);
    const v = String(raw).replace(/<[^>]*>/g, '').trim();
    return (required && v === '') || v.length > max ? bad(`Vui lòng kiểm tra ${k}.`) : { ok: true, value: v };
  };
  const n = text('full_name', true, 255); if (!n.ok) return n;
  const data: Record<string, string> = {};
  for (const k of IDENTITY_KEYS) { const r = text(k, ['cccd', 'ngay_sinh', 'sdt', 'dia_chi'].includes(k), k === 'dia_chi' ? 1000 : 255); if (!r.ok) return r; data[k] = r.value; }
  if (!/^[0-9]{12}$/.test(data.cccd)) return bad('CCCD phải có 12 chữ số.');
  for (const k of ['ngay_sinh', 'cccd_ngay_cap']) if (data[k] && !(isDate(data[k]) && data[k] <= today)) return bad('Ngày cá nhân không hợp lệ.');
  if (!(data.ngay_sinh < today)) return bad('Ngày sinh không hợp lệ.');
  for (const k of ['sdt', 'emergency_phone']) if (data[k] && !/^\+?[0-9]{9,15}$/.test(data[k])) return bad('Số điện thoại không hợp lệ.');
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return bad('Email không hợp lệ.');
  return { ok: true, value: { name: n.value, data } };
}
