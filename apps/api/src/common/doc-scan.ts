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
  for (const m of s.matchAll(/(\d\s?\d?)\s*[\/\-.,;:]\s*(\d\s?\d?)\s*[\/\-.,;:]\s*(\d{4})/g)) { const d = +m[1].replace(/\s/g, ''), mo = +m[2].replace(/\s/g, ''), y = +m[3]; if (validDate(d, mo, y)) out.push(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`); }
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

const HEADER_WORDS = /cong hoa|xa hoi|chu nghia|viet nam|doc lap|tu do|hanh phuc|can cuoc|cong dan|socialist|republic|identity|citizen|card|so no|ho va ten|full name|ngay sinh|gioi tinh|quoc tich|que quan|noi thuong|place of|date of|co gia tri|nationality|sex|origin|residence/;
/** Dòng IN HOA 2–5 từ chỉ có chữ cái (họ tên in trên thẻ) khi không tìm được qua nhãn "Họ và tên". */
function capsName(ls: string[]): string {
  let best: string[] = [];
  for (const l of ls) {
    if (HEADER_WORDS.test(fold(l))) continue;
    let run: string[] = [];
    const flush = () => { if (run.length >= 2 && run.length <= 5 && run.length > best.length) best = run; run = []; };
    for (const t of l.split(/\s+/)) { if (/^\p{L}{2,}$/u.test(t) && t === t.toUpperCase()) run.push(t); else flush(); }
    flush();
  }
  return best.length ? titleCase(best.join(' ')) : '';
}

/** Họ phổ biến của người Việt: so không dấu rồi trả về dạng có dấu đúng (chữ in hoa trên thẻ hay bị đọc sai dấu: TRẤN → Trần). */
const SURNAMES = new Map('Nguyễn Trần Lê Phạm Huỳnh Hoàng Phan Vũ Võ Đặng Bùi Đỗ Hồ Ngô Dương Lý Đinh Trịnh Đoàn Lương Mai Tô Trương Lâm Phùng Thái Châu Tăng Quách Cao Tạ Hà Diệp Triệu Hứa Giang Mạc Nông Vương Lưu Đào Tiêu Tôn Kiều Liêu Chu Kim'.split(' ').map((x) => [fold(x), x] as [string, string]));
export function fixSurname(name: string): string {
  const w = name.split(' '); if (w.length < 2) return name;
  const s = SURNAMES.get(fold(w[0])); if (s) w[0] = s;
  return w.join(' ');
}
/** Nơi thường trú: phần sau nhãn (cùng dòng, nhãn có thể bị đọc sai chính tả) cộng dòng kế tiếp. */
function residence(ls: string[]): string {
  const i = ls.findIndex((l) => /noi thuong tru|place of res|residen/.test(fold(l)));
  if (i < 0) return '';
  const same = ls[i].replace(/^.*?(?:residen\w*|res\w{0,6}|tru)\W*/i, '');
  return [same, ls[i + 1] ?? ''].join(' ');
}
/** Địa chỉ đọc chữ: bỏ từ rác (có ký tự lạ); chỉ nhận khi còn dạng "..., ..., ..., Tỉnh" (>= 2 dấu phẩy). */
function cleanAddr(s: string): string {
  const toks = s.split(/\s+/).filter((t) => /^[\p{L}\d][\p{L}\d./-]*,?$/u.test(t) || t === ',');
  const out = toks.join(' ').replace(/\s+,/g, ',').trim();
  return (out.match(/,/g) ?? []).length >= 2 && out.length >= 15 ? out : '';
}

/** Mặt trước hoặc mặt sau CCCD (gộp chữ của cả hai mặt cũng được). */
export function parseCccd(text: string): ScanFields {
  const ls = lines(text), f: ScanFields = {}, all = ls.join('\n');
  const so = idNumber(all); if (so) f.so = so;
  const nameAt = ls.findIndex((l) => /ho va ten|full name/.test(fold(l))), run = nameAt >= 0 ? capsName(ls.slice(nameAt, nameAt + 3)) : '';
  const name = run || valueAfter(ls, /ho va ten|full name/);
  if (name) { const n = cleanName(name); if (n.split(' ').length >= 2) f.ho_ten = fixSurname(titleCase(n)); }
  if (!f.ho_ten) { const n = capsName(ls); if (n) f.ho_ten = fixSurname(n); }   // nhãn bị đọc hỏng: lấy dòng IN HOA giống họ tên
  const dobLine = ls.findIndex((l) => /ngay sinh|date of birth/.test(fold(l)));
  if (dobLine >= 0) { const d = datesIn(ls.slice(dobLine, dobLine + 2).join(' '))[0]; if (d) f.ngay_sinh = d; }
  if (!f.ngay_sinh && f.so) {   // không thấy nhãn ngày sinh: lấy ngày có năm khớp với năm sinh trong số CCCD
    const yr = cccdFromNumber(f.so)?.namSinh, d = yr ? datesIn(all).find((x) => Number(x.slice(0, 4)) === yr) : '';
    if (d) f.ngay_sinh = d;
  }
  const sex = fold(all).match(/(?:gioi tinh|sex)[^:\n]{0,12}:\s*(nam|nu)\b/); if (sex) f.gioi_tinh = sex[1] === 'nam' ? 'Nam' : 'Nữ';
  const addr = cleanAddr(residence(ls)); if (addr) f.dia_chi = addr;
  const home = valueAfter(ls, /que quan|place of origin/, 1); if (home) f.que_quan = home;
  const issueLine = ls.findIndex((l) => /ngay,? ?thang,? ?nam|date of issue|ngay cap/.test(fold(l)));
  let issue = issueLine >= 0 ? datesIn(ls.slice(issueLine, issueLine + 2).join(' '))[0] : '';
  const today = new Date().toISOString().slice(0, 10);   // ngày cấp không thể ở tương lai (loại ngày "có giá trị đến")
  if (!issue) issue = datesIn(all).find((d) => d !== f.ngay_sinh && d > (f.ngay_sinh ?? '') && d <= today) ?? '';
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

/* ---------- Mã QR trên CCCD gắn chip: nguồn chính, chính xác hơn đọc chữ ---------- */
const PROVINCE_CODES = new Set('001 002 004 006 008 010 011 012 014 015 017 019 020 022 024 025 026 027 030 031 033 034 035 036 037 038 040 042 044 045 046 048 049 051 052 054 056 058 060 062 064 066 067 068 070 072 074 075 077 079 080 082 083 084 086 087 089 091 092 093 094 095 096'.split(' '));
/** Từ số CCCD 12 số: mã tỉnh hợp lệ, giới tính + thế kỷ (chữ số thứ 4), năm sinh (2 số kế). Null nếu số không hợp lệ. */
export function cccdFromNumber(so: string): { gioi_tinh: string; namSinh: number } | null {
  if (!/^\d{12}$/.test(so) || !PROVINCE_CODES.has(so.slice(0, 3))) return null;
  const k = Number(so[3]); if (k > 5) return null;                 // 0–1: thế kỷ 20, 2–3: thế kỷ 21, 4–5: thế kỷ 22
  return { gioi_tinh: k % 2 === 0 ? 'Nam' : 'Nữ', namSinh: 1900 + Math.floor(k / 2) * 100 + Number(so.slice(4, 6)) };
}
const ddmmyyyy = (s: string): string => { const m = /^(\d{2})\D?(\d{2})\D?(\d{4})$/.exec(s.trim()); return m && validDate(+m[1], +m[2], +m[3]) ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
/**
 * Nội dung mã QR của CCCD gắn chip: `số CCCD|số CMND cũ|họ tên|ngày sinh ddmmyyyy|giới tính|nơi thường trú|ngày cấp ddmmyyyy`.
 * Chỉ nhận khi số CCCD hợp lệ và họ tên, ngày sinh đúng định dạng; không đúng thì trả null (coi như không có QR).
 */
export function parseCccdQr(raw: string): ScanFields | null {
  const p = String(raw ?? '').split('|').map((x) => x.trim());
  if (p.length < 6 || !cccdFromNumber(p[0])) return null;
  const dob = ddmmyyyy(p[3] ?? ''), name = cleanName(p[2] ?? '');
  if (!dob || name.split(' ').length < 2) return null;
  const f: ScanFields = { so: p[0], ho_ten: titleCase(name), ngay_sinh: dob };
  const sex = fold(p[4] ?? ''); if (sex === 'nam') f.gioi_tinh = 'Nam'; else if (sex === 'nu') f.gioi_tinh = 'Nữ';
  if (p[5]) f.dia_chi = p[5];
  const issue = ddmmyyyy(p[6] ?? ''); if (issue) f.ngay_cap = issue;
  return f;
}
/**
 * Lọc kết quả đọc chữ: chỉ giữ trường vượt kiểm tra (số CCCD hợp lệ, tên đủ dài và đúng dạng, năm sinh khớp số CCCD...).
 * Ảnh đọc kém (độ tin cậy thấp) thì chỉ giữ số CCCD hợp lệ. Trả null cho trường không chắc để người dùng nhập tay hoặc quét QR.
 */
export function vetOcrCccd(f: ScanFields, confidence: number): ScanFields {
  const out: ScanFields = {}, info = f.so ? cccdFromNumber(f.so) : null;
  if (f.so && info) { out.so = f.so; out.gioi_tinh = info.gioi_tinh; }
  // Ngày sinh có năm khớp năm sinh trong số CCCD hợp lệ: đã kiểm chéo nên tin được kể cả khi ảnh đọc kém
  if (info && f.ngay_sinh && Number(f.ngay_sinh.slice(0, 4)) === info.namSinh) out.ngay_sinh = f.ngay_sinh;
  if (confidence < 40 || (confidence < 65 && !out.ngay_sinh)) return out;   // ảnh quá kém: chỉ giữ phần đã kiểm chéo
  const words = (f.ho_ten ?? '').split(' ').filter(Boolean);
  if (f.ho_ten && words.length >= 2 && words.length <= 6 && words.every((w) => w.length >= 2) && words.filter((w) => w.length >= 3).length >= 1 && f.ho_ten.replace(/\s/g, '').length >= 6) out.ho_ten = f.ho_ten;
  if (f.ngay_sinh && !info) out.ngay_sinh = f.ngay_sinh;
  if (f.dia_chi && f.dia_chi.length >= 10) out.dia_chi = f.dia_chi;
  if (f.ngay_cap && (!out.ngay_sinh || f.ngay_cap > out.ngay_sinh)) out.ngay_cap = f.ngay_cap;
  if (f.noi_cap) out.noi_cap = f.noi_cap;
  return out;
}
