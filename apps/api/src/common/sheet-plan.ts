/**
 * Ghi lịch sân thô ra Google Sheet "LLV" (một tab mỗi tháng, cột = giáo viên, dòng = ngày × Sáng/Chiều/Tối).
 * File này CHỈ chứa logic thuần (không gọi Google): đọc cấu trúc bảng, tìm ô, và tính các thay đổi cần ghi.
 *
 * Nguyên tắc vì người sắp lịch vẫn sửa tay trên sheet:
 *  - Mỗi học viên một DÒNG trong ô của thầy; hệ thống nhớ chính xác dòng nào nó đã ghi (state).
 *  - Chỉ xóa / đổi một dòng khi dòng đó còn NGUYÊN VĂN như hệ thống đã ghi. Đã bị sửa tay thì không đụng, chỉ báo.
 *  - Dòng do người khác thêm (DAT, KDC, ghi chú...) trong cùng ô được giữ nguyên.
 *  - Ô gộp nhiều dòng (thầy nghỉ cả ngày, DAT cả ngày) thì không ghi, chỉ báo.
 */

export type Period = 'sang' | 'chieu' | 'toi';
export const PERIOD_LABEL: Record<Period, string> = { sang: 'Sáng', chieu: 'Chiều', toi: 'Tối' };
export interface Merge { r1: number; c1: number; r2: number; c2: number }   // như Google Sheets: bắt đầu 0, kết thúc loại trừ

export const periodOf = (start: string): Period => (start < '12:00' ? 'sang' : start < '17:00' ? 'chieu' : 'toi');
/** 07:30 → 7h30, 11:00 → 11h (đúng cách ghi trong sheet). */
export const hLabel = (t: string): string => { const [h, m] = String(t).split(':'); return m === '00' || m === undefined ? `${+h}h` : `${+h}h${m}`; };
/** So khớp tên không phân biệt dấu, hoa thường, bỏ chữ "Thầy": "KHƯƠNG" = "Thầy Khương". */
export const normName = (s: string): string => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\bthay\b/g, '').replace(/\s+/g, ' ').trim();
export const colLetters = (c: number): string => { let n = c + 1, s = ''; while (n > 0) { s = String.fromCharCode(65 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); } return s; };
export const a1 = (tab: string, row: number, col: number): string => `'${tab.replace(/'/g, "''")}'!${colLetters(col)}${row + 1}`;

/** Chữ ở cột loại của dòng do hệ thống ghi. */
export const KIND_LABEL: Record<string, string> = { san_tho: 'Sân thô', sa_hinh: 'Sa hình', duong_truong: 'DAT' };
/** Nhóm loại của chữ ở cột 2 (nhận cả cách gõ tay: "Sân thô tại KDC", "Đường trường", "SH"…). Rỗng nếu không thuộc ba loại hệ thống ghi. */
export function kindOfText(raw: string): 'san_tho' | 'sa_hinh' | 'duong_truong' | '' {
  const k = normName(raw);
  if (/\bsan tho\b|^kdc\b/.test(k)) return 'san_tho';
  if (/\bsa hinh\b|^sh$|\bcam ung\b/.test(k)) return 'sa_hinh';
  if (/\bduong truong\b|^dat$|\bdat\b/.test(k)) return 'duong_truong';
  return '';
}
export interface LineInfo { start: string; end: string; name: string; dob?: string; klass?: string; phone?: string; vehicle?: string; /** san_tho (mặc định) | sa_hinh | duong_truong */ category?: string; /** Buổi DAT: tỉnh điểm đến, ghi ở cuối dòng. */ destination?: string }
/** "7h30-11h | Sân thô | Họ tên | dd/mm/yyyy | lớp | SĐT | - | Xe 65A-xxx" (đúng thứ tự cột như các ô đang nhập tay). */
export function lineText(i: LineInfo): string {
  const dob = i.dob && /^\d{4}-\d{2}-\d{2}$/.test(i.dob) ? i.dob.split('-').reverse().join('/') : '-';
  return [`${hLabel(i.start)}-${hLabel(i.end)}`, KIND_LABEL[i.category ?? 'san_tho'] ?? 'Sân thô', i.name.trim().replace(/\s+/g, ' '), dob, i.klass || '-', i.phone || '-', '-', i.vehicle ? `Xe ${i.vehicle}` : '-'].join(' | ') + (i.destination ? ` → ${i.destination}` : '');
}

