/** Giờ dạy giáo viên (port của teacher-load.php): lưới giờ, rowspan, ngày nghỉ cả ngày — thuần hàm để kiểm thử. */
import { availabilityErrors, SlotLite } from './rules';
import { addDays, toMinutes, weekdayOf } from './time';

export const DAY_START = 6, DAY_END = 20;
export interface LoadSession { id: number; date: string; start: string; end: string; type: string; className: string }
export interface Cell { state: 'free' | 'busy' | 'off'; text: string; type?: string; session?: number }

export const monday = (d: string) => addDays(d, -(weekdayOf(d) - 1));
export const monthStart = (d: string) => d.slice(0, 8) + '01';
export const monthEnd = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).toISOString().slice(0, 10);
export function addMonth(d: string, n: number): string {
  const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + n, day = +d.slice(8, 10);
  const first = new Date(Date.UTC(y, m, 1)), last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, last))).toISOString().slice(0, 10);
}

/** week_grid: ngày => giờ => ô. Buổi chiếm giờ nếu giao nhau với [h, h+1); ô trống mà ngoài giờ nhận dạy / đang nghỉ là "off". */
export function buildGrid(days: string[], sessions: LoadSession[], slots: SlotLite[]): Record<string, Record<number, Cell>> {
  const grid: Record<string, Record<number, Cell>> = {};
  for (const day of days) {
    grid[day] = {};
    for (let h = DAY_START; h < DAY_END; h++) {
      let cell: Cell = { state: 'free', text: '' };
      for (const s of sessions) {
        if (s.date !== day) continue;
        const a = toMinutes(s.start), b = toMinutes(s.end);
        if (a >= 0 && b > a && a < (h + 1) * 60 && b > h * 60) { cell = { state: 'busy', type: s.type, text: `${s.className} · ${s.type}`, session: s.id }; break; }
      }
      const hh = (n: number) => String(n).padStart(2, '0') + ':00';
      if (cell.state === 'free' && availabilityErrors(slots, day, hh(h), hh(h + 1)).length) cell = { state: 'off', text: 'Nghỉ / ngoài giờ nhận dạy' };
      grid[day][h] = cell;
    }
  }
  return grid;
}

/** load_cell_rowspan: số hàng gộp của cùng một buổi; 0 nếu ô đã được gộp vào hàng trước. */
export function cellRowspan(column: Record<number, Cell>, hour: number): number {
  const c = column[hour];
  if (!c || c.state !== 'busy' || !c.session) return 1;
  const same = (o?: Cell) => !!o && o.state === 'busy' && o.session === c.session;
  if (same(column[hour - 1])) return 0;
  let span = 1; while (same(column[hour + span])) span++;
  return span;
}

/** load_off_days: ngày có khung nghỉ đã duyệt phủ hết giờ làm việc (06:00–20:00). */
export function offDays(slots: { slotType: string; timeFrom: string; timeTo: string; dateFrom: string; dateTo: string; weekdays?: string | null }[], from: string, to: string): Set<string> {
  const out = new Set<string>();
  for (const s of slots) {
    if (s.slotType !== 'unavailable' || s.timeFrom > '06:00' || s.timeTo < '20:00') continue;
    const days = s.weekdays ? s.weekdays.split(',').map(Number) : [];
    for (let d = s.dateFrom > from ? s.dateFrom : from; d <= (s.dateTo < to ? s.dateTo : to); d = addDays(d, 1)) if (!days.length || days.includes(weekdayOf(d))) out.add(d);
  }
  return out;
}

/** flow_num: số kiểu Việt (dấu phẩy thập phân), bỏ số 0 thừa. */
export const flowNum = (v: number) => { const s = (Math.round(v * 100) / 100).toFixed(2).replace('.', ','); const [i, f] = s.split(','); const ip = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return f === '00' ? ip : ip + ',' + f.replace(/0$/, ''); };
