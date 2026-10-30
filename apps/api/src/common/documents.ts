/**
 * Giấy tờ hồ sơ học viên: yêu cầu theo khóa/hạng, danh sách kiểm tra và cảnh báo pháp lý (hàm thuần, không chạm CSDL).
 * Quy tắc pháp lý KHÔNG nằm trong mã: đọc từ docs/legal-rules.json (xem LegalRules) để người có thẩm quyền tự điền/cập nhật.
 */
import { LICENSE_CLASSES } from './constants';
import { addDays } from './time';

/** Loại giấy tờ gợi ý (có thể thêm loại khác trong cấu hình). */
export const DOC_TYPES: Record<string, string> = {
  cccd: 'CCCD/CMND', anh: 'Ảnh thẻ', gksk: 'Giấy khám sức khỏe', don_dang_ky: 'Đơn đề nghị học lái xe', gplx_cu: 'Giấy phép lái xe hiện có',
  thcs: 'Xác nhận/bằng tốt nghiệp THCS trở lên', khai_tg_lai_an_toan: 'Bản khai thời gian lái xe an toàn', khac: 'Giấy tờ khác',
};
export const DOC_STATUSES = ['valid', 'pending', 'rejected', 'superseded', 'removed'] as const;
export const EXPIRY_WARN_DAYS = 30;

export interface DocRequirement { type: string; label: string; required: boolean; maxAgeMonths?: number | null }
/** upgradeFrom: hạng đang có → số năm lái xe an toàn tối thiểu để học nâng lên hạng này (chỉ học nâng hạng được từ các hạng liệt kê). */
export interface LegalRuleSet { minAge?: number | null; requiresCurrentLicense?: string[]; upgradeFrom?: Record<string, number>; legalBasis?: string; requiredDocuments?: { type: string; label?: string; maxAgeMonths?: number | null }[]; note?: string }
export interface LegalRules { _meta?: { status?: string; source?: string; sources?: unknown; retrievedAt?: string }; rules: Record<string, LegalRuleSet> }
export interface DocLite { id: number; type: string; status: string; issueDate?: string | null; expiryDate?: string | null }
export interface Warning { level: 'error' | 'warn'; code: string; message: string }

