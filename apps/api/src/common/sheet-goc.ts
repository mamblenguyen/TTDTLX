import { LEAVE_RANGE, Merge, Period, isLeaveText, locate, masterCell, normName } from './sheet-plan';
import { plateKey } from './sheet-lines';
import type { RowSession, SlotLite } from './rules';

/**
 * Lịch làm việc chung (sheet gốc LLV) đọc CHỈ ĐỂ TRÁNH TRÙNG khi cho học viên chọn giờ: thầy nào bận, xe nào đang dùng.
 * Không có lệnh ghi nào ở đây. Nguyên tắc: thà ẩn bớt một khung giờ còn hơn mời học viên vào khung đã có người.
 *  - Ô có chữ = thầy bận cả buổi của ô đó, CỘNG thêm mọi khung giờ ghi trong ô ("DAT (7H30-17H30) …" ở ô Sáng thì bận tới 17h30).
 *  - Dòng thứ tư của mỗi ngày ghi xe của thầy hôm đó: xe ấy để dành cho thầy, người khác không dùng (trừ buổi thầy nghỉ).
 */
const PERIODS: Period[] = ['sang', 'chieu', 'toi'];
const alnum = (t: string): number => (t.match(/[\p{L}\p{N}]/gu) ?? []).length;
const pad = (n: number) => String(n).padStart(2, '0');

/** Mọi khung giờ ghi ở BẤT KỲ đâu trong chữ: "DAT (7H30-17h30)", "Sân Thô 7h30-11h", "13:00 đến 17:00", "7h30 - 17". */
export function rangesIn(text: string): [string, string][] {
  const out: [string, string][] = [];
  const re = /(?<!\d)(\d{1,2})\s*(?:[hg]\s*(\d{2})?(?!\d)|:(\d{2}))\s*(?:[-–—~→]+|đến|den|tới|toi)\s*(\d{1,2})(?:\s*[hg]\s*(\d{2})?(?!\d)|:(\d{2})|(?![\d/.]))/giu;
  for (const m of String(text ?? '').matchAll(re)) {
    let a = +m[1] * 60 + +(m[2] ?? m[3] ?? 0), z = +m[4] * 60 + +(m[5] ?? m[6] ?? 0);
    if (+m[1] > 23 || +m[4] > 23 || a % 60 !== +(m[2] ?? m[3] ?? 0) || +(m[5] ?? m[6] ?? 0) > 59) continue;
    if (a < 360 && z <= 720) a += 720;           // "1h30-5h": giờ chiều viết tắt
    if (z <= a) z += 720;                        // "7h30-5h30" = tới 17h30
    if (z <= a || z > 1439) continue;
    out.push([`${pad(Math.floor(a / 60))}:${pad(a % 60)}`, `${pad(Math.floor(z / 60))}:${pad(z % 60)}`]);
  }
  return out;
}

export interface GocVehicle { id: number; plateNumber: string; name?: string | null; vehicleType?: string | null }
const STOP = new Set(['tai', 'tap', 'lai', 'san', 'dong', 'hang', 'mau']);
/**
 * Xe ghi trong ô: biển đầy đủ ("65A-320.01") hoặc số đuôi biển ("46", "Vf5(30)", "Xe ss 37") hoặc tên xe ("Veloz").
 * Một chữ khớp nhiều xe thì giữ TẤT CẢ (an toàn). `la` = có chữ nhưng không nhận ra xe nào.
 */
export function vehiclesIn(text: string, all: GocVehicle[]): { ids: number[]; la: string[] } {
  const ids = new Set<number>(), la: string[] = [];
  for (const raw of String(text ?? '').split(/[\n,;+&]|\s+và\s+/u)) {
    let t = raw.trim(); if (alnum(t) < 2) continue;
    const found = new Set<number>(); let coMa = false;
    for (const m of t.matchAll(/\d{2}[A-Za-z]\d?[-\s.]*\d{3}\.?\d{2}(?!\d)/g)) { coMa = true; for (const v of all) if (plateKey(v.plateNumber) === plateKey(m[0])) found.add(v.id); t = t.replace(m[0], ' '); }
    const words = normName(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && /[a-z]/.test(w) && !STOP.has(w)).map((w) => w.replace(/^xe(?=\d)/, ''));
    const named = all.filter((v) => { const n = normName(`${v.name ?? ''} ${v.vehicleType ?? ''}`).replace(/[^a-z0-9]/g, ''); return words.some((w) => /[a-z]/.test(w) && n.includes(w)); });
    for (const m of t.matchAll(/(?:^|[^\dA-Za-z.]|xe)(\d{2,5})(?![\dA-Za-z])/gi)) {
      coMa = true; const hit = all.filter((v) => plateKey(v.plateNumber).endsWith(m[1])), both = hit.filter((v) => named.includes(v));
      for (const v of both.length ? both : hit) found.add(v.id);
    }
    if (!coMa) for (const v of named) found.add(v.id);
    if (!found.size) la.push(raw.trim()); for (const id of found) ids.add(id);
  }
  return { ids: [...ids], la };
}

