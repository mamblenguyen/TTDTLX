/** Kế toán quản trị (port của business-reporting.php): khấu hao đường thẳng theo ngày thực tế trong từng tháng — thuần hàm để kiểm thử. */
import { addDays } from './time';

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const daysIn = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
const iso = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, d)).toISOString().slice(0, 10);

export interface AssetLite { costCents: number; residualCents: number; usefulMonths: number; startDate: string; endDate: string | null }

/** Số tiền khấu hao (đơn vị: đồng × 100) trong [from, to]. */
export function depreciation(a: AssetLite, from: string, to: string): number {
  if (from > to || a.usefulMonths <= 0) return 0;
  const sy = +a.startDate.slice(0, 4), sm = +a.startDate.slice(5, 7) - 1, sd = +a.startDate.slice(8, 10);
  const anchor = (offset: number) => { const y = sy + Math.floor((sm + offset) / 12), m = (((sm + offset) % 12) + 12) % 12; return iso(y, m, Math.min(sd, daysIn(y, m))); };
  const finish = addDays(anchor(a.usefulMonths), -1), end = [to, a.endDate || finish, finish].sort()[0], begin = from > a.startDate ? from : a.startDate;
  if (begin > end) return 0;
  const base = a.costCents - a.residualCents; let total = 0;
  for (let i = 0; i < a.usefulMonths; i++) {
    const s = anchor(i), e = addDays(anchor(i + 1), -1), x = begin > s ? begin : s, y = end < e ? end : e;
    if (x > y) continue;
    total += (base / a.usefulMonths) * (dayDiff(x, y) + 1) / (dayDiff(s, e) + 1);
  }
  return Math.round(total);
}

/** Số dư thuê xe: cọc đang giữ và tiền thuê đã thu (đồng × 100). */
export function rentalBalance(movements: { type: string; cents: number }[]): { deposit: number; paid: number } {
  const r = { deposit: 0, paid: 0 };
  for (const m of movements) switch (m.type) {
    case 'deposit_in': r.deposit += m.cents; break;
    case 'deposit_return': r.deposit -= m.cents; break;
    case 'deposit_apply': r.deposit -= m.cents; r.paid += m.cents; break;
    case 'rent_pay': r.paid += m.cents; break;
    case 'rent_refund': r.paid -= m.cents; break;
  }
  return r;
}
