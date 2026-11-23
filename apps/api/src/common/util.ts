import { BadRequestException } from '@nestjs/common';
import { dateToDb, isDate } from './time';

/** Lấy các khóa được phép từ dữ liệu gửi lên (chống ghi đè trường lạ). */
export function pick<T extends Record<string, any>>(obj: T, keys: string[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const k of keys) if (obj && k in obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}
export const str = (v: unknown, max = 255): string | null => { if (v === null || v === undefined) return null; const s = String(v).trim(); return s === '' ? null : s.slice(0, max); };
export const reqStr = (v: unknown, label: string, max = 255): string => { const s = str(v, max); if (!s) throw new BadRequestException(`Vui lòng nhập ${label}.`); return s; };
export const dateOrNull = (v: unknown, label = 'Ngày'): Date | null => {
  if (v === null || v === undefined || v === '') return null;
  if (!isDate(v)) throw new BadRequestException(`${label} không hợp lệ.`);
  return dateToDb(v);
};
export const intOrNull = (v: unknown): number | null => { if (v === null || v === undefined || v === '' || v === 0 || v === '0') return null; const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
export const money = (v: unknown, label = 'Số tiền'): number => { const n = Number(v ?? 0); if (!Number.isFinite(n) || n < 0) throw new BadRequestException(`${label} không hợp lệ.`); return Math.round(n * 100) / 100; };
export const page = (q: any) => { const p = Math.max(1, parseInt(q?.page ?? '1', 10) || 1); const limit = Math.min(200, Math.max(1, parseInt(q?.limit ?? '20', 10) || 20)); return { skip: (p - 1) * limit, take: limit, page: p, limit }; };
