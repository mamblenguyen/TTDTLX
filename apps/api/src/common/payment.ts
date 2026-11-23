/** Lựa chọn thanh toán học phí / phí khác (port của payment-options.php), thuần hàm để kiểm thử. */
import { createHash } from 'crypto';
import { scheduleBalance } from './fee-schedule';

export interface ExtraObligation { id: number; label: string; amount: number; settled: number; status: string; direction: string; due: string }
export interface PayOption {
  kind: 'tuition' | 'extra'; label: string; remaining: number; revision: string; limit?: number; installment?: number; obligationId?: number;
  schedule?: ReturnType<typeof scheduleBalance>;
}
export const PAY_METHODS = ['Tiền mặt', 'Chuyển khoản', 'Thẻ/POS'];
export const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

/** Danh sách khoản có thể đóng; thứ tự khóa giữ như bản gốc (through:i…, tuition, extra:id…). */
export function paymentOptions(total: number, paid: number, feeSchedule: { date: string; amount: number }[], extras: ExtraObligation[], today: string): [string, PayOption][] {
  const debt = Math.max(0, total - paid);
  const schedule = scheduleBalance(feeSchedule, paid, today);
  const revision = sha([total, paid, schedule]);
  const out: [string, PayOption][] = [];
  let sum = 0;
  schedule.forEach((r, i) => { if (r.remaining > 0) { sum += r.remaining; out.push([`through:${i}`, { kind: 'tuition', label: `Đóng đến hết đợt ${i + 1} (${r.date ? 'hạn ' + r.date : 'chưa định ngày'})`, remaining: Math.min(sum, debt), limit: debt, revision, installment: i + 1 }]); } });
  if (debt > 0) out.push(['tuition', { kind: 'tuition', label: 'Toàn bộ học phí còn nợ', remaining: debt, limit: debt, schedule, revision }]);
  for (const o of extras) {
    if (o.direction !== 'income' || o.status !== 'open' || o.amount <= o.settled) continue;
    out.push([`extra:${o.id}`, { kind: 'extra', obligationId: o.id, label: `${o.label} — hạn ${o.due}`, remaining: o.amount - o.settled, revision: sha([o.id, o.amount, o.settled, o.due, o.status]) }]);
  }
  return out;
}

export type Quote = { target: string; mode: string; kind: string; amount: number; revision: string; label: string; obligationId: number };
export function paymentQuote(options: [string, PayOption][], input: Record<string, any>): Quote | { error: string } {
  const target = input.payment_target ?? 'tuition', mode = input.payment_mode ?? 'custom';
  const map = new Map(options);
  if (typeof target !== 'string' || !map.has(target) || typeof mode !== 'string' || !['full', 'half', 'custom'].includes(mode)) return { error: 'Khoản thanh toán đã đóng đủ hoặc lựa chọn không hợp lệ. Hãy tải lại trang.' };
  const o = map.get(target)!;
  const expected = input.payment_revision ?? '';
  if (typeof expected !== 'string' || !expected || expected !== o.revision) return { error: 'Công nợ hoặc lịch đóng đã thay đổi. Hãy tải lại trang và kiểm tra số tiền trước khi tiếp tục.' };
  const raw = mode === 'full' ? o.remaining : mode === 'half' ? Math.ceil(o.remaining / 2) : (input.so_tien ?? input.amount ?? '');
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  const cap = mode === 'custom' ? (o.limit ?? o.remaining) : o.remaining;
  if (!Number.isFinite(n) || n <= 0 || n !== Math.trunc(n) || n > cap) return { error: 'Số tiền phải là số nguyên VNĐ dương và không vượt công nợ còn lại.' };
  return { target, mode, kind: o.kind, amount: n, revision: o.revision, label: o.label, obligationId: o.obligationId ?? 0 };
}

/** payment_allocation: phần của lần thu này rơi vào từng đợt. */
export function paymentAllocation(feeSchedule: { date: string; amount: number }[], paid: number, amount: number, today: string) {
  const before = scheduleBalance(feeSchedule, paid, today), after = scheduleBalance(feeSchedule, paid + amount, today);
  const rows: { installment: number; due_date: string; amount: number; remaining: number }[] = [];
  before.forEach((r, i) => { const a = after[i].paid - r.paid; if (a > 0) rows.push({ installment: i + 1, due_date: r.date, amount: a, remaining: after[i].remaining }); });
  return rows;
}

/** Mã phiếu thu PT-YYYYMMDD-HHMMSS-xxxxxx. */
export function receiptCode(prefix: string, now: { date: string; time?: string }, rand: string): string {
  const hms = (now.time ?? '00:00:00').replace(/:/g, '').padEnd(6, '0').slice(0, 6);
  return `${prefix}-${now.date.replace(/-/g, '')}-${hms}-${rand}`;
}
