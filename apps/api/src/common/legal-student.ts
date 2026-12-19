/**
 * Quy định pháp lý về hồ sơ học viên – port nguyên từ inc/qldt/legal-rules.php (cập nhật 10/2026).
 * Hàm thuần, không chạm CSDL: dữ liệu hồ sơ `m` dùng TÊN TRƯỜNG GỐC (ngay_sinh, hang_dang_ky, gks_han, nhan_truc_tiep…).
 */
import { isDate } from './time';

export const LEGAL_RULES_SINCE = '2026-10-17';
export const HANG_OPTIONS = ['A1', 'A', 'B1', 'B', 'C1', 'C', 'D1', 'D2', 'D', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'];
export type Meta = Record<string, any>;

/** Tuổi tối thiểu theo hạng (Điều 59 Luật TTATGT đường bộ 2024). */
export function minAge(hang: string): number {
  const ages: Record<string, number> = { A1: 18, A: 18, B1: 18, B: 18, C1: 18, C: 21, BE: 21, D1: 24, D2: 24, C1E: 24, CE: 24, D: 27, D1E: 27, D2E: 27, DE: 27 };
  return ages[hang] ?? 18;
}

/** Số năm lái xe an toàn tối thiểu khi nâng hạng (Điều 13 TT 14/2025 sửa bởi TT 17/2026); null nếu không thuộc diện nâng hạng. */
export function upgradeYears(from: string, to: string): number | null {
  const two = ['B>C1', 'B>C', 'B>D1', 'B>BE', 'C1>C', 'C1>D1', 'C1>D2', 'C1>C1E', 'C>D1', 'C>D2', 'D1>D2', 'D1>D', 'D1>D1E', 'D2>D', 'D2>D2E', 'D>DE', 'D>CE'];
  const three = ['B>D2', 'C>CE', 'C>D', 'D1>CE', 'D2>CE'];
  const pair = `${from}>${to}`;
  return three.includes(pair) ? 3 : two.includes(pair) ? 2 : null;
}
export const isForeign = (m: Meta) => m.quoc_tich === 'Nước ngoài';
export const UPGRADE_CLASSES = ['C', 'D1', 'D2', 'D', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'];

/** Hồ sơ tiếp nhận từ ngày áp dụng quy tắc mới (không hồi tố hồ sơ cũ). `createdDate` thay cho post_date khi thiếu intake_date. */
export function isNew(m: Meta, createdDate = ''): boolean {
  const date = String(m.intake_date ?? '') || createdDate;
  if (!date) return true;
  return date.slice(0, 10) >= LEGAL_RULES_SINCE;
}
export const upgradeNeed = (m: Meta): number | null => { const f = String(m.gplx_cu_hang ?? ''), t = String(m.hang_dang_ky ?? ''); return f === '' || t === '' ? null : upgradeYears(f, t); };

const diffYears = (a: string, b: string) => { const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return y2 - y1 - (m2 < m1 || (m2 === m1 && d2 < d1) ? 1 : 0); };
export const ageAt = (birth: string, date: string): number | null => (!isDate(birth) || !isDate(date) ? null : birth > date ? 0 : diffYears(birth, date));
export const yearsSince = (from: string, date: string): number | null => (!isDate(from) || !isDate(date) || from > date ? null : diffYears(from, date));
const addMonths = (d: string, n: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };

/* ----- Danh mục giấy tờ (legal_doc_catalog / legal_doc_defaults) ----- */
export interface DocDef { label: string; group: 'hoc' | 'thi'; scope: 'all' | 'vn' | 'foreign'; show: string; note: string }
export function docCatalog(): Record<string, DocDef> {
  const upgrade = UPGRADE_CLASSES.join(',');
  return {
    'Đơn đề nghị học lái xe': { label: 'Đơn đề nghị học lái xe', group: 'hoc', scope: 'all', show: '*', note: 'Mẫu Phụ lục X, có chữ ký.' },
    'CCCD': { label: 'Bản photo CCCD', group: 'hoc', scope: 'vn', show: '*', note: 'Tải ảnh mặt trước và mặt sau, hoặc tick nếu nhận bản photo.' },
    'Giấy tờ cư trú (người nước ngoài)': { label: 'Giấy tờ cư trú', group: 'hoc', scope: 'foreign', show: '*', note: 'Thẻ tạm trú/thường trú, CMT ngoại giao/công vụ (người nước ngoài).' },
    'Hộ chiếu': { label: 'Hộ chiếu', group: 'hoc', scope: 'foreign', show: '*', note: 'Người nước ngoài.' },
    'Ảnh 3×4': { label: 'Ảnh 3×4', group: 'hoc', scope: 'all', show: '*', note: 'Ảnh màu chụp không quá 06 tháng; tải file hoặc tick nếu nhận ảnh giấy.' },
    'GPLX': { label: 'GPLX đang có', group: 'hoc', scope: 'all', show: '*', note: 'Hạng B, C1: GPLX A1 nếu có; hạng khác: GPLX các hạng nếu có.' },
    'Bản khai thời gian lái xe an toàn': { label: 'Bản khai thời gian lái xe an toàn', group: 'hoc', scope: 'all', show: upgrade, note: 'Mẫu Phụ lục XI (nâng hạng); in sẵn ở trang chi tiết học viên.' },
    'Bằng tốt nghiệp THCS': { label: 'Bằng tốt nghiệp THCS', group: 'hoc', scope: 'all', show: 'D1,D2,D', note: '3 bản photo công chứng.' },
    'Giấy khám sức khỏe': { label: 'Giấy khám sức khỏe', group: 'thi', scope: 'all', show: '*', note: 'Hồ sơ dự sát hạch.' },
    'Xác nhận hoàn thành khóa đào tạo': { label: 'Xác nhận hoàn thành khóa đào tạo', group: 'thi', scope: 'all', show: '*', note: 'Trung tâm cấp khi học viên hoàn thành khóa.' },
  };
}
/** Cấu hình mặc định: loại giấy tờ → các hạng bắt buộc (theo danh sách trung tâm cung cấp 10/2026). */
export function docDefaults(): Record<string, string[]> {
  const all = HANG_OPTIONS;
  return {
    'Đơn đề nghị học lái xe': all, 'CCCD': all, 'Giấy tờ cư trú (người nước ngoài)': all, 'Hộ chiếu': [], 'Ảnh 3×4': all, 'GPLX': [], 'Bản khai thời gian lái xe an toàn': [],
    'Bằng tốt nghiệp THCS': ['D1', 'D2', 'D'], 'Giấy khám sức khỏe': all, 'Xác nhận hoàn thành khóa đào tạo': all.filter((h) => !['A1', 'A'].includes(h)),
  };
}
/** Cấu hình đang áp dụng = mặc định, ghi đè bởi cài đặt đã lưu (chỉ nhận các hạng hợp lệ). */
export function docRequirements(saved: Record<string, unknown> | null | undefined): Record<string, string[]> {
  const cfg = docDefaults();
  if (saved && typeof saved === 'object') for (const type of Object.keys(cfg)) if (Array.isArray((saved as any)[type])) cfg[type] = HANG_OPTIONS.filter((h) => ((saved as any)[type] as string[]).includes(h));
  return cfg;
}
export const docRequired = (cfg: Record<string, string[]>, type: string, hang: string) => hang !== '' && (cfg[type] ?? []).includes(hang);

export interface DocItem { type: string; label: string; group: string; required: boolean; note: string }
/** legal_document_list('student', $m): giấy tờ cần hiện/kiểm cho học viên. */
export function documentList(m: Meta, cfg: Record<string, string[]>): DocItem[] {
  const hang = String(m.hang_dang_ky ?? ''), foreign = isForeign(m), upgrade = upgradeNeed(m) !== null;
  const out: DocItem[] = [];
  for (const [type, def] of Object.entries(docCatalog())) {
    if ((def.scope === 'vn' && foreign) || (def.scope === 'foreign' && !foreign)) continue;
    const required = docRequired(cfg, type, hang);
    const show = def.show === '*' || def.show.split(',').includes(hang) || required || (upgrade && type === 'Bản khai thời gian lái xe an toàn');
    if (!show) continue;
    let note = def.note;
    if (type === 'GPLX') note = ['B', 'C1'].includes(hang) ? 'GPLX A1 (nếu có).' : 'GPLX các hạng đang có (nếu có).';
    out.push({ type, label: def.label, group: def.group, required, note });
  }
  return out;
}

export interface LegalItem { group: 'hoc' | 'thi'; label: string; ok: boolean; note: string; blocking: boolean }
/**
 * legal_student_items: điều kiện theo quy định của 1 hồ sơ. `blocking` chỉ true khi mục bắt buộc và hồ sơ phải áp dụng
 * (hồ sơ mới, hoặc hồ sơ cũ đã có dữ liệu nhưng vi phạm). `submitted(type)` cho biết giấy tờ đã nộp chưa.
 */
export function studentItems(m: Meta, o: { today: string; createdDate?: string; examDate?: string | null; cfg: Record<string, string[]>; submitted: (type: string) => boolean; /** nhân viên đã bấm "Đủ giấy tờ": các mục giấy tờ coi như đã nhận */ docsComplete?: boolean }): LegalItem[] {
  const { today, examDate } = o, dc = !!o.docsComplete;
  const fresh = isNew(m, o.createdDate);
  const hang = String(m.hang_dang_ky ?? ''), foreign = isForeign(m);
  const items: LegalItem[] = [];
  const add = (group: 'hoc' | 'thi', label: string, ok: boolean, note: string, required = true, violation = false) => items.push({ group, label, ok: !!ok, note, blocking: !ok && required && (fresh || violation) });

  // Đã nhận bản giấy (tick) hoặc "Đủ giấy tờ" thì không bắt nhập số, ngày cấp, nơi cấp vào máy (giống GPLX đang có).
  if (foreign) add('hoc', 'Số giấy tờ cư trú (người nước ngoài)', String(m.cu_tru_so ?? '').trim() !== '' || dc || o.submitted('Giấy tờ cư trú (người nước ngoài)'), 'Điểm b khoản 1 Điều 14 TT 14/2025.');
  else add('hoc', 'CCCD: số, ngày cấp, nơi cấp', (/^[0-9]{12}$/.test(String(m.cccd ?? '')) && !!m.cccd_ngay_cap && !!m.cccd_noi_cap) || dc || o.submitted('CCCD'), 'Thông tin bắt buộc trên đơn Phụ lục X. Tick đã nhận bản giấy thì không bắt nhập.');
  add('hoc', 'Khai báo bị tước quyền sử dụng GPLX (có/không)', ['co', 'khong'].includes(m.tuoc_gplx ?? '') || dc, 'Mục bắt buộc trên mẫu đơn.');
  if (m.tuoc_gplx === 'co') add('hoc', 'Đang/đã bị tước GPLX — cần kiểm tra thời hạn tước', false, 'Đối chiếu quyết định xử phạt trước khi nhận hồ sơ.', false);
  const photoDate = String(m.anh_ngay_chup ?? '');
  const ref = String(m.don_ngay ?? '') || today;
  const photoFresh = !isDate(photoDate) || (photoDate <= ref && photoDate >= addMonths(ref, -6));
  if (!photoFresh) add('hoc', 'Ảnh 3×4 chụp không quá 06 tháng', false, 'Ngày chụp ảnh đã ghi quá 6 tháng so với ngày nộp đơn.', true, true);

  for (const doc of documentList(m, o.cfg)) {
    if (!doc.required) continue;
    add(doc.group as 'hoc' | 'thi', 'Đã nộp: ' + doc.label, o.submitted(doc.type) || dc, doc.note + ' (Cài đặt → Giấy tờ theo hạng)');
  }

  const need = upgradeNeed(m);
  const typed = need !== null && !!m.gplx_cu_so && isDate(m.gplx_cu_ngay_cap ?? '') && !!m.gplx_cu_noi_cap;
  if (String(m.gplx_cu_truc_tiep ?? '') === '1' && !typed && (need !== null || UPGRADE_CLASSES.includes(hang))) {
    // Đã nhận và đối chiếu bản giấy GPLX trực tiếp, không nhập số/ngày cấp vào máy: không bắt nhập, không tính thời gian lái xe an toàn.
    add('hoc', 'GPLX đang có: đã nhận bản giấy trực tiếp', true, 'Nhân viên đã đối chiếu bản giấy; không nhập thông tin vào máy.');
  } else if (need !== null) {
    const from = String(m.gplx_cu_hang), pair = `${from}>${hang}`;
    add('hoc', 'Thông tin GPLX đang có (số, hạng, ngày cấp, nơi cấp)', !!m.gplx_cu_so && isDate(m.gplx_cu_ngay_cap ?? '') && !!m.gplx_cu_noi_cap, `Nâng hạng ${from} lên ${hang}.`);
    const declared = m.nam_lai_xe_an_toan !== undefined && m.nam_lai_xe_an_toan !== '' && Number.isFinite(Number(m.nam_lai_xe_an_toan)) ? Number(m.nam_lai_xe_an_toan) : null;
    const since = yearsSince(String(m.gplx_cu_ngay_cap ?? ''), examDate || today);
    const enough = since !== null && since >= need && (declared === null || declared >= need);
    let note = `Nâng ${from} lên ${hang} cần từ ${need} năm lái xe an toàn tính từ ngày cấp GPLX (Điều 13 TT 14/2025, TT 17/2026).`;
    if (pair === 'B>C1') note += ' Nếu chưa đủ, có thể học cấp mới hạng C1 theo khoản 3 Điều 13.';
    add('hoc', `Đủ ${need} năm lái xe an toàn`, enough, note, pair !== 'B>C1', since !== null && !enough);
  } else if (m.gplx_cu_hang && UPGRADE_CLASSES.includes(hang)) {
    add('hoc', `Hạng đang có không thuộc lộ trình nâng lên ${hang}`, false, 'Đối chiếu khoản 4 Điều 60 Luật TTATGT và Điều 13 TT 14/2025.', true, true);
  } else if (UPGRADE_CLASSES.includes(hang)) {
    add('hoc', `Hạng ${hang} chỉ đào tạo nâng hạng — cần nhập GPLX đang có`, false, 'Khai báo hạng GPLX đang có để hệ thống kiểm tra lộ trình và thời gian lái xe an toàn.');
  }

  const at = examDate || today;
  const age = ageAt(String(m.ngay_sinh ?? ''), at), min = minAge(hang);
  add('thi', `Đủ ${min} tuổi tại ngày sát hạch${examDate ? '' : ' (tính đến hôm nay)'}`, age !== null && age >= min, 'Điều 59 Luật TTATGT đường bộ 2024.', !!examDate, age !== null && age < min);
  const gks = String(m.gks_han ?? ''), gksDated = !!m.gks_so && isDate(gks);
  // Có nhập hạn thì phải còn hạn tại ngày sát hạch; không nhập hạn thì tick đã nhận bản giấy (hoặc "Đủ giấy tờ") là đạt, nhân viên tự theo dõi hạn.
  const gksExpired = isDate(gks) && gks < at;
  add('thi', 'Giấy khám sức khỏe còn hiệu lực tại ngày sát hạch', (gksDated && gks >= at) || ((o.submitted('Giấy khám sức khỏe') || dc) && !gksExpired), 'Tick đã nhận bản giấy hoặc nhập số giấy và hạn sử dụng; nếu nhập hạn thì phải còn hạn tại ngày sát hạch.', true, gksExpired);
  return items;
}
/** Lý do chặn khi duyệt hồ sơ học (chỉ mục nhóm 'hoc'). */
export const intakeReasons = (items: LegalItem[]) => items.filter((i) => i.group === 'hoc' && i.blocking).map((i) => i.label);
/** Lý do chặn khi chuyển Chờ thi / lập đợt sát hạch (mọi mục). */
export const examReasons = (items: LegalItem[]) => items.filter((i) => i.blocking).map((i) => i.label);