/** Bỏ đoạn " → <tỉnh điểm đến>" ở cuối (dòng hoặc từng cột) khi đọc ngược sheet. */
export const boDiemDen = (t: string): string => String(t ?? '').replace(/\s*→.*$/, '');

export interface DesiredLine { id: string; date: string; period: Period; teacherId: number; teacher: string; text: string; /** Ghi chú ô của học viên này (buổi DAT). */ note?: string }
export interface StateEntry { id: string; text: string; teacher: string; date: string; period: Period; manual?: boolean }
/** Ô "NGHỈ" do HỆ THỐNG đã ghi lên sheet (từ khung nghỉ nhập trong hệ thống): khóa `ngày|buổi đầu|mã thầy`. */
export interface MarkState { date: string; period: Period; teacher: string }
export interface SyncState { entries: Record<string, StateEntry[]>; marks?: Record<string, MarkState>; /** chữ ký các khung nghỉ trong hệ thống ở lần đồng bộ đầy đủ gần nhất */ markSig?: string; /** ghi chú ô hệ thống đã ghi (xem sheet-notes.ts) */ notes?: Record<string, { text: string; teacher: string; date: string; period: Period; khac?: boolean }>; /** chữ ký ghi chú cần có ở lần đồng bộ gần nhất */ noteSig?: string }
export const keyOf = (date: string, period: string, teacherId: number) => `${date}|${period}|${teacherId}`;

interface Located { cols: Map<string, number>; rows: Map<string, Partial<Record<Period, number>>>; headerRow: number }

/**
 * Nhãn ngày ở cột A: "T3 (1/12)", "CN ( 6/12)" (tab tháng 12) hoặc không ngoặc "T6 01/01", "CN 10/01", "Chủ nhật 3/1" (tab tháng 1/2027).
 * Không nhận ngày sinh dạng dd/mm/yyyy.
 */
const DAY_LABEL = /\(\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\)|^\s*(?:T\s*[2-7]|CN|Ch[uủ]\s*nh[aậ]t)\.?\s*(\d{1,2})\s*\/\s*(\d{1,2})(?!\s*\/\s*\d)/i;
/** Tìm hàng tiêu đề (cột B = "Buổi", các cột sau là tên thầy) và các dòng Sáng/Chiều/Tối của từng ngày (xem DAY_LABEL). */
export function locate(grid: string[][], year: number, month: number): Located | null {
  const cell = (r: number, c: number) => String(grid[r]?.[c] ?? '').trim();
  let h = -1;
  for (let r = 0; r < Math.min(grid.length, 30); r++) if (normName(cell(r, 1)) === 'buoi' && [2, 3, 4].every((c) => cell(r, c) && !/^[\d\s/+.-]+$/.test(cell(r, c)))) { h = r; break; }
  if (h < 0) return null;
  const cols = new Map<string, number>();
  for (let c = 2; c < (grid[h]?.length ?? 0); c++) { const n = normName(cell(h, c)); if (n && !cols.has(n)) cols.set(n, c); }
  const rows = new Map<string, Partial<Record<Period, number>>>();
  let cur = '', seen: Partial<Record<Period, number>> = {};
  for (let r = h + 1; r < grid.length; r++) {
    const m = DAY_LABEL.exec(cell(r, 0));
    if (m) {   // nhãn ngày chỉ ở dòng đầu của ô gộp (Google) hoặc lặp ở mọi dòng (đọc từ file Excel): cùng ngày thì không đặt lại
      const d = +(m[1] ?? m[3]), mo = +(m[2] ?? m[4]), y = month === 12 && mo === 1 ? year + 1 : month === 1 && mo === 12 ? year - 1 : year, k = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (k !== cur) { cur = k; seen = rows.get(k) ?? {}; rows.set(k, seen); }
    }
    if (!cur) continue;
    const p = ({ sang: 'sang', chieu: 'chieu', toi: 'toi' } as Record<string, Period>)[normName(cell(r, 1))];
    if (p && seen[p] === undefined) seen[p] = r;   // lần "Tối" thứ hai là dòng ghi xe → bỏ qua
  }
  // Ô "Chiều" ở cột B bị để trống (vd. CN 13/12): đúng một dòng trống nằm giữa Sáng và Tối của cùng ngày thì đó là dòng Chiều.
  for (const s of rows.values()) if (s.chieu === undefined && s.sang !== undefined && s.toi === s.sang + 2 && !cell(s.sang + 1, 1)) s.chieu = s.sang + 1;
  return { cols, rows, headerRow: h };
}

