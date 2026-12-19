/** Điều kiện dự thi sát hạch bổ sung ngoài hồ sơ và tiến độ: học phí còn nợ. Hàm thuần, không đụng CSDL. */
export type DebtPolicy = 'off' | 'warn' | 'block';
export interface ExamPolicy { debt: DebtPolicy }
export const EXAM_POLICY_KEY = 'exam_policy';
export const DEFAULT_EXAM_POLICY: ExamPolicy = { debt: 'warn' };
export const DEBT_POLICY_LABEL: Record<DebtPolicy, string> = { off: 'Không xét học phí', warn: 'Cảnh báo (vẫn lập được đợt thi)', block: 'Chặn (phải đóng đủ học phí)' };

export function normalizeExamPolicy(raw: unknown): ExamPolicy {
  const r: any = raw && typeof raw === 'object' ? raw : {};
  return { debt: r.debt === 'off' || r.debt === 'warn' || r.debt === 'block' ? r.debt : DEFAULT_EXAM_POLICY.debt };
}

/** Trạng thái hồ sơ không được đưa vào danh sách chọn dự thi (đã thi đạt thì không lập thi lại; không còn học). */
export const EXAM_EXCLUDED_STATUSES = ['Bảo lưu', 'Nghỉ', 'Lưu trữ', 'Đã thi đạt', 'Đã cấp GPLX'];
/** Trạng thái được xem là "ứng viên dự thi" ở bộ lọc Tiến độ. */
export const EXAM_CANDIDATE_STATUSES = ['Đang học', 'Chờ thi', 'Đã duyệt hồ sơ'];

export const debtOf = (total: number, paid: number) => Math.max(0, Math.round((Number(total) || 0) - (Number(paid) || 0)));
export const vnd = (n: number) => Math.round(n).toLocaleString('en-US') + ' VNĐ';

/** Lý do chặn (không lập được) và lưu ý (vẫn lập được) của một học viên dự thi. */
export function examIssues(policy: ExamPolicy, e: { ready: boolean; reasons: string[] }, debt: number): { blockers: string[]; warnings: string[] } {
  const blockers = [...e.reasons], warnings: string[] = [];
  if (debt > 0 && policy.debt === 'block') blockers.push(`Còn nợ học phí ${vnd(debt)}`);
  else if (debt > 0 && policy.debt === 'warn') warnings.push(`Còn nợ học phí ${vnd(debt)}`);
  return { blockers, warnings };
}

export interface ExamCheck { group: string; label: string; ok: boolean; note?: string; warn?: boolean }
/**
 * Bảng điều kiện dự thi cho NGƯỜI QUẢN LÝ xem (chỉ đọc, không gửi thông báo, không đổi trạng thái):
 * mỗi dòng đã đủ hoặc chưa đủ; `ready` đúng bằng kết luận khi lập đợt sát hạch (kể cả mức chặn học phí).
 */
export function examChecks(i: { profileOk: boolean; status: string; legal: { label: string; ok: boolean; blocking: boolean }[]; curriculum: { name: string; ok: boolean; text: string }[]; hasCurriculum: boolean; debt: number; policy: ExamPolicy }): { ready: boolean; checks: ExamCheck[] } {
  const checks: ExamCheck[] = [
    { group: 'Hồ sơ', label: 'Giấy tờ cá nhân, ảnh và giấy khám sức khỏe còn hạn', ok: i.profileOk },
    { group: 'Hồ sơ', label: 'Hồ sơ đang học (không bảo lưu, nghỉ, lưu trữ)', ok: !['Bảo lưu', 'Nghỉ', 'Lưu trữ'].includes(i.status) },
  ];
  for (const l of i.legal) if (l.ok || l.blocking) checks.push({ group: 'Giấy tờ theo quy định', label: l.label, ok: l.ok });
  if (!i.hasCurriculum) checks.push({ group: 'Nội dung học', label: 'Khóa học đã cấu hình nội dung học', ok: false });
  else for (const c of i.curriculum) checks.push({ group: 'Nội dung học', label: c.name, ok: c.ok, note: c.text });
  if (i.policy.debt !== 'off') {
    const owe = i.debt > 0, block = owe && i.policy.debt === 'block';
    checks.push({ group: 'Học phí', label: 'Đã đóng đủ học phí', ok: !block, ...(owe ? { note: `Còn nợ ${vnd(i.debt)}`, warn: !block } : {}) });
  }
  return { ready: checks.every((c) => c.ok), checks };
}