export interface GocBusy { teacher: string; date: string; from: string; to: string; text: string; leave: boolean }
export interface GocCar { teacher: string; date: string; text: string }
export interface GocTab { recognized: boolean; teachers: string[]; dates: string[]; busy: GocBusy[]; cars: GocCar[] }
/** Đọc một tab tháng của sheet gốc. `dates`: các ngày tìm thấy đủ ba dòng Sáng/Chiều/Tối. */
export function readGocTab(grid: string[][], merges: Merge[], year: number, month: number): GocTab {
  const loc = locate(grid, year, month); if (!loc) return { recognized: false, teachers: [], dates: [], busy: [], cars: [] };
  const busy: GocBusy[] = [], cars: GocCar[] = [], cell = (r: number, c: number) => String(grid[r]?.[c] ?? '').trim();
  const starts = new Set([...loc.rows.values()].map((v) => Math.min(...(Object.values(v) as number[]))));
  const dates = [...loc.rows].filter(([, v]) => PERIODS.every((p) => v[p] !== undefined)).map(([d]) => d);
  for (const col of loc.cols.values()) {
    const teacher = cell(loc.headerRow, col);
    for (const [date, rows] of loc.rows) {
      const inDay = new Set(Object.values(rows) as number[]);
      for (const p of PERIODS) {
        const r = rows[p]; if (r === undefined) continue;
        const m = masterCell(r, col, merges), text = cell(m.r, m.c); if (alnum(text) < 2) continue;
        const leave = isLeaveText(text) && text.split('\n').every((l) => alnum(l) < 2 || isLeaveText(l));
        const spans: [string, string][] = [LEAVE_RANGE[p], ...(leave || !inDay.has(m.r) ? [] : rangesIn(text))];
        for (const [from, to] of spans) busy.push({ teacher, date, from, to, text: text.replace(/\s+/g, ' ').slice(0, 300), leave });
      }
      const x = rows.toi === undefined ? -1 : rows.toi + 1;   // dòng ghi xe: ngay dưới dòng Tối, chưa sang ngày khác
      if (x > 0 && !starts.has(x) && !['sang', 'chieu'].includes(normName(cell(x, 1)))) {
        const m = masterCell(x, col, merges), text = cell(m.r, m.c);
        if (!inDay.has(m.r) && alnum(text) >= 2 && !isLeaveText(text)) cars.push({ teacher, date, text });
      }
    }
  }
  return { recognized: true, teachers: [...loc.cols.values()].map((c) => cell(loc.headerRow, c)), dates, busy, cars };
}

/* ---------- bản đọc gần nhất, dùng chung cho việc gợi ý và đặt giờ ---------- */
export interface GocItem { teacherId: number; date: string; from: string; to: string; text: string; leave: boolean; vehicleIds: number[] }
export interface GocData {
  items: GocItem[];
  /** `ngày` → xe → các thầy được ghi xe đó hôm ấy. */
  cars: Map<string, Map<number, number[]>>;
  /** Ngày thuộc tab có trên sheet nhưng đọc không ra: không xác minh được nên không cho học viên chọn. */
  unread: Set<string>;
}
let data: GocData | null = null, byTeacher = new Map<string, GocItem[]>(), byDate = new Map<string, GocItem[]>();
let refresher: ((maxAgeMs: number) => Promise<boolean>) | null = null;
const push = (m: Map<string, GocItem[]>, k: string, v: GocItem) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
export function setGoc(d: GocData | null): void { data = d; byTeacher = new Map(); byDate = new Map(); for (const i of d?.items ?? []) { push(byTeacher, `${i.teacherId}|${i.date}`, i); push(byDate, i.date, i); } }
export const onGocRefresh = (fn: typeof refresher) => { refresher = fn; };
/** Đọc lại sheet gốc nếu bản đang giữ cũ hơn `maxAgeMs`. false = đang bật nhưng không đọc được. Chưa bật thì luôn true. */
export const freshGoc = async (maxAgeMs: number): Promise<boolean> => (refresher ? refresher(maxAgeMs) : true);
export const CAU_CHUA_DOI_CHIEU = 'Hệ thống đang đối chiếu lịch của thầy và xe, chưa xếp được lúc này. Anh/chị thử lại sau ít phút giúp trung tâm nhé.';
/** false = ngày này không đọc được trên sheet gốc nên không được mời học viên. */
export const gocReadable = (date: string): boolean => !data?.unread.has(date);

/** Thầy bận / nghỉ theo sheet gốc, dạng khung nghỉ ảo (dùng với availabilityErrors). */
export const gocSlots = (teacherId: number, date: string): SlotLite[] =>
  (byTeacher.get(`${teacherId}|${date}`) ?? []).map((i) => ({ slotType: 'unavailable', timeFrom: i.from, timeTo: i.to, dateFrom: date, dateTo: date, status: 'approved', busy: true }));
/** Xe đang dùng theo sheet gốc, dạng buổi ảo (dùng với sessionConflicts). */
export const gocRows = (date: string): RowSession[] =>
  (byDate.get(date) ?? []).filter((i) => !i.leave).flatMap((i) => i.vehicleIds.map((vehicleId) => ({ id: 0, label: 'lịch làm việc chung (Google Sheet)', date, classId: null, teacherId: null, vehicleId, start: i.from, end: i.to, room: null, studentId: null, participants: [], excluded: [], guests: [], attended: [] })));
/** Xe được ghi cho thầy này hôm đó. */
export const gocCarsOf = (teacherId: number, date: string): number[] => [...(data?.cars.get(date) ?? [])].filter(([, ts]) => ts.includes(teacherId)).map(([v]) => v);
/** Xe đã dành cho thầy KHÁC hôm đó (thầy ấy nghỉ trọn khung giờ này thì xe được dùng). */
export function gocCarTaken(vehicleId: number, teacherId: number, date: string, start: string, end: string): boolean {
  const ts = data?.cars.get(date)?.get(vehicleId); if (!ts?.length || ts.includes(teacherId)) return false;
  return ts.some((t) => !(byTeacher.get(`${t}|${date}`) ?? []).some((i) => i.leave && i.from <= start && i.to >= end));
}
