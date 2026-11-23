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

/** Kiểm tra lịch đóng: số tiền dương, hạn đóng hợp lệ HOẶC để trống ("Chưa định ngày"), tổng khớp tổng học phí (sai số 0,01).
 *  Sắp theo hạn đóng; đợt không có ngày xếp cuối lịch, giữ thứ tự nhập. */
export function validateSchedule(dates: unknown, amounts: unknown, total: number): Result<ScheduleRow[]> {
  if (!Array.isArray(dates) || !Array.isArray(amounts) || dates.length !== amounts.length || dates.length > 100) return { ok: false, error: 'Lịch đóng học phí không hợp lệ.' };
  const rows: ScheduleRow[] = []; let sum = 0;
  for (let i = 0; i < dates.length; i++) {
    const date = String(dates[i] ?? ''), amount = Number(amounts[i] ?? 0) || 0;
    if (!date && !amount) continue;
    if ((date !== '' && !isDate(date)) || !Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Mỗi đợt cần số tiền dương; hạn đóng nhập đúng ngày hoặc để trống.' };
    rows.push({ date, amount }); sum += amount;
  }
  if (rows.length && Math.abs(sum - total) > 0.01) return { ok: false, error: 'Tổng các đợt phải bằng tổng học phí.' };
  const dated = rows.filter((r) => r.date !== '').sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { ok: true, value: [...dated, ...rows.filter((r) => r.date === '')] };
}

/** Kế hoạch chia lịch đóng từ Tổng học phí, Đóng trước và lựa chọn số đợt (`inst`: '0' = không chia đợt, '1'..'100').
 *  - Đóng đủ một lần: đóng trước = tổng và "Không chia đợt" → một dòng.
 *  - Đóng trước một phần P < T + N đợt: phần còn lại T−P chia đều N đợt, đợt cuối nhận phần dư.
 *  - Không đóng trước: N đợt chia đều T, hoặc không chia đợt (chưa lập lịch). */
export function planFeeSchedule(totalIn: unknown, depositIn: unknown, inst: unknown): Result<{ deposit: number; parts: number[]; singleLump: boolean }> {
  const total = Number(totalIn) || 0, raw = String(depositIn ?? '').trim();
  if (raw !== '' && !/^[0-9]{1,13}$/.test(raw)) return { ok: false, error: 'Số tiền đóng trước không hợp lệ.' };
  const deposit = raw === '' ? 0 : Number(raw), i = String(inst ?? '0');
  if (deposit > total) return { ok: false, error: 'Số tiền đóng trước không được lớn hơn tổng học phí.' };
  if (deposit > 0 && deposit === total) {
    if (i !== '0') return { ok: false, error: 'Đóng trước bằng tổng học phí là đóng đủ một lần: hãy chọn "Không chia đợt".' };
    return { ok: true, value: { deposit, parts: [], singleLump: true } };
  }
  if (i === '0') {
    if (deposit > 0) return { ok: false, error: 'Đóng trước nhỏ hơn tổng học phí: hãy chọn số đợt để chia phần còn lại, hoặc nhập số tiền đóng trước bằng tổng học phí.' };
    return { ok: true, value: { deposit: 0, parts: [], singleLump: false } };
  }
  const sp = splitTuition(total - deposit, i);
  if (!sp.ok) return { ok: false, error: deposit > 0 ? 'Phần học phí còn lại sau khi đóng trước phải là số nguyên VNĐ dương và không nhỏ hơn số đợt đã chọn.' : sp.error };
  return { ok: true, value: { deposit, parts: sp.value, singleLump: false } };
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
    return { date: r.date, amount, paid: allocated, remaining: amount - allocated, overdue: !!r.date && r.date < today && allocated < amount };
  });
}

/** payment_allocation_label (payment-options.php). */
export function allocationLabel(alloc: unknown): string {
  const parts = (Array.isArray(alloc) ? alloc : []).map((r: any) => `Đợt ${Math.trunc(Number(r?.installment)) || 0}: ${Math.round(Number(r?.amount) || 0).toLocaleString('en-US')} VNĐ`);
  return parts.length ? parts.join('; ') : 'Theo thứ tự hạn đóng';
}
