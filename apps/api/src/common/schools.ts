/**
 * Trường đào tạo: mỗi trường có một link học online 120 giờ (treo giờ) riêng. Người quản lý chọn trường cho từng học viên
 * (thêm / sửa hồ sơ) hoặc cho cả khóa (Lớp học); mọi tin có link treo giờ dùng treoGioLink: trường của khóa → trường trong hồ sơ → link chung.
 * Từ 02/01/2027 hệ thống TỰ gửi link khi đã xác định được trường theo khóa hoặc hồ sơ (link-khoa.service.ts); link chung chỉ dùng cho nút gửi tay.
 * Tài khoản (số CCCD) và mật khẩu mặc định dùng chung cho mọi trường. Hàm thuần, không đụng CSDL.
 */
export interface School { id: number; name: string; link: string; note: string }
export const SCHOOLS_KEY = 'truong_dao_tao';
/** Ba trường có sẵn khi chưa cấu hình (theo thông tin trung tâm 21/12/2026). */
export const DEFAULT_SCHOOLS: School[] = [
  { id: 1, name: 'Cần Thơ (BXT)', link: 'https://shlxcgdbcantho.huelms.com', note: '' },
  { id: 2, name: 'Vị Thanh', link: 'https://ttdtvithanh.huelms.com', note: '' },
  { id: 3, name: 'Tây Đô', link: 'https://shlxcgdbtaydo.huelms.com', note: '' },
];

const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
export const schoolLinkOk = (v: string) => /^https?:\/\/[^\s/]+\.[^\s]{2,}$/i.test(v);
/** "shlxcgdbcantho.huelms.com" → "https://shlxcgdbcantho.huelms.com". */
export const cleanLink = (v: unknown) => { const t = text(v, 300); return t && !/^https?:\/\//i.test(t) ? 'https://' + t : t; };

/** Danh sách lưu trong cài đặt; chưa từng lưu (null) thì dùng ba trường mặc định. */
export function normalizeSchools(raw: unknown): School[] {
  if (!Array.isArray(raw)) return DEFAULT_SCHOOLS.map((s) => ({ ...s }));
  const out: School[] = [], seen = new Set<number>();
  for (const r of raw) {
    const id = Math.trunc(Number((r as any)?.id)), name = text((r as any)?.name, 100), link = cleanLink((r as any)?.link);
    if (!(id > 0) || seen.has(id) || !name) continue;
    seen.add(id); out.push({ id, name, link: schoolLinkOk(link) ? link : '', note: text((r as any)?.note, 300) });
  }
  return out;
}

/** Lỗi khi thêm / sửa một trường (rỗng nếu hợp lệ). id = 0 là thêm mới. */
export function schoolErrors(input: { id: number; name: string; link: string }, list: School[]): string[] {
  const e: string[] = [];
  if (!input.name) e.push('Vui lòng nhập tên trường.');
  if (!input.link) e.push('Vui lòng nhập link học online 120 giờ của trường.');
  else if (!schoolLinkOk(input.link)) e.push('Link không hợp lệ (ví dụ https://shlxcgdbcantho.huelms.com).');
  if (input.id && !list.some((s) => s.id === input.id)) e.push('Không tìm thấy trường cần sửa.');
  if (input.name && list.some((s) => s.id !== input.id && fold(s.name) === fold(input.name))) e.push('Đã có trường cùng tên.');
  return e;
}

/** Thêm (id = 0) hoặc sửa một trường; trả danh sách mới và trường vừa lưu. Gọi schoolErrors trước. */
export function upsertSchool(list: School[], input: { id: number; name: string; link: string; note?: string }): { list: School[]; saved: School } {
  const saved: School = { id: input.id || Math.max(0, ...list.map((s) => s.id)) + 1, name: input.name, link: input.link, note: input.note ?? '' };
  return { list: input.id ? list.map((s) => (s.id === input.id ? saved : s)) : [...list, saved], saved };
}

/** Mã trường lưu trên hồ sơ học viên (data.truong_id); 0 nếu chưa chọn. */
export const schoolIdOf = (data: unknown): number => { const n = Math.trunc(Number((data as any)?.truong_id)); return n > 0 ? n : 0; };
export const schoolOf = (list: School[], data: unknown): School | null => { const id = schoolIdOf(data); return id ? list.find((s) => s.id === id) ?? null : null; };

/** Trường của khóa nếu đã chọn và có link. */
export const truongCoLink = (list: School[], khoaTruongId: number): School | null => (khoaTruongId ? list.find((s) => s.id === khoaTruongId && !!s.link) ?? null : null);

/**
 * Link treo giờ gửi cho học viên, theo thứ tự: (1) trường của khóa học viên đang học (`khoaTruongId`, 0 = không có khóa hoặc khóa chưa chọn trường);
 * (2) trường đã chọn trong hồ sơ; (3) link chung đang cấu hình (`fallback`). Trường đã xóa hoặc chưa có link thì xét bước kế tiếp.
 */
export function treoGioLink(list: School[], khoaTruongId: number, data: unknown, fallback: string): { link: string; school: School | null; theoKhoa: boolean } {
  const k = truongCoLink(list, khoaTruongId);
  if (k) return { link: k.link, school: k, theoKhoa: true };
  const s = schoolOf(list, data);
  return s?.link ? { link: s.link, school: s, theoKhoa: false } : { link: fallback, school: null, theoKhoa: false };
}
/** Trường đã xác định của học viên (khóa → hồ sơ, trường phải có link); null = chưa biết trường, chưa tự gửi link. */
export const truongCuaHocVien = (list: School[], khoaTruongId: number, data: unknown): School | null => treoGioLink(list, khoaTruongId, data, '').school;
