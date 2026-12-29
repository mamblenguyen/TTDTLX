/**
 * Nhập nhiều học viên một lần: dán danh sách từ Excel / Google Sheet (cột cách nhau bằng Tab, dấu phẩy hoặc chấm phẩy).
 * Phần thuần (không đụng CSDL) để kiểm thử. Cột mặc định: Họ tên, Số điện thoại, Hạng; dòng đầu là tiêu đề thì đọc theo tên cột.
 */
import { LICENSE_CLASSES } from './constants';
import { isEmail, normalizePhone, sanitizeText } from './fee-schedule';

export const IMPORT_MAX_ROWS = 200;
export type ImportField = 'name' | 'phone' | 'license' | 'cccd' | 'email' | 'note' | 'address' | 'province';
export interface ImportRow { line: number; name: string; phone: string; license: string; cccd: string; email: string; note: string; address: string; /** Cột "Tỉnh nơi ở" đúng như dán (chưa đối chiếu danh sách). */ province: string; errors: string[] }

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const HEAD: [ImportField, RegExp][] = [
  ['name', /^(ho va ten|ho ten|ten hoc vien|ten|hoten|name|full name)$/], ['phone', /^(so dien thoai|dien thoai|sdt|sdt lien he|phone|so dt|dt)$/],
  ['license', /^(hang|hang bang|hang gplx|hang dang ky|hang hoc|bang lai|license|hang xe)$/], ['cccd', /^(cccd|cmnd|can cuoc|can cuoc cong dan|so cccd)$/],
  ['email', /^(email|thu dien tu|mail)$/], ['note', /^(ghi chu|note|ghichu|nguon)$/],
  ['address', /^(dia chi|dia chi thuong tru|noi cu tru|cho o|address)$/], ['province', /^(tinh noi o|tinh|tinh thanh|tinh thanh pho|noi o|province)$/],
];
const DEFAULT_ORDER: ImportField[] = ['name', 'phone', 'license', 'cccd', 'email', 'note', 'address', 'province'];

/** Chọn dấu ngăn cột theo dòng đầu: Tab (dán từ bảng tính) > chấm phẩy > phẩy. */
export function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  return first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
}
export function splitLine(line: string, delim: string): string[] {
  const out: string[] = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"' && cur === '') q = true;
    else if (ch === delim) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

export function parseStudentImport(text: string): { rows: ImportRow[]; truncated: boolean; header: boolean } {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/).map((l, i) => ({ l, line: i + 1 })).filter((x) => x.l.trim());
  if (!lines.length) return { rows: [], truncated: false, header: false };
  const delim = detectDelimiter(text), firstCells = splitLine(lines[0].l, delim);
  const mapped = firstCells.map((c) => HEAD.find(([, re]) => re.test(strip(c)))?.[0] ?? null);
  const header = mapped.includes('name') || mapped.filter(Boolean).length >= 2;
  const order: (ImportField | null)[] = header ? mapped : DEFAULT_ORDER;
  const body = header ? lines.slice(1) : lines, truncated = body.length > IMPORT_MAX_ROWS;
  const rows = body.slice(0, IMPORT_MAX_ROWS).map(({ l, line }) => {
    const cells = splitLine(l, delim), v: Record<string, string> = {};
    order.forEach((f, i) => { if (f && v[f] === undefined) v[f] = cells[i] ?? ''; });
    const errors: string[] = [];
    const name = sanitizeText(v.name ?? '');
    if (!name) errors.push('Thiếu họ tên');
    const ph = normalizePhone(v.phone ?? ''); if (ph === null) errors.push('Số điện thoại không hợp lệ');
    const license = sanitizeText(v.license ?? '').toUpperCase().replace(/\s+/g, '');
    if (license && !LICENSE_CLASSES.includes(license)) errors.push(`Hạng "${license}" không hợp lệ`);
    const cccd = String(v.cccd ?? '').replace(/\s+/g, '');
    if (cccd && !/^[0-9]{12}$/.test(cccd)) errors.push('CCCD phải đủ 12 chữ số');
    const email = String(v.email ?? '').trim();
    if (email && !isEmail(email)) errors.push('Email không hợp lệ');
    return { line, name, phone: ph ?? '', license: LICENSE_CLASSES.includes(license) ? license : '', cccd, email, note: sanitizeText(v.note ?? '').slice(0, 500), address: sanitizeText(v.address ?? '').slice(0, 500), province: sanitizeText(v.province ?? '').slice(0, 100), errors };
  });
  return { rows, truncated, header };
}

/** 9 chữ số cuối để so trùng số điện thoại (0912… = +84912…). */
export const phoneKey = (p: string): string => { const d = String(p ?? '').replace(/[^0-9]/g, ''); return d.length >= 9 ? d.slice(-9) : ''; };

/** Đánh dấu dòng trùng trong chính danh sách (cùng số điện thoại hoặc CCCD) và dòng trùng hồ sơ đã có. */
export function markDuplicates(rows: ImportRow[], existingPhones: Set<string>, existingCccd: Set<string>): (ImportRow & { dup: string })[] {
  const seenP = new Set<string>(), seenC = new Set<string>();
  return rows.map((r) => {
    let dup = '';
    const pk = phoneKey(r.phone);
    if (pk) { if (existingPhones.has(pk)) dup = 'Số điện thoại đã có hồ sơ'; else if (seenP.has(pk)) dup = 'Trùng số điện thoại với dòng trên'; seenP.add(pk); }
    if (!dup && r.cccd) { if (existingCccd.has(r.cccd)) dup = 'CCCD đã có hồ sơ'; else if (seenC.has(r.cccd)) dup = 'Trùng CCCD với dòng trên'; seenC.add(r.cccd); }
    return { ...r, dup };
  });
}
