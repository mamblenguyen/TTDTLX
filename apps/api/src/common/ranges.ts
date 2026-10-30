/** Bộ lọc khoảng thời gian nhanh + chuỗi doanh thu (port của localization.php: range_presets / range_from_preset / revenue_series). Giờ Việt Nam. */
import { addDays, isDate } from './time';

export const RANGE_PRESETS: Record<string, string> = {
  homnay: 'Hôm nay', homqua: 'Hôm qua', '7ngay': '7 ngày', '30ngay': '30 ngày', '90ngay': '90 ngày',
  thangnay: 'Tháng này', thangtruoc: 'Tháng trước', namnay: 'Năm nay', namtruoc: 'Năm trước', tuychon: 'Tùy chọn',
};

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
const firstOfMonth = (d: string) => d.slice(0, 8) + '01';
const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1..12
const pad2 = (n: number) => String(n).padStart(2, '0');

/** Trả về [từ, đến] (YYYY-MM-DD). `today` là ngày hiện tại theo giờ Việt Nam. */
export function rangeFromPreset(preset: string, customFrom = '', customTo = '', today: string): [string, string] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  switch (preset) {
    case 'homnay': return [today, today];
    case 'homqua': { const d = addDays(today, -1); return [d, d]; }
    case '7ngay': return [addDays(today, -6), today];
    case '90ngay': return [addDays(today, -89), today];
    case 'thangnay': return [firstOfMonth(today), today];
    case 'thangtruoc': { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; return [`${py}-${pad2(pm)}-01`, `${py}-${pad2(pm)}-${pad2(lastDayOfMonth(py, pm))}`]; }
    case 'namnay': return [`${y}-01-01`, today];
    case 'namtruoc': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    case 'tuychon': {
      let a = isDate(customFrom) ? customFrom : addDays(today, -29);
      let b = isDate(customTo) ? customTo : today;
      if (b < a) [a, b] = [b, a];
      if (dayDiff(a, b) > 1100) a = addDays(b, -1100);
      return [a, b];
    }
    default: return [addDays(today, -29), today];
  }
}

export interface Series { labels: string[]; values: number[]; total: number; byDay: boolean }

/** `sums`: khóa 'YYYY-MM-DD' (theo ngày) hoặc 'YYYY-MM' (theo tháng) → tổng tiền. Theo ngày khi khoảng ≤ 62 ngày. */
export function buildRevenueSeries(from: string, to: string, sumsByDay: Record<string, number>): Series {
  const byDay = dayDiff(from, to) + 1 <= 62;
  const labels: string[] = [], values: number[] = []; let total = 0;
  if (byDay) {
    for (let d = from; d <= to; d = addDays(d, 1)) { const v = sumsByDay[d] ?? 0; labels.push(`${d.slice(8)}/${d.slice(5, 7)}`); values.push(v); total += v; }
  } else {
    const monthSums: Record<string, number> = {};
    for (const [k, v] of Object.entries(sumsByDay)) if (k >= from && k <= to) monthSums[k.slice(0, 7)] = (monthSums[k.slice(0, 7)] ?? 0) + v;
    let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
    while (`${y}-${pad2(m)}-01` <= to) { const k = `${y}-${pad2(m)}`; const v = monthSums[k] ?? 0; labels.push(`${pad2(m)}/${y}`); values.push(v); total += v; m++; if (m > 12) { m = 1; y++; } }
  }
  return { labels, values, total, byDay };
}
