/** Khoản phí khác của học viên – port của inc/qldt/student-extra-fees.php (phần thuần). Thu tiền qua sổ công nợ (obligations). */
import { isDate } from './time';
import { sanitizeTextarea } from './fee-schedule';

export const EXTRA_FEE_TYPES: Record<string, string> = {
  medical: 'Khám sức khỏe (thu hộ)', documents: 'Ảnh thẻ / hồ sơ', theory: 'Học bổ sung lý thuyết', practice: 'Học thêm thực hành', simulation: 'Học bổ sung mô phỏng', cabin: 'Học bổ sung cabin', dat: 'Học bổ sung DAT',
  exam_practice: 'Ôn tập / thuê xe sát hạch', exam: 'Phí sát hạch (thu hộ)', reexam: 'Thi lại / sát hạch lại', license: 'Cấp giấy phép lái xe (thu hộ)', other: 'Khoản khác theo thỏa thuận',
};
export interface ExtraFee { id: number; type: string; amount: number; due_date: string; note: string }
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const absint = (v: unknown) => { const n = Math.abs(parseInt(String(v ?? '0'), 10)); return Number.isFinite(n) ? n : 0; };

/** extra_fees_validate: `rows` có thể là mảng hoặc đối tượng {0:{...},1:{...}} (PHP đọc extra_fees[i][key]). */
export function validateExtraFees(rowsIn: unknown, old: { id: number }[] | null | undefined): Result<ExtraFee[]> {
  const rows = rowsIn === undefined || rowsIn === null ? [] : Array.isArray(rowsIn) ? rowsIn : typeof rowsIn === 'object' ? Object.values(rowsIn as object) : null;
  if (!rows || rows.length > 50) return { ok: false, error: 'Tối đa 50 khoản phí khác.' };
  const allowed = (old ?? []).map((o) => Number(o.id)), seen = new Set<number>(), clean: ExtraFee[] = [];
  for (const r of rows as any[]) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, error: 'Khoản phí không hợp lệ.' };
    for (const k of ['id', 'type', 'amount', 'due_date', 'note']) if (r[k] !== undefined && r[k] !== null && typeof r[k] === 'object') return { ok: false, error: 'Dữ liệu khoản phí không hợp lệ.' };
    const id = absint(r.id), type = String(r.type ?? ''), amount = String(r.amount ?? ''), date = String(r.due_date ?? '');
    if ((id && (!allowed.includes(id) || seen.has(id))) || !(type in EXTRA_FEE_TYPES) || !/^[0-9]{1,12}$/.test(amount) || Number(amount) <= 0 || !isDate(date))
      return { ok: false, error: 'Chọn loại phí, số tiền nguyên dương và hạn đóng hợp lệ cho từng khoản.' };
    if (id) seen.add(id);
    clean.push({ id, type, amount: Number(amount), due_date: date, note: sanitizeTextarea(r.note ?? '') });
  }
  return { ok: true, value: clean };
}

/** Mô tả công nợ: "Hồ sơ #<id> — <loại>[ — <ghi chú>]". Khoản đã thu tiền không được đổi số tiền / hạn / mô tả. */
export const extraFeeDescription = (studentId: number, f: Pick<ExtraFee, 'type' | 'note'>) => `Hồ sơ #${studentId} — ${EXTRA_FEE_TYPES[f.type]}${f.note ? ' — ' + f.note : ''}`;

/** Đối soát một khoản đã có công nợ với giá trị mới; trả về thông báo lỗi nếu vi phạm quy tắc "đã thu tiền thì khóa". */
export function reconcileExtraFee(existing: { amount: number; settledAmount: number; dueDate: string; description: string }, next: { amount: number; due_date: string; description: string }): string | null {
  if (existing.settledAmount > 0 && (existing.amount !== next.amount || existing.dueDate !== next.due_date || existing.description !== next.description)) return 'Khoản phí đã thu tiền: cần đối soát chứng từ trước khi sửa.';
  return null;
}
export const dropExtraFeeError = (settledAmount: number): string | null => (settledAmount > 0 ? 'Không được bỏ khoản phí đã thu tiền.' : null);

/** Trạng thái hiển thị của khoản phí trong tóm tắt học phí. */
export function extraFeeStatus(amount: number, settled: number, dueDate: string, today: string): string {
  const remaining = Math.max(0, amount - settled);
  return remaining > 0 ? (dueDate < today ? 'Quá hạn' : 'Chưa đóng đủ') : 'Đã đóng đủ';
}