export const masterCell = (r: number, c: number, merges: Merge[]): { r: number; c: number } => masterOf(r, c, merges);
function masterOf(r: number, c: number, merges: Merge[]): { r: number; c: number; span: boolean } {
  const m = merges.find((x) => r >= x.r1 && r < x.r2 && c >= x.c1 && c < x.c2);
  return m ? { r: m.r1, c: m.c1, span: m.r2 - m.r1 > 1 || m.c2 - m.c1 > 1 } : { r, c, span: false };
}

/** Các dòng cần có (desired) đã đúng bằng những gì hệ thống đã ghi (state) trong cửa sổ [from, to] → không cần đọc/ghi sheet. */
export function sameDesired(desired: DesiredLine[], state: SyncState, from: string, to: string): boolean {
  const a = desired.filter((d) => d.date >= from && d.date <= to).map((d) => `${keyOf(d.date, d.period, d.teacherId)}|${d.id}|${d.text}`).sort();
  const b = Object.entries(state.entries).flatMap(([k, v]) => v.filter((e) => e.date >= from && e.date <= to).map((e) => `${k}|${e.id}|${e.text}`)).sort();
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Gộp/tách ô cần làm trên sheet (chỉ số 0, cuối loại trừ): tách trước → ghi chữ → gộp sau. */
/** Giờ của từng buổi khi tính lịch nghỉ (cùng cách chia buổi với xe tắt theo lịch: Sáng < 12:00, Chiều 12:00–17:30, Tối ≥ 17:30). */
export const LEAVE_RANGE: Record<Period, [string, string]> = { sang: ['00:00', '12:00'], chieu: ['12:00', '17:30'], toi: ['17:30', '23:59'] };
/** Ô ghi "NGHỈ" (có thể kèm "PHÉP", "CẢ NGÀY"…): một dòng ngắn bắt đầu bằng chữ nghỉ. Dòng dài hay ghi chú khác (DAT, KDC…) không tính. */
export const isLeaveText = (cell: string): boolean => String(cell ?? '').split('\n').some((l) => l.trim().length > 0 && l.trim().length <= 40 && /^nghi(\s|$|[.,:;!-])/.test(normName(l)));
export interface LeaveFound { teacher: string; date: string; from: string; to: string; periods: Period[] }
/** Giờ làm việc của từng buổi (khối sân thô): khung nghỉ "phủ" buổi khi bao trọn khối này. */
export const PERIOD_BLOCK: Record<Period, [string, string]> = { sang: ['07:30', '11:00'], chieu: ['13:00', '17:00'], toi: ['17:30', '20:30'] };
const PERIODS: Period[] = ['sang', 'chieu', 'toi'];
const hmMin = (t: string): number => (+String(t).slice(0, 2)) * 60 + (+String(t).slice(3, 5));
/** Khung giờ [from, to] có bao trọn khối làm việc của buổi p không. */
export const coversBlock = (from: string, to: string, p: Period): boolean => hmMin(from) <= hmMin(PERIOD_BLOCK[p][0]) && hmMin(to) >= hmMin(PERIOD_BLOCK[p][1]);

function mergeAt(r: number, c: number, merges: Merge[]): Merge | undefined { return merges.find((x) => r >= x.r1 && r < x.r2 && c >= x.c1 && c < x.c2); }

function leavesOf(loc: Located, grid: string[][], merges: Merge[]): LeaveFound[] {
  const out: LeaveFound[] = [];
  for (const [, col] of loc.cols) {
    const teacher = String(grid[loc.headerRow]?.[col] ?? '').trim();
    for (const [date, rows] of loc.rows) {
      const off = PERIODS.map((p) => { const r = rows[p]; if (r === undefined) return false; const m = masterOf(r, col, merges); return isLeaveText(String(grid[m.r]?.[m.c] ?? '')); });
      for (let i = 0; i < PERIODS.length; i++) {
        if (!off[i]) continue;
        let j = i; while (j + 1 < PERIODS.length && off[j + 1]) j++;
        out.push({ teacher, date, from: LEAVE_RANGE[PERIODS[i]][0], to: LEAVE_RANGE[PERIODS[j]][1], periods: PERIODS.slice(i, j + 1) }); i = j;
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.teacher.localeCompare(b.teacher) || a.from.localeCompare(b.from));
}
/** Các khung NGHỈ của từng thầy trên MỘT tab tháng: ô "NGHỈ" (kể cả ô gộp nhiều dòng) → các buổi bị phủ; các buổi liên tục gộp thành một khung giờ. */
export function findLeaves(grid: string[][], merges: Merge[], year: number, month: number): LeaveFound[] {
  const loc = locate(grid, year, month); return loc ? leavesOf(loc, grid, merges) : [];
}

export interface BusyFound { teacher: string; date: string; from: string; to: string; text: string }
/** Một dòng chữ trong ô của thầy (không phải NGHỈ): để nhận dạng thay đổi sửa tay / dòng học viên gõ tay. `system`: đúng nguyên văn dòng hệ thống đã ghi. */
export interface SheetLineAt { teacher: string; date: string; periods: Period[]; text: string; system: boolean }
export interface TabAnalysis { recognized: boolean; teachers: string[]; leaves: LeaveFound[]; busy: BusyFound[]; lines: SheetLineAt[] }
const alnum = (t: string): number => (t.match(/[\p{L}\p{N}]/gu) ?? []).length;
const pad2 = (n: number) => String(n).padStart(2, '0');
/** Giờ ghi ở đầu dòng: "7h30-11h | KDC…", "8h-18h CẢM ỨNG…", "13:00-17:30 …". Không có thì null. */
export function parseLineRange(line: string): [string, string] | null {
  const m = /^\s*(?:[-–•*]\s*)?(\d{1,2})(?:h(\d{2})?|:(\d{2}))\s*[-–—]\s*(\d{1,2})(?:h(\d{2})?|:(\d{2}))/i.exec(line); if (!m) return null;
  const h1 = +m[1], n1 = +(m[2] ?? m[3] ?? 0), h2 = +m[4], n2 = +(m[5] ?? m[6] ?? 0);
  if (h1 > 23 || h2 > 23 || n1 > 59 || n2 > 59) return null;
  const a = `${pad2(h1)}:${pad2(n1)}`, z = `${pad2(h2)}:${pad2(n2)}`; return a < z ? [a, z] : null;
}
/** Dòng do HỆ THỐNG ghi (hoặc dòng sân thô nhập tay): không tính là "thầy bận" vì còn ghép thêm học viên được. */
const isSanThoLine = (line: string, mine: Set<string>): boolean => mine.has(line) || /\|\s*san tho\s*\|/.test(normName(line));

/** Phân tích MỘT tab tháng: có nhận ra cấu trúc không, các thầy có cột, các khung NGHỈ, và các khung thầy BẬN (ô có buổi/ghi chú khác, không phải NGHỈ, không phải dòng sân thô). */
export function analyzeTab(grid: string[][], merges: Merge[], year: number, month: number, mine: Set<string> = new Set()): TabAnalysis {
  const loc = locate(grid, year, month); if (!loc) return { recognized: false, teachers: [], leaves: [], busy: [], lines: [] };
  const busy: BusyFound[] = [], lines: SheetLineAt[] = [], seen = new Set<string>();
  for (const [, col] of loc.cols) {
    const teacher = String(grid[loc.headerRow]?.[col] ?? '').trim();
    for (const [date, rows] of loc.rows) {
      const done = new Set<number>();
      for (const p of PERIODS) {
        const r = rows[p]; if (r === undefined) continue;
        const m = masterOf(r, col, merges); if (done.has(m.r)) continue; done.add(m.r);
        const mg = mergeAt(r, col, merges), covered = mg ? PERIODS.filter((q) => rows[q] !== undefined && rows[q]! >= mg.r1 && rows[q]! < mg.r2) : [p];   // ô lẻ: đúng buổi của ô; ô gộp: các buổi nằm trong ô gộp
        const range: [string, string] = [LEAVE_RANGE[covered[0] ?? p][0], LEAVE_RANGE[covered[covered.length - 1] ?? p][1]];
        for (const raw of String(grid[m.r]?.[m.c] ?? '').split('\n')) {
          const line = raw.trim(); if (alnum(line) >= 2 && !isLeaveText(line)) lines.push({ teacher, date, periods: covered.length ? covered : [p], text: line, system: mine.has(line) });
          if (alnum(line) < 2 || isLeaveText(line) || isSanThoLine(line, mine)) continue;
          const [from, to] = parseLineRange(line) ?? range, k = `${teacher}|${date}|${from}|${to}|${line}`; if (seen.has(k)) continue; seen.add(k);
          busy.push({ teacher, date, from, to, text: line.slice(0, 80) });
        }
      }
    }
  }
  return { recognized: true, teachers: [...loc.cols.keys()], leaves: leavesOf(loc, grid, merges), busy, lines };
}

/** Một khung nghỉ đã nhập TRONG HỆ THỐNG, tách theo ngày (đã xét thứ trong tuần), cần ghi NGHỈ lên sheet. */
export interface SysLeave { teacherId: number; teacher: string; date: string; from: string; to: string }
export interface MarkPlan { edits: { row: number; col: number; value: string }[]; marks: Record<string, MarkState>; conflicts: string[]; written: number; cleared: number }
/** Ghi chữ NGHỈ lên sheet cho khung nghỉ nhập trong hệ thống (chỉ vào ô TRỐNG; ô đã có chữ khác thì báo, không ghi); gỡ NGHỈ do hệ thống ghi khi khung nghỉ không còn. Khung nghỉ chỉ phủ một phần buổi thì chưa ghi. */
export function planLeaveMarks(o: { year: number; month: number; grid: string[][]; merges: Merge[]; leaves: SysLeave[]; prev: Record<string, MarkState>; from: string; to: string }): MarkPlan {
  const res: MarkPlan = { edits: [], marks: { ...o.prev }, conflicts: [], written: 0, cleared: 0 };
  const loc = locate(o.grid, o.year, o.month), prefix = `${o.year}-${String(o.month).padStart(2, '0')}-`, inTab = (d: string) => d.startsWith(prefix) && d >= o.from && d <= o.to;
  if (!loc) return res;   // không nhận ra tab: giữ nguyên, không ghi gì
  const cell = (r: number, c: number) => String(o.grid[r]?.[c] ?? '');
  const lbl = (teacher: string, date: string, p: Period) => `${PERIOD_LABEL[p]} ${date.split('-').reverse().join('/')} · ${teacher}`;
  type Want = { r: number; c: number; first: Period; date: string; teacher: string; teacherId: number };
  const wants = new Map<string, Want>(), skipped = new Set<string>(), byDay = new Map<string, SysLeave[]>();
  for (const l of o.leaves) if (inTab(l.date)) (byDay.get(`${l.teacherId}|${l.date}`) ?? byDay.set(`${l.teacherId}|${l.date}`, []).get(`${l.teacherId}|${l.date}`)!).push(l);
  for (const ls of byDay.values()) {
    const { teacher, teacherId, date } = ls[0], col = loc.cols.get(normName(teacher)), rows = loc.rows.get(date);
    const cov = (p: Period) => ls.some((l) => coversBlock(l.from, l.to, p));
    if (col === undefined) { skipped.add(`Không thấy cột "${teacher}" trên sheet: chưa ghi NGHỈ ngày ${date.split('-').reverse().join('/')}.`); continue; }
    if (!rows) continue;
    const covered = PERIODS.filter((p) => rows[p] !== undefined && cov(p));
    if (ls.some((l) => PERIODS.some((p) => rows[p] !== undefined && !cov(p) && hmMin(l.from) < hmMin(PERIOD_BLOCK[p][1]) && hmMin(l.to) > hmMin(PERIOD_BLOCK[p][0])))) skipped.add(`Khung nghỉ của ${teacher} ngày ${date.split('-').reverse().join('/')} chỉ phủ một phần buổi: chưa ghi NGHỈ cho phần đó (đặt nghỉ trọn buổi để ghi lên sheet).`);
    for (const p of covered) {
      const r = rows[p]!, m = masterOf(r, col, o.merges), mg = mergeAt(r, col, o.merges);
      if (mg) {   // ô gộp: chỉ dùng khi gọn trong một cột và các dòng buổi của ngày này, và nghỉ phủ hết các buổi nằm trong ô gộp
        const inMerge = PERIODS.filter((q) => rows[q] !== undefined && rows[q]! >= mg.r1 && rows[q]! < mg.r2), dayLo = Math.min(...(Object.values(rows) as number[])), dayHi = Math.max(...(Object.values(rows) as number[]));
        if (mg.c2 - mg.c1 > 1 || mg.r1 < dayLo || mg.r2 > dayHi + 1 || !inMerge.every(cov)) { skipped.add(`Ô ${lbl(teacher, date, p)} đang gộp lẫn buổi khác: chưa ghi NGHỈ.`); continue; }
        const first = inMerge[0]; wants.set(`${date}|${first}|${teacherId}`, { r: m.r, c: m.c, first, date, teacher, teacherId });
      } else wants.set(`${date}|${p}|${teacherId}`, { r, c: col, first: p, date, teacher, teacherId });
    }
  }
  const want = new Set<string>();
  for (const [k, w] of wants) {
    const txt = cell(w.r, w.c).trim();
    if (txt === '') { res.edits.push({ row: w.r, col: w.c, value: 'NGHỈ' }); (o.grid[w.r] ??= [])[w.c] = 'NGHỈ'; res.marks[k] = { date: w.date, period: w.first, teacher: w.teacher }; res.written++; want.add(`${w.r},${w.c}`); }
    else if (txt === 'NGHỈ' && o.prev[k]) { res.marks[k] = o.prev[k]; want.add(`${w.r},${w.c}`); }   // của mình, còn nguyên
    else if (isLeaveText(txt)) { /* sheet đã có chữ nghỉ do người sắp lịch ghi: khỏi ghi, và không nhận là của mình */ want.add(`${w.r},${w.c}`); delete res.marks[k]; }
    else { skipped.add(`Ô ${lbl(w.teacher, w.date, w.first)} đã có nội dung khác: chưa ghi NGHỈ.`); delete res.marks[k]; }
  }
  for (const [k, mk] of Object.entries(o.prev)) {   // gỡ NGHỈ do hệ thống ghi khi khung nghỉ không còn
    if (wants.has(k) || !inTab(mk.date)) continue;
    const col = loc.cols.get(normName(mk.teacher)), r = loc.rows.get(mk.date)?.[mk.period];
    if (col === undefined || r === undefined) continue;   // không định vị được: giữ dấu vết, không đụng
    const m = masterOf(r, col, o.merges);
    if (cell(m.r, m.c).trim() === 'NGHỈ' && !want.has(`${m.r},${m.c}`)) { res.edits.push({ row: m.r, col: m.c, value: '' }); (o.grid[m.r] ??= [])[m.c] = ''; res.cleared++; }
    delete res.marks[k];   // đã gỡ, hoặc người khác đã sửa ô (không còn là của mình)
  }
  res.conflicts.push(...skipped);
  return res;
}

export interface LayoutOps { unmerge: Merge[]; merge: Merge[] }
export interface PlanResult { edits: { row: number; col: number; value: string }[]; state: SyncState; conflicts: string[]; written: number; removed: number; layout: LayoutOps }

/**
 * Tính các thay đổi cho MỘT tab (tháng month/năm year). Chỉ xử lý các dòng thuộc tháng của tab và nằm trong cửa sổ [from, to].
 * `grid` được cập nhật tại chỗ theo các thay đổi (để chạy lại ngay sau đó không ra thay đổi: idempotent).
 */
export function planTab(o: { year: number; month: number; grid: string[][]; merges: Merge[]; desired: DesiredLine[]; state: SyncState; from: string; to: string; /** cho phép tự gộp/tách ô theo buổi liên tục (cần client hỗ trợ) */ layout?: boolean }): PlanResult {
  const res: PlanResult = { edits: [], state: { entries: { ...o.state.entries } }, conflicts: [], written: 0, removed: 0, layout: { unmerge: [], merge: [] } };
  const loc = locate(o.grid, o.year, o.month), prefix = `${o.year}-${String(o.month).padStart(2, '0')}-`;
  const inTab = (date: string) => date.startsWith(prefix) && date >= o.from && date <= o.to;
  const want = new Map<string, DesiredLine[]>();
  for (const d of o.desired) if (inTab(d.date)) (want.get(keyOf(d.date, d.period, d.teacherId)) ?? want.set(keyOf(d.date, d.period, d.teacherId), []).get(keyOf(d.date, d.period, d.teacherId))!).push(d);
  const keys = new Set<string>([...want.keys(), ...Object.entries(o.state.entries).filter(([, v]) => v[0] && inTab(v[0].date)).map(([k]) => k)]);
  if (!loc) { if (keys.size) res.conflicts.push('Không nhận ra cấu trúc tab (cần dòng tiêu đề có "Buổi" và tên các thầy).'); return res; }

  // dòng do chính hệ thống đã ghi (chưa bị sửa tay) + dòng vừa ghi trong lượt này: ô gộp chỉ chứa những dòng này vẫn dùng được
  const mine = new Set<string>(Object.values(o.state.entries).flatMap((v) => v.filter((e) => !e.manual).map((e) => e.text)));
  // ---- tự gộp/tách ô: các buổi sân thô LIÊN TỤC của cùng một thầy trong ngày (Sáng+Chiều, Chiều+Tối, cả ba) thì gộp thành một ô; buổi đơn lẻ nằm riêng ở dòng của nó ----
  const PERIODS: Period[] = ['sang', 'chieu', 'toi'];
  const cellAt = (r: number, c: number) => String(o.grid[r]?.[c] ?? '');
  const setCell = (r: number, c: number, v: string) => { if (cellAt(r, c) !== v) { res.edits.push({ row: r, col: c, value: v }); (o.grid[r] ??= [])[c] = v; } };
  const linesOf = (r: number, c: number) => cellAt(r, c).split('\n').filter((l) => l.trim() !== '');
  const periodOfLine = new Map<string, Period>(); for (const v of Object.values(o.state.entries)) for (const e of v) if (!e.manual) periodOfLine.set(e.text, e.period);
  const sameMerge = (a: Merge, b: Merge) => a.r1 === b.r1 && a.r2 === b.r2 && a.c1 === b.c1 && a.c2 === b.c2;
  const layoutPass = () => {
    const groups = new Map<string, { date: string; col: number; wanted: Set<Period> }>();
    for (const key of keys) {
      const [date, period] = key.split('|') as [string, Period], teacher = want.get(key)?.[0]?.teacher ?? o.state.entries[key]?.[0]?.teacher ?? '', col = loc.cols.get(normName(teacher));
      if (col === undefined) continue;
      const g = groups.get(`${date}|${col}`) ?? { date, col, wanted: new Set<Period>() }; if ((want.get(key)?.length ?? 0) > 0) g.wanted.add(period); groups.set(`${date}|${col}`, g);
    }
    for (const { date, col, wanted } of groups.values()) {
      const dr = loc.rows.get(date) ?? {}, rows = PERIODS.map((p) => dr[p]);
      if (rows.some((r) => r === undefined)) continue;
      const [rS, rC, rT] = rows as number[]; if (rC !== rS + 1 || rT !== rC + 1) continue;   // cần đủ 3 dòng Sáng/Chiều/Tối liền nhau
      const lo = rS, hi = rT + 1, rowOfP = (p: Period) => rows[PERIODS.indexOf(p)] as number;
      const touching = o.merges.filter((m) => m.c1 <= col && col < m.c2 && m.r1 < hi && m.r2 > lo);
      if (touching.some((m) => !(m.c1 === col && m.c2 === col + 1 && m.r1 >= lo && m.r2 <= hi))) continue;   // gộp ngang nhiều thầy hoặc lấn ra ngoài 3 dòng: không đụng
      const blocks: Merge[] = []; let run: number[] = [];
      const flush = () => { if (run.length >= 2) blocks.push({ r1: rows[run[0]] as number, c1: col, r2: (rows[run[run.length - 1]] as number) + 1, c2: col + 1 }); run = []; };
      PERIODS.forEach((p, i) => { if (wanted.has(p)) run.push(i); else flush(); }); flush();
      const toDrop = touching.filter((m) => !blocks.some((b) => sameMerge(b, m))), toMake = blocks.filter((b) => !touching.some((m) => sameMerge(b, m)));
      if (!toDrop.length && !toMake.length) continue;
      const touched = new Set<number>(); for (const m of [...toDrop, ...toMake]) for (let r = m.r1; r < m.r2; r++) touched.add(r);
      if (![...touched].every((r) => linesOf(r, col).every((l) => mine.has(l)))) continue;   // có chữ của người khác (NGHỈ, DAT…) trong các ô liên quan: không đổi cấu trúc
      for (const m of toDrop) {   // tách: trả từng dòng về đúng buổi của nó
        const place = new Map<number, string[]>(); for (let r = m.r1; r < m.r2; r++) place.set(r, []);
        for (const l of linesOf(m.r1, col)) { const p = periodOfLine.get(l), r = p ? rowOfP(p) : m.r1; place.get(r >= m.r1 && r < m.r2 ? r : m.r1)!.push(l); }
        o.merges.splice(o.merges.findIndex((x) => sameMerge(x, m)), 1); res.layout.unmerge.push(m);
        for (const [r, ls] of place) setCell(r, col, ls.join('\n'));
      }
      for (const b of toMake) {   // gộp: gom dòng về ô chính, xóa các ô còn lại
        const ls: string[] = []; for (let r = b.r1; r < b.r2; r++) ls.push(...linesOf(r, col));
        setCell(b.r1, col, ls.join('\n')); for (let r = b.r1 + 1; r < b.r2; r++) setCell(r, col, '');
        o.merges.push(b); res.layout.merge.push(b);
      }
    }
  };
  if (o.layout) layoutPass();
  const dayStarts = [...loc.rows.values()].map((v) => Math.min(...(Object.values(v) as number[]))).filter((n) => Number.isFinite(n));
  for (const key of keys) {
    const prev = o.state.entries[key] ?? [], wants = want.get(key) ?? [], [date, period] = key.split('|') as [string, Period];
    const teacher = wants[0]?.teacher ?? prev[0]?.teacher ?? '', label = `${PERIOD_LABEL[period]} ${date.split('-').reverse().join('/')} · ${teacher}`;
    const col = loc.cols.get(normName(teacher)), row = loc.rows.get(date)?.[period];
    if (col === undefined) { res.conflicts.push(`Không thấy cột "${teacher}" trên sheet (${label}).`); continue; }
    if (row === undefined) { res.conflicts.push(`Không thấy dòng ${PERIOD_LABEL[period]} ngày ${date.split('-').reverse().join('/')} trên sheet.`); continue; }
    const m = masterOf(row, col, o.merges);
    if (m.span) {   // ô gộp nhiều dòng: chỉ ghi khi TRỐNG (hoặc chỉ có dòng do hệ thống ghi) và nằm gọn trong ngày này; có chữ khác (NGHỈ, DAT…) thì không đụng
      const own = Math.min(...(Object.values(loc.rows.get(date) ?? {}) as number[])), next = Math.min(Infinity, ...dayStarts.filter((n) => n > own)), mg = o.merges.find((x) => m.r >= x.r1 && m.r < x.r2 && m.c >= x.c1 && m.c < x.c2);
      if (!mg || m.r < own || mg.r2 > next || mg.c2 - mg.c1 > 1) { res.conflicts.push(`Ô ${label} đang gộp nhiều dòng hoặc nhiều ngày: chưa ghi sân thô.`); continue; }
      const foreign = String(o.grid[m.r]?.[m.c] ?? '').split('\n').filter((l) => l.trim() !== '' && !mine.has(l));
      if (foreign.length) { res.conflicts.push(`Ô ${label} đang gộp nhiều dòng và đã có nội dung khác (thầy nghỉ hoặc DAT cả ngày): chưa ghi sân thô.`); continue; }
    }
    const cur = String(o.grid[m.r]?.[m.c] ?? ''), lines = cur === '' ? [] : cur.split('\n'), next: StateEntry[] = [];
    for (const p of prev) {
      const w = wants.find((x) => x.id === p.id);
      if (p.manual) { if (w) next.push(p); continue; }
      if (w && w.text === p.text) {
        if (lines.includes(p.text)) next.push(p);
        else { next.push({ ...p, manual: true }); res.conflicts.push(`Dòng của ${w.text.split(' | ')[2] ?? 'học viên'} (${label}) đã bị sửa tay: giữ nguyên, không ghi đè.`); }
        continue;
      }
      const i = lines.indexOf(p.text);   // đã bỏ hoặc đổi nội dung: chỉ xóa khi còn nguyên văn
      if (i >= 0) { lines.splice(i, 1); res.removed++; } else res.conflicts.push(`Dòng của ${p.text.split(' | ')[2] ?? 'học viên'} (${label}) đã bị sửa tay: không xóa.`);
    }
    for (const w of wants) {
      if (next.some((e) => e.id === w.id)) continue;
      // học viên đã có dòng sân thô trong ô (người sắp lịch tự nhập từ trước): coi như đã có, không thêm dòng trùng và không đụng tới
      const who = normName(w.text.split(' | ')[2] ?? ''), kind = kindOfText(w.text.split(' | ')[1] ?? ''), typed = lines.some((l) => kindOfText(l.split('|')[1] ?? '') === kind && normName(boDiemDen(l.split('|')[2] ?? '')) === who);
      if (typed && !lines.includes(w.text)) { next.push({ id: w.id, text: w.text, teacher: w.teacher, date: w.date, period: w.period, manual: true }); continue; }
      if (!lines.includes(w.text)) { lines.push(w.text); res.written++; }
      mine.add(w.text);
      next.push({ id: w.id, text: w.text, teacher: w.teacher, date: w.date, period: w.period });
    }
    const value = lines.join('\n');
    if (value !== cur) { res.edits.push({ row: m.r, col: m.c, value }); (o.grid[m.r] ??= [])[m.c] = value; }
    if (next.length) res.state.entries[key] = next; else delete res.state.entries[key];
  }
  return res;
}
