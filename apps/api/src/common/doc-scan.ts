/** Tách thông tin từ chữ đọc được (OCR) trên CCCD và GPLX. Chỉ lấy phần chắc chắn; trường nào không đọc được thì bỏ trống để người nhập tự điền. */
export interface ScanFields {
  so?: string; ho_ten?: string; ngay_sinh?: string; gioi_tinh?: string; dia_chi?: string; que_quan?: string;
  ngay_cap?: string; noi_cap?: string; het_han?: string; hang?: string;
}

/** Bỏ dấu, chữ thường, gộp khoảng trắng: để so khớp nhãn dù OCR sai dấu. */
export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();

const validDate = (d: number, m: number, y: number) => y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
/** Mọi ngày dd/mm/yyyy trong chuỗi, đổi sang yyyy-mm-dd (bỏ ngày không hợp lệ). */
export function datesIn(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/(\d{1,2})\s*[\/\-.,]\s*(\d{1,2})\s*[\/\-.,]\s*(\d{4})/g)) { const d = +m[1], mo = +m[2], y = +m[3]; if (validDate(d, mo, y)) out.push(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`); }
  return out;
}
const lines = (text: string) => text.split(/\r?\n/).map((l) => l.replace(/[|_~=]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
/** Giá trị của nhãn: phần sau dấu ':' cùng dòng, nếu trống thì dòng kế tiếp. */
function valueAfter(ls: string[], label: RegExp, take = 1): string {
  for (let i = 0; i < ls.length; i++) {
    if (!label.test(fold(ls[i]))) continue;
    const same = ls[i].includes(':') ? ls[i].slice(ls[i].lastIndexOf(':') + 1).trim() : '';
    const vals = [same, ...ls.slice(i + 1, i + 1 + take)].filter((v) => v.length > 1);
    if (vals.length) return vals.slice(0, take).join(', ').replace(/^[\s:.\-]+/, '');
  }
  return '';
}
const titleCase = (s: string) => s.toLowerCase().replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase());
const cleanName = (s: string) => s.replace(/[^A-Za-zÀ-ỹĐđ\s]/g, ' ').replace(/\s+/g, ' ').trim();
const idNumber = (text: string): string => {
  const m = text.replace(/(\d)[ .](?=\d)/g, '$1').match(/\b\d{12}\b/);
  return m ? m[0] : '';
};

/** Mặt trước hoặc mặt sau CCCD (gộp chữ của cả hai mặt cũng được). */
export function parseCccd(text: string): ScanFields {
  const ls = lines(text), f: ScanFields = {}, all = ls.join('\n');
  const so = idNumber(all); if (so) f.so = so;
  const name = valueAfter(ls, /ho va ten|full name/);
  if (name) { const n = cleanName(name); if (n.split(' ').length >= 2) f.ho_ten = titleCase(n); }
  const dobLine = ls.findIndex((l) => /ngay sinh|date of birth/.test(fold(l)));
  if (dobLine >= 0) { const d = datesIn(ls.slice(dobLine, dobLine + 2).join(' '))[0]; if (d) f.ngay_sinh = d; }
  const sex = fold(all).match(/(?:gioi tinh|sex)[^:\n]{0,12}:\s*(nam|nu)\b/); if (sex) f.gioi_tinh = sex[1] === 'nam' ? 'Nam' : 'Nữ';
  const addr = valueAfter(ls, /noi thuong tru|place of residence/, 2); if (addr) f.dia_chi = addr;
  const home = valueAfter(ls, /que quan|place of origin/, 1); if (home) f.que_quan = home;
  const issueLine = ls.findIndex((l) => /ngay,? ?thang,? ?nam|date of issue|ngay cap/.test(fold(l)));
  let issue = issueLine >= 0 ? datesIn(ls.slice(issueLine, issueLine + 2).join(' '))[0] : '';
  if (!issue) issue = datesIn(all).find((d) => d !== f.ngay_sinh && d > (f.ngay_sinh ?? '')) ?? '';
  if (issue && issue !== f.ngay_sinh) f.ngay_cap = issue;
  const ff = fold(all);
  if (/quan ly hanh chinh ve trat tu xa hoi|quan ly hanh chinh/.test(ff)) f.noi_cap = 'Cục Cảnh sát quản lý hành chính về trật tự xã hội';
  else if (/cuc canh sat dang ky|dang ky, quan ly cu tru/.test(ff)) f.noi_cap = 'Cục Cảnh sát quản lý hành chính về trật tự xã hội';
  else if (/bo cong an/.test(ff)) f.noi_cap = 'Bộ Công an';
  return f;
}

const GPLX_CLASSES = ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B', 'C1', 'C', 'D1', 'D2', 'D', 'E', 'FB2', 'FC', 'FD', 'FE', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'];
/** Mặt trước GPLX (thẻ PET): số, họ tên, ngày sinh, nơi cư trú, ngày cấp, hạng, có giá trị đến, nơi cấp. */
export function parseGplx(text: string): ScanFields {
  const ls = lines(text), f: ScanFields = {}, all = ls.join('\n');
  const noLine = all.match(/\b(?:no|so)\s*[:.]?\s*(\d[\d ]{8,14}\d)/i); const so = noLine ? noLine[1].replace(/\s/g, '') : idNumber(all); if (so) f.so = so;
  const name = valueAfter(ls, /ho ten|full name|\bname\b/); if (name) { const n = cleanName(name); if (n.split(' ').length >= 2) f.ho_ten = titleCase(n); }
  const dobLine = ls.findIndex((l) => /sinh ngay|date of birth|ngay sinh/.test(fold(l)));
  if (dobLine >= 0) { const d = datesIn(ls.slice(dobLine, dobLine + 2).join(' '))[0]; if (d) f.ngay_sinh = d; }
  const addr = valueAfter(ls, /noi cu tru|address|noi thuong tru/, 2); if (addr) f.dia_chi = addr;
  const issueLine = ls.findIndex((l) => /ngay cap|date of issue/.test(fold(l)));
  const issue = issueLine >= 0 ? datesIn(ls.slice(issueLine, issueLine + 2).join(' '))[0] : '';
  if (issue) f.ngay_cap = issue;
  const expLine = ls.findIndex((l) => /co gia tri den|expires|gia tri den/.test(fold(l)));
  if (expLine >= 0) { const d = datesIn(ls.slice(expLine, expLine + 2).join(' '))[0]; if (d) f.het_han = d; }
  const cls = fold(all).toUpperCase().match(/(?:HANG|CLASS)\s*[:.]?\s*([A-F]{1,2}\d?[E]?)\b/);
  if (cls && GPLX_CLASSES.includes(cls[1])) f.hang = cls[1];
  const place = ls.find((l) => /so giao thong|so gtvt|giao thong van tai|cuc duong bo/.test(fold(l))); if (place) f.noi_cap = place.replace(/^[\d.\s]*(noi cap|place of issue)?[:\s]*/i, '').trim();
  return f;
}
