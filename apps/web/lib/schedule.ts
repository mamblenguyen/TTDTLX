/** Tiện ích dùng chung cho các màn hình lịch (giờ dạng phút trong ngày, ngày YYYY-MM-DD). */
export const mins = (t: string): number => { const m = /^(\d{2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : -1; };
export const clock = (n: number): string => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const addDay = (d: string, n: number): string => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const isDate = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(Date.parse(`${d}T12:00:00Z`)).toISOString().slice(0, 10) === d;
export const DAY_NAMES = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

export interface BoardTeacher { id: number; name: string }
export interface BoardSession { id: number; teacher: number; vehicle?: number; a: number; b: number; start: string; end: string; who: string; content: string; type: string; vehicle_name?: string }
export interface BoardBlock { teacher: number; a: number; b: number; reason: string }
export interface BoardData { today: string; nowMinutes: number; teachers: BoardTeacher[]; vehicles: { id: number; name: string; hang?: string[] }[]; sessions: BoardSession[]; blocks: BoardBlock[]; windows: Record<string, number[][]> }

/** Trạng thái một ô 30 phút: '' = bấm được; còn lại là lý do không bấm được (past / leave / off). */
export function cellState(data: BoardData, teacher: number, a: number, b: number, date: string): '' | 'past' | 'leave' | 'off' {
  if (date < data.today || (date === data.today && a < data.nowMinutes)) return 'past';
  if (data.blocks.some((blk) => blk.teacher === teacher && a < blk.b && b > blk.a)) return 'leave';
  const w = data.windows[teacher];
  if (w?.length && !w.some((x) => a >= x[0] && b <= x[1])) return 'off';
  return '';
}

/** Thứ viết tắt của một ngày YYYY-MM-DD (CN, T2…T7). */
export const wdOf = (d: string): string => ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(`${d}T12:00:00Z`).getUTCDay()];
