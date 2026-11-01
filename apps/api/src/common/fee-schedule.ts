/** Lịch đóng học phí và làm sạch dữ liệu form hồ sơ – port của workflow.php (split_tuition, validate_schedule) và hàm sanitize của WordPress. */
import { isDate } from './time';

export type ScheduleRow = { date: string; amount: number };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** Chia học phí còn lại thành `count` đợt nguyên đồng; phần dư dồn vào đợt cuối. */
export function splitTuition(total: unknown, count: unknown): Result<number[]> {
  const t = Number(total), c = String(count ?? '');
  if (!/^[1-9][0-9]{0,2}$/.test(c) || Number(c) > 100 || !Number.isFinite(t) || t > 9_000_000_000_000 || t !== Math.trunc(t) || t < Number(c))
    return { ok: false, error: 'Học phí phải là số nguyên VNĐ dương và đủ để chia số đợt đã chọn.' };
  const n = Number(c), base = Math.floor(t / n), out = Array(n).fill(base);
  out[n - 1] += t % n;
  return { ok: true, value: out };
}

/** Kiểm tra lịch đóng: hạn hợp lệ, số tiền dương, tổng khớp tổng học phí (sai số 0,01); sắp theo hạn đóng. */
export function validateSchedule(dates: unknown, amounts: unknown, total: number): Result<ScheduleRow[]> {
  if (!Array.isArray(dates) || !Array.isArray(amounts) || dates.length !== amounts.length || dates.length > 100) return { ok: false, error: 'Lịch đóng học phí không hợp lệ.' };
  const rows: ScheduleRow[] = []; let sum = 0;
  for (let i = 0; i < dates.length; i++) {
    const date = String(dates[i] ?? ''), amount = Number(amounts[i] ?? 0) || 0;
    if (!date && !amount) continue;
    if (!isDate(date) || !Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Mỗi đợt cần hạn đóng và số tiền dương.' };
    rows.push({ date, amount }); sum += amount;
  }
  if (rows.length && Math.abs(sum - total) > 0.01) return { ok: false, error: 'Tổng các đợt phải bằng tổng học phí.' };
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { ok: true, value: rows };
}

/** sanitize_text_field của WordPress (rút gọn): bỏ thẻ HTML, gộp mọi khoảng trắng (kể cả xuống dòng/tab) thành một dấu cách, cắt hai đầu. */
export const sanitizeText = (v: unknown): string => String(v ?? '').replace(/<[^>]*>/g, '').replace(/[\r\n\t ]+/g, ' ').trim();
/** sanitize_textarea_field: như trên nhưng giữ xuống dòng. */
export const sanitizeTextarea = (v: unknown): string => String(v ?? '').replace(/<[^>]*>/g, '').replace(/\r/g, '').trim();
/** sanitize_user(strict): chỉ giữ a-z 0-9 dấu cách _ . - @. */
export const sanitizeUser = (v: unknown): string => String(v ?? '').replace(/<[^>]*>/g, '').replace(/[^a-z0-9 _.\-@]/gi, '').replace(/\s+/g, ' ').trim();
/** Số điện thoại: bỏ khoảng trắng, ngoặc, chấm, gạch; đúng 9–15 chữ số (cho phép + đầu). Trả về '' nếu rỗng, null nếu sai. */
export function normalizePhone(v: unknown): string | null {
  const p = sanitizeText(v).replace(/[\s().-]+/g, '');
  return p === '' ? '' : /^\+?[0-9]{9,15}$/.test(p) ? p : null;
}
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

/** schedule_balance (workflow.php): phân bổ số đã đóng lần lượt vào từng đợt. */
export function scheduleBalance(rows: { date: string; amount: number }[] | null | undefined, paid: number, today: string) {
  let left = Math.max(0, Number(paid) || 0);
  return (Array.isArray(rows) ? rows : []).map((r) => {
    const amount = Number(r.amount) || 0, allocated = Math.min(left, amount); left -= allocated;
    return { date: r.date, amount, paid: allocated, remaining: amount - allocated, overdue: r.date < today && allocated < amount };
  });
}

/** payment_allocation_label (payment-options.php). */
export function allocationLabel(alloc: unknown): string {
  const parts = (Array.isArray(alloc) ? alloc : []).map((r: any) => `Đợt ${Math.trunc(Number(r?.installment)) || 0}: ${Math.round(Number(r?.amount) || 0).toLocaleString('en-US')} VNĐ`);
  return parts.length ? parts.join('; ') : 'Theo thứ tự hạn đóng';
}
