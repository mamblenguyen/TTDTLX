import { boDiemDen, normName, parseLineRange } from './sheet-plan';

/**
 * Nhận dạng dòng học viên người sắp lịch gõ tay trên Sheet (hàm thuần, có test):
 *   `7h30-11h | KDC | Trương Quốc Hưng | 19/04/2008 | B(STĐ) | 0945728277 | Hẹn 85 | -`
 *   `7h30-11h | Sân thô | Họ tên | dd/mm/yyyy | Lớp | SĐT | - | Xe 65A-xxx.xx`
 * Dòng chữ tự do (CẢM ỨNG…, TRỰC THI…, ghi chú) không nhận là dòng học viên.
 */
export interface SheetStudentLine { from: string | null; to: string | null; kind: string; name: string; dob: string; klass: string; phone: string; note: string; plate: string }

const alnum = (t: string): number => (t.match(/[\p{L}\p{N}]/gu) ?? []).length;
const digits = (t: string): string => String(t ?? '').replace(/\D/g, '');
/** So khớp số điện thoại theo 9 số cuối (bỏ 0 đầu / +84). */
export const phoneKey = (t: string): string => { const d = digits(t); return d.length >= 9 ? d.slice(-9) : ''; };
/** Biển số chỉ giữ chữ và số, viết hoa: "65A-417.37" = "65a 41737". */
export const plateKey = (t: string): string => String(t ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');

export function parseStudentLine(line: string): SheetStudentLine | null {
  const parts = String(line ?? '').split('|').map((x) => boDiemDen(x).trim());   // " → Đồng Tháp" là tỉnh điểm đến, không phải tên
  if (parts.length < 6) return null;
  const dobM = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(parts[3]); if (!dobM) return null;
  const d = +dobM[1], m = +dobM[2], y = +dobM[3]; if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null;
  const name = parts[2].replace(/\s+/g, ' '); if (alnum(name) < 3 || /^[\d\s/+.-]+$/.test(name)) return null;
  const range = parseLineRange(parts[0]), plate = /\bxe\s+([0-9]{2}[A-Za-z][0-9A-Za-z.\- ]{3,})/i.exec(parts.slice(6).join(' | '));
  return {
    from: range?.[0] ?? null, to: range?.[1] ?? null, kind: parts[1], name, dob: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    klass: parts[4] === '-' ? '' : parts[4], phone: parts[5] === '-' ? '' : parts[5], note: parts.slice(6).filter((x) => x && x !== '-').join(' | '), plate: plate ? plateKey(plate[1]) : '',
  };
}

export type SheetCategory = 'san_tho' | 'sa_hinh' | 'duong_truong' | 'thi_thu';
/**
 * Loại buổi theo chữ ở cột thứ hai của dòng. `KDC` là buổi SÂN THÔ nhưng tập tại KDC (không tập trong sân): loại sân thô + địa điểm KDC.
 * Chữ khác không phải tên loại là ĐỊA ĐIỂM: ghi vào địa điểm của buổi, còn loại buổi do người duyệt chọn.
 * `category` null = chưa biết loại; `supported` false = loại hệ thống chưa nhận từ Sheet (cảm ứng, thi, lý thuyết).
 */
export function categoryOfKind(kind: string): { category: SheetCategory | null; supported: boolean; label: string; location: string } {
  const k = normName(kind).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!k || k === '-') return { category: null, supported: true, label: '', location: '' };
  if (/\bcam ung\b|\bly thuyet\b|^lt$|^thi$|\bthi (sat hach|tot nghiep|chinh thuc)\b/.test(k)) return { category: null, supported: false, label: kind.trim(), location: '' };   // phải kiểm tra trước: "cảm ứng sa hình" không phải "sa hình"
  if (/^kdc\b/.test(k)) return { category: 'san_tho', supported: true, label: 'Sân thô (tại KDC)', location: 'KDC' };
  if (/\bsan tho\b/.test(k)) return { category: 'san_tho', supported: true, label: 'Sân thô', location: '' };
  if (/\bsa hinh\b|^sh$/.test(k)) return { category: 'sa_hinh', supported: true, label: 'Sa hình', location: '' };
  if (/\bduong truong\b|^dat$|\bdat\b/.test(k)) return { category: 'duong_truong', supported: true, label: 'Đường trường (DAT)', location: '' };
  if (/\bthi thu\b/.test(k)) return { category: 'thi_thu', supported: true, label: 'Thi thử', location: '' };
  return { category: null, supported: true, label: '', location: kind.trim().slice(0, 100) };   // chữ lạ (vd. KDC) = địa điểm
}

export interface MatchStudent { id: number; name: string; dob: string | null; phone: string | null }
export type StudentMatch = { kind: 'one'; id: number } | { kind: 'none' } | { kind: 'many'; ids: number[] };
/** Khớp CHẶT với học viên đã có: cùng họ tên (không phân biệt dấu/hoa thường) VÀ cùng ngày sinh; nếu ngày sinh lệch thì phải cùng số điện thoại. Không khớp mờ, không bao giờ tạo học viên. */
export function matchStudent(line: Pick<SheetStudentLine, 'name' | 'dob' | 'phone'>, students: MatchStudent[]): StudentMatch {
  const nk = normName(line.name), byName = students.filter((s) => normName(s.name) === nk);
  if (!byName.length) return { kind: 'none' };
  const pk = phoneKey(line.phone), samePhone = (s: MatchStudent) => !!pk && phoneKey(s.phone ?? '') === pk;
  const strong = byName.filter((s) => s.dob === line.dob);
  if (strong.length === 1) return { kind: 'one', id: strong[0].id };
  if (strong.length > 1) { const t = strong.filter(samePhone); return t.length === 1 ? { kind: 'one', id: t[0].id } : { kind: 'many', ids: strong.map((s) => s.id) }; }
  const byPhone = byName.filter(samePhone);
  return byPhone.length === 1 ? { kind: 'one', id: byPhone[0].id } : byPhone.length > 1 ? { kind: 'many', ids: byPhone.map((s) => s.id) } : { kind: 'none' };
}