/** Chuẩn hóa cấu hình yêu cầu giấy tờ của khóa học (loại bỏ dòng rác, trùng loại). */
export function cleanDocRequirements(input: unknown): DocRequirement[] {
  const out: DocRequirement[] = []; const seen = new Set<string>();
  for (const r of Array.isArray(input) ? input : []) {
    const type = String(r?.type ?? '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 40);
    if (!type || seen.has(type)) continue; seen.add(type);
    const age = Number(r?.maxAgeMonths);
    out.push({ type, label: String(r?.label ?? '').trim().slice(0, 120) || DOC_TYPES[type] || type, required: r?.required !== false, maxAgeMonths: Number.isFinite(age) && age > 0 ? Math.floor(age) : null });
  }
  return out;
}

/** Yêu cầu giấy tờ hiệu lực = cấu hình khóa học + yêu cầu của quy tắc pháp lý theo hạng (gộp theo loại, bắt buộc nếu một bên bắt buộc). */
export function effectiveRequirements(course: DocRequirement[], legal: LegalRuleSet | undefined): DocRequirement[] {
  const map = new Map<string, DocRequirement>(course.map((r) => [r.type, { ...r }]));
  for (const l of legal?.requiredDocuments ?? []) {
    const cur = map.get(l.type);
    const maxAge = l.maxAgeMonths ?? null;
    if (cur) { cur.required = true; if (maxAge) cur.maxAgeMonths = cur.maxAgeMonths ? Math.min(cur.maxAgeMonths, maxAge) : maxAge; }
    else map.set(l.type, { type: l.type, label: l.label || DOC_TYPES[l.type] || l.type, required: true, maxAgeMonths: maxAge });
  }
  return [...map.values()];
}

const addMonths = (d: string, n: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };

export type ChecklistStatus = 'ok' | 'missing' | 'expired' | 'expiring' | 'stale' | 'pending' | 'rejected';
export interface ChecklistItem extends DocRequirement { status: ChecklistStatus; documentId: number | null; expiryDate: string | null }

/** Đối chiếu yêu cầu với giấy tờ đã nộp (chỉ xét bản mới nhất còn hiệu lực của mỗi loại). */
export function checklist(reqs: DocRequirement[], docs: DocLite[], today: string): ChecklistItem[] {
  return reqs.map((r) => {
    const mine = docs.filter((d) => d.type === r.type && !['superseded', 'removed'].includes(d.status)).sort((a, b) => b.id - a.id);
    const d = mine[0];
    let status: ChecklistStatus = 'missing';
    if (d) {
      if (d.status === 'rejected') status = 'rejected';
      else if (d.expiryDate && d.expiryDate < today) status = 'expired';
      else if (r.maxAgeMonths && d.issueDate && addMonths(d.issueDate, r.maxAgeMonths) < today) status = 'stale';
      else if (d.status === 'pending') status = 'pending';
      else if (d.expiryDate && d.expiryDate <= addDays(today, EXPIRY_WARN_DAYS)) status = 'expiring';
      else status = 'ok';
    }
    return { ...r, status, documentId: d?.id ?? null, expiryDate: d?.expiryDate ?? null };
  });
}

/** Tuổi tròn vào ngày `on` (YYYY-MM-DD). */
export function ageOn(dob: string, on: string): number {
  const [y, m, d] = dob.split('-').map(Number), [ty, tm, td] = on.split('-').map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

/** Cảnh báo hồ sơ theo quy tắc cấu hình (rules.rules[hạng]). Quy tắc trống thì không sinh cảnh báo pháp lý. */
export function legalWarnings(s: { licenseClass?: string | null; dob?: string | null; currentLicense?: string | null; safeDrivingYears?: number | null }, rules: LegalRules | null, items: ChecklistItem[], today: string): Warning[] {
  const w: Warning[] = [];
  const hang = s.licenseClass && LICENSE_CLASSES.includes(s.licenseClass) ? s.licenseClass : null;
  const set = hang ? rules?.rules?.[hang] : undefined;
  if (set?.minAge) {
    if (!s.dob) w.push({ level: 'warn', code: 'dob_missing', message: `Chưa có ngày sinh để kiểm tra tuổi tối thiểu hạng ${hang}.` });
    else if (ageOn(s.dob, today) < set.minAge) w.push({ level: 'error', code: 'min_age', message: `Chưa đủ ${set.minAge} tuổi theo quy định cho hạng ${hang}.` });
  }
  const from = set?.upgradeFrom ? Object.keys(set.upgradeFrom) : [];
  if (from.length) {
    const cur = s.currentLicense ?? '';
    if (!from.includes(cur)) w.push({ level: 'error', code: 'current_license', message: `Hạng ${hang} chỉ đào tạo nâng hạng từ giấy phép lái xe hạng ${from.join(', ')}.` });
    else {
      const need = set!.upgradeFrom![cur];
      if (s.safeDrivingYears === null || s.safeDrivingYears === undefined) w.push({ level: 'warn', code: 'safe_driving_missing', message: `Chưa khai thời gian lái xe an toàn (cần từ ${need} năm khi nâng ${cur} lên ${hang}).` });
      else if (s.safeDrivingYears < need) w.push({ level: 'error', code: 'safe_driving', message: `Thời gian lái xe an toàn ${s.safeDrivingYears} năm, chưa đủ ${need} năm để nâng ${cur} lên ${hang}.` });
    }
  } else if (set?.requiresCurrentLicense?.length && !set.requiresCurrentLicense.includes(s.currentLicense ?? '')) w.push({ level: 'error', code: 'current_license', message: `Hạng ${hang} yêu cầu đang có giấy phép lái xe hạng ${set.requiresCurrentLicense.join(' hoặc ')}.` });
  for (const i of items) {
    if (i.status === 'missing' && i.required) w.push({ level: 'warn', code: 'doc_missing', message: `Thiếu giấy tờ bắt buộc: ${i.label}.` });
    if (i.status === 'expired') w.push({ level: 'error', code: 'doc_expired', message: `${i.label} đã hết hạn (${i.expiryDate}).` });
    if (i.status === 'expiring') w.push({ level: 'warn', code: 'doc_expiring', message: `${i.label} sắp hết hạn (${i.expiryDate}).` });
    if (i.status === 'stale') w.push({ level: 'error', code: 'doc_stale', message: `${i.label} đã quá thời hạn giá trị tính từ ngày cấp.` });
    if (i.status === 'rejected') w.push({ level: 'error', code: 'doc_rejected', message: `${i.label} bị từ chối, cần nộp lại.` });
  }
  return w;
}
