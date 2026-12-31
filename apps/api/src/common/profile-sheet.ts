/**
 * Ghi MỘT CHIỀU hệ thống → sheet "DANH SÁCH HỒ SƠ": ngày lý thuyết, sân thô, các phiên DAT, giờ DAT, tab ĐỦ DAT.
 * Nguyên tắc an toàn (n8n và nhân viên cùng dùng sheet): chỉ điền ô TRỐNG; chỉ sửa/xoá ô do chính hệ thống ghi lần trước
 * và chưa ai đổi; chỉ thêm dòng khi bật "Tự thêm dòng"; không đụng cột khác.
 * Dòng nào của ai: xem matchRows (mã HV → SĐT + tên → CCCD → họ tên + năm sinh).
 */
import { normName } from './sheet-plan';
import { addDays } from './time';
import { hvIdOf, parseHvId } from './n8n-api';

export interface ProfileFacts {
  id: number; name: string; phone: string;
  lt: string[]; san: string[];                       // ngày ISO, tăng dần
  ltAt?: string;                                      // thời điểm xếp / xếp lại lịch lý thuyết (data.theory.enrolledAt): đổi thì ghi đè đủ ô LT B1–B6
  dat: { date: string; km: number }[];
  summary: string;                                   // "giờ / giờ đêm / giờ xe số tự động", rỗng nếu chưa chạy DAT
  dob?: string; cccd?: string; khoa?: string;         // thông tin để tự thêm dòng
  addable?: boolean;                                  // được tự thêm dòng (hồ sơ còn hoạt động, có hạng, không phải hồ sơ thử)
  hp?: string[];                                      // các lần đóng học phí, dạng "2tr6 (1/12)"
  status?: string;                                    // "Đang học LT (2/6)"
  hang?: string; mode?: string;                      // "B số sàn"; hình thức lý thuyết "Online" / "Trực tiếp"
  done: { course: string; hang: string; km: number; hours: number; night: number; date: string } | null;   // đủ DAT
}
/** Nhóm cột quản trị được bật / tắt trên CMS. Hai nhóm sau mặc định tắt. */
export const PROFILE_COLUMNS = [
  { key: 'row', label: 'Tự thêm dòng học viên mới (trừ hạng A, A1), ghi MÃ HV và điền SĐT còn trống' },
  { key: 'lt', label: 'Ngày lý thuyết (LT B1–B6)' },
  { key: 'san', label: 'Ngày sân thô (B1–B6)' },
  { key: 'dat', label: 'Các phiên DAT (Km, ngày)' },
  { key: 'gio', label: 'Giờ DAT (tổng / đêm / số tự động)' },
  { key: 'done', label: 'Tab ĐỦ DAT (thêm học viên đã đủ)' },
  { key: 'hp', label: 'Học phí (HP L1–L3)' },
  { key: 'hang', label: 'HẠNG' },
  { key: 'mode', label: 'HÌNH THỨC LT' },
  { key: 'status', label: 'TRẠNG THÁI' },
] as const;
export const DEFAULT_COLUMNS: string[] = ['lt', 'san', 'dat', 'gio', 'done'];
export interface ProfileEdit { row: number; col: number; value: string; old: string; student: string; field: string }
export interface ProfilePlan { edits: ProfileEdit[]; issues: string[]; state: Record<string, string>; matched: number; ids: number[]; rows: Record<number, number>; /** Cột MÃ HV sẽ được tạo ở vị trí này (sheet chưa có cột mã). */ newCol?: number }
export interface ProfileLayout { data: number; name: number; phone: number; code: number; lt: number[]; san: number[]; dat: [number, number][]; hours: number; hang: number; mode: number; status: number; hp: number[]; place: number; treo: number; stt: number; dob: number; cccd: number; course: number }

const MAX_COL = 77;   // BZ, cột cuối hệ thống đọc
const cell = (g: string[][], r: number, c: number) => String(g[r]?.[c] ?? '').trim();
export const phoneKey = (v: string) => { let d = v.replace(/\D/g, ''); if (d.startsWith('84') && d.length >= 11) d = d.slice(2); return d.replace(/^0+/, ''); };
/** Số tiền theo cách ghi trên sheet: 2.600.000 → "2tr6", 15.500.000 → "15tr5", 500.000 → "500k". */
export const money = (n: number) => {
  const tr = Math.floor(n / 1_000_000), rest = Math.round(n % 1_000_000);
  if (tr) return `${tr}tr${rest ? String(rest).padStart(6, '0').replace(/0+$/, '') : ''}`;
  return rest % 1000 === 0 ? `${rest / 1000}k` : String(rest);
};
/**
 * Các lần đóng học phí theo thứ tự, dạng "2tr6 (1/12)". Tổng các lần luôn bằng số "đã thu" của hệ thống:
 * tiền đã đóng từ trước (không có phiếu, không ngày) đứng đầu; phiếu âm (hoàn / điều chỉnh) trừ vào phiếu nó ghi mã,
 * không ghi mã thì trừ từ lần đóng gần nhất ngược về trước.
 */
export function tuitionCells(rows: { code: string; amount: number; date: string; note?: string; original?: string }[], opening?: unknown, legacy?: unknown): string[] {
  const list = rows.map((x, i) => ({ ...x, i })).filter((x) => x.amount > 0).sort((a, b) => a.date.localeCompare(b.date) || a.i - b.i).map((x) => ({ code: x.code, amount: x.amount, date: x.date }));
  const hasOpening = opening !== undefined && opening !== null && opening !== '';
  const before = hasOpening ? Number(opening) || 0 : rows.length ? 0 : Number(legacy) || 0;
  if (before > 0) list.unshift({ code: '', amount: before, date: '' });
  let unlinked = hasOpening && Number(opening) < 0 ? -Number(opening) : 0;
  for (const y of rows.filter((x) => x.amount < 0)) {
    const own = list.find((x) => x.code && (y.original === x.code || (y.note ?? '').includes(x.code)));
    const take = own ? Math.min(own.amount, -y.amount) : 0;
    if (own) own.amount -= take;
    unlinked += -y.amount - take;
  }
  for (let i = list.length - 1; i >= 0 && unlinked > 0; i--) { const take = Math.min(list[i].amount, unlinked); list[i].amount -= take; unlinked -= take; }
  return list.filter((x) => x.amount > 0).map((x) => `${money(x.amount)}${x.date ? ` (${Number(x.date.slice(8, 10))}/${Number(x.date.slice(5, 7))})` : ''}`);
}
/** Trạng thái học: chưa chọn lý thuyết → "Chưa đăng ký LT"; đang học → "Đang học LT (đã học/tổng)"; học đủ → "Đủ LT"; đủ DAT → "Đủ DAT". */
export function statusText(f: { lt: string[]; hasMode: boolean; done: boolean }, today: string): string {
  if (f.done) return 'Đủ DAT';
  if (!f.hasMode && !f.lt.length) return 'Chưa đăng ký LT';
  const total = f.lt.length, learned = f.lt.filter((d) => d <= today).length;
  if (total && learned >= total) return 'Đủ LT';
  return `Đang học LT (${learned}/${total || 6})`;
}
export const dmy = (iso: string) => iso.split('-').reverse().join('/');
export const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
/** Ô ngày trên sheet (d/m hoặc d/m/yyyy) có cùng ngày với ngày ISO không. */
const sameDay = (text: string, iso: string) => {
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text.trim()), [y, mo, d] = iso.split('-').map(Number);
  return !!m && +m[1] === d && +m[2] === mo && (!m[3] || +m[3] === y);
};

/* ---------- Dòng nào của học viên nào ---------- */
export interface Person { id: number; name: string; phone: string; dob?: string; cccd?: string }
export interface RowMatch { rows: Map<number, number>; issues: Map<number, string> }
const cccdKey = (v: string) => { const d = v.replace(/\D/g, '').replace(/^0+/, ''); return d.length >= 9 ? d : ''; };   // sheet hay mất số 0 đầu
/** Ô NĂM SINH ("21/01/2007", "2007") có hợp với ngày sinh trên hệ thống không; null = thiếu một bên. 01/01 coi như chỉ biết năm. */
function sameBirth(text: string, iso = ''): boolean | null {
  const full = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(text.trim()), y = full ? full[3] : /^\d{4}$/.test(text.trim()) ? text.trim() : '';
  if (!y || !iso) return null;
  if (y !== iso.slice(0, 4)) return false;
  const day = full ? `${full[2].padStart(2, '0')}-${full[1].padStart(2, '0')}` : '01-01', mine = iso.slice(5);
  return day === '01-01' || mine === '01-01' || day === mine;
}
/** CCCD hoặc năm sinh trên dòng nói rõ đây là người khác. */
const otherPerson = (row: { cccd: string; dob: string }, p: Person) => { const a = cccdKey(row.cccd), b = cccdKey(p.cccd ?? ''); return (!!a && !!b && a !== b) || sameBirth(row.dob, p.dob) === false; };
const rowOf = (grid: string[][], lay: ProfileLayout, r: number) => { const at = (c: number) => (c >= 0 ? cell(grid, r, c) : ''); return { name: at(lay.name), phone: phoneKey(at(lay.phone)), code: at(lay.code), dob: at(lay.dob), cccd: at(lay.cccd) }; };

/**
 * Khớp dòng với học viên, cách chắc chắn trước: mã HV → SĐT + họ tên → CCCD → họ tên + năm sinh. Mỗi cách chạy hết mọi dòng rồi mới tới cách sau,
 * để dòng chỉ có tên không giành mất học viên của dòng đã có mã. Nhiều người cùng khớp thì không đoán, chỉ báo.
 */
export function matchRows(grid: string[][], lay: ProfileLayout, people: Person[], prev: Record<string, string> = {}): RowMatch {
  const out: RowMatch = { rows: new Map(), issues: new Map() }, used = new Set<number>(), byId = new Map(people.map((p) => [p.id, p])), byName = new Map<string, Person[]>();
  for (const p of people) { const k = normName(p.name); byName.set(k, [...(byName.get(k) ?? []), p]); }
  const left: { r: number; x: ReturnType<typeof rowOf> }[] = [];
  const take = (r: number, p: Person) => { if (used.has(p.id)) out.issues.set(r, 'học viên này đã có ở dòng khác, bỏ qua dòng trùng.'); else { used.add(p.id); out.rows.set(r, p.id); } };
  for (let r = lay.data; r < grid.length; r++) {
    const x = rowOf(grid, lay, r); if (!x.name) continue;
    if (!x.code) { left.push({ r, x }); continue; }
    const p = byId.get(parseHvId(x.code));   // tên khác vẫn nhận khi tên cũ do hệ thống ghi (hồ sơ vừa sửa tên) hoặc cùng CCCD
    if (p && (normName(p.name) === normName(x.name) || prev[`${p.id}|name`] === x.name || (!!cccdKey(x.cccd) && cccdKey(x.cccd) === cccdKey(p.cccd ?? '')))) take(r, p);
    else out.issues.set(r, `Mã HV "${x.code}" không khớp học viên nào cùng tên, bỏ qua.`);
  }
  const step = (find: (x: ReturnType<typeof rowOf>) => Person[], many: string) => {
    for (const { r, x } of left) {
      if (out.rows.has(r) || out.issues.has(r)) continue;
      const found = find(x);
      if (found.length === 1) take(r, found[0]); else if (found.length) out.issues.set(r, `nhiều hồ sơ cùng ${many}, bỏ qua.`);
    }
  };
  const sameName = (x: { name: string }) => byName.get(normName(x.name)) ?? [];
  step((x) => { const a = x.phone ? sameName(x).filter((p) => phoneKey(p.phone) === x.phone) : [], b = a.filter((p) => sameBirth(x.dob, p.dob) !== false && !otherPerson(x, p)); return a.length > 1 && b.length ? b : a; }, 'tên và số điện thoại');
  step((x) => (cccdKey(x.cccd) ? people.filter((p) => cccdKey(p.cccd ?? '') === cccdKey(x.cccd)) : []), 'CCCD');
  // cùng tên + năm sinh nhưng hai SĐT khác nhau: chỉ nhận khi trùng đủ ngày tháng năm sinh
  step((x) => sameName(x).filter((p) => sameBirth(x.dob, p.dob) === true && !otherPerson(x, p) && (!x.phone || !phoneKey(p.phone) || x.phone === phoneKey(p.phone) || sameDay(x.dob, p.dob!))), 'tên và năm sinh');
  for (const { r } of left) if (!out.rows.has(r) && !out.issues.has(r)) out.issues.set(r, 'không khớp học viên nào (theo mã HV, số điện thoại, CCCD, họ tên + năm sinh), bỏ qua.');
  return out;
}

/** Tìm cột theo tiêu đề hai dòng (dòng nhóm gộp ô: LT, SÂN THÔ, DAT, HỆ THỐNG; dòng con: B1…B6, Km, ngày…). Trả chuỗi = lỗi. */
export function profileLayout(grid: string[][]): ProfileLayout | string {
  const top = grid.findIndex((r) => (r ?? []).some((x) => normName(String(x ?? '')) === 'ho ten'));
  if (top < 0 || !grid[top + 1]) return 'Không tìm thấy dòng tiêu đề có cột "HỌ TÊN".';
  const width = Math.max(grid[top].length, grid[top + 1].length), out: ProfileLayout = { data: top + 2, name: -1, phone: -1, code: -1, lt: [], san: [], dat: [], hours: -1, hang: -1, mode: -1, status: -1, hp: [], place: -1, treo: -1, stt: -1, dob: -1, cccd: -1, course: -1 };
  let group = '', km = -1;
  for (let c = 0; c < width; c++) {
    const head = normName(cell(grid, top, c)), sub = normName(cell(grid, top + 1, c));
    if (head) group = head; else if (!sub) group = '';
    if (head === 'ho ten') out.name = c;
    if (head === 'sdt') out.phone = c;
    if (head === 'stt') out.stt = c;
    if (head === 'nam sinh') out.dob = c;
    if (head === 'cccd') out.cccd = c;
    if (head === 'khoa') out.course = c;
    if (head === 'dia diem' || sub === 'dia diem') out.place = c;
    if (group === '120h' && (sub === 'ngay hoc' || sub === 'ngay bat dau')) out.treo = c;
    if (head === 'ma hv' || sub === 'ma hv') out.code = c;
    if (group === 'lt' && /^b[1-6]$/.test(sub)) out.lt.push(c);
    if (group === 'san tho' && /^b[1-6]$/.test(sub)) out.san.push(c);
    if (group === 'dat' && sub === 'km') km = c;
    if (group === 'dat' && sub === 'ngay' && km >= 0) { out.dat.push([km, c]); km = -1; }
    if (sub.startsWith('gio dat')) out.hours = c;
    if (group === 'he thong' && sub === 'hang') out.hang = c;
    if (sub === 'hinh thuc lt') out.mode = c;
    if (group === 'he thong' && sub === 'trang thai') out.status = c;
    if (/^hp l[1-3]$/.test(head)) out.hp.push(c);
  }
  if (out.name < 0 || out.phone < 0 || !out.lt.length || !out.san.length) return 'Tab không đúng mẫu danh sách hồ sơ (cần HỌ TÊN, SĐT, nhóm LT và SÂN THÔ với cột B1…B6).';
  return out;
}

export interface PlanOptions {
  /** false = chưa được phép tạo cột trên sheet này: thiếu cột MÃ HV thì chỉ báo. */
  taoCotMa?: boolean;
  /** Dòng (chỉ số 0) không cập nhật nữa vì lý do đã biết (hồ sơ nay là hạng A, A1): báo lý do này thay cho "không khớp học viên nào". */
  lyDoDong?: Map<number, string>;
}
export function planProfile(grid: string[][], lay: ProfileLayout, students: ProfileFacts[], prev: Record<string, string>, columns: string[] = DEFAULT_COLUMNS, people: Person[] = students, opt: PlanOptions = {}): ProfilePlan {
  const on = new Set(columns);
  const plan: ProfilePlan = { edits: [], issues: [], state: { ...prev }, matched: 0, ids: [], rows: {} };
  const byId = new Map(students.map((s) => [s.id, s])), row = on.has('row');
  // Sheet có nhóm HỆ THỐNG mà chưa có cột mã: tạo cột MÃ HV ngay sau cột cuối cùng đang có chữ, không chen vào giữa nên không lệch cột nào
  if (row && lay.code < 0 && opt.taoCotMa === false) plan.issues.push('Sheet thiếu cột MÃ HV. Hệ thống không tự tạo cột trên sheet này khi chưa được cho phép; vẫn khớp dòng theo SĐT, CCCD, họ tên + năm sinh.');
  else if (row && lay.code < 0 && (grid[lay.data - 2] ?? []).some((x) => normName(String(x ?? '')) === 'he thong')) {
    const c = Math.max(...grid.map((r) => (r ?? []).length));
    if (c > MAX_COL) plan.issues.push('Sheet đã hết chỗ (tới cột BZ) nên chưa tạo được cột MÃ HV.');
    else { lay = { ...lay, code: c }; plan.newCol = c; plan.edits.push({ row: lay.data - 1, col: c, value: 'MÃ HV', old: '', student: 'Tiêu đề', field: 'Cột mới' }); }
  }
  const match = matchRows(grid, lay, people, prev), fresh = new Set<number>();
  if (row) grid = addRows(grid, lay, students, prev, plan, match, people, fresh);
  for (let r = lay.data; r < grid.length; r++) {
    const name = cell(grid, r, lay.name); if (!name) continue;
    const at = `Dòng ${r + 1} (${name})`, st = byId.get(match.rows.get(r) ?? 0);
    if (!st) { plan.issues.push(`${at}: ${opt.lyDoDong?.get(r) ?? match.issues.get(r) ?? 'không khớp học viên nào, bỏ qua.'}`); continue; }
    plan.matched++; plan.ids.push(st.id); plan.rows[st.id] = r;
    const own = (key: string, c: number) => prev[`${st!.id}|${key}`] !== undefined && cell(grid, r, c) === prev[`${st!.id}|${key}`];
    const free = (key: string, c: number) => cell(grid, r, c) === '' || own(key, c);
    const put = (key: string, c: number, value: string, field: string, force = false) => {
      const cur = cell(grid, r, c), k = `${st!.id}|${key}`;
      if (!force && !free(key, c)) { delete plan.state[k]; return; }
      if (cur !== value) plan.edits.push({ row: r, col: c, value, old: cur, student: st!.name, field });
      if (value) plan.state[k] = value; else delete plan.state[k];
    };
    if (row && !fresh.has(r)) {
      if (lay.code >= 0 && !cell(grid, r, lay.code)) put('ma', lay.code, hvIdOf(st.id), 'Mã HV');
      if (st.phone && free('sdt', lay.phone)) put('sdt', lay.phone, st.phone, 'SĐT');   // chỉ điền ô trống / ô do hệ thống ghi; không bao giờ xoá SĐT
      if (own('name', lay.name) && st.name !== name) put('name', lay.name, st.name, 'Họ tên');   // dòng hệ thống tự thêm, hồ sơ vừa sửa tên
    }
    for (const [prefix, label, cols, dates] of [['lt', 'LT', lay.lt, st.lt], ['san', 'Sân thô', lay.san, st.san]] as const) {
      if (!on.has(prefix)) continue;
      // Lịch lý thuyết vừa được xếp / xếp lại (mốc enrolledAt khác lần ghi trước): ghi đè đủ các ô B1–B6 theo đúng các buổi trên hệ thống, không giữ giá trị cũ (kể cả ô nhân viên đã gõ tay)
      const force = prefix === 'lt' && !!st.ltAt && prev[`${st.id}|ltAt`] !== undefined && prev[`${st.id}|ltAt`] !== st.ltAt;   // lần ghi đầu tiên chỉ ghi nhớ mốc, không ghi đè ô đã có
      if (prefix === 'lt') { if (st.ltAt) plan.state[`${st.id}|ltAt`] = st.ltAt; else delete plan.state[`${st.id}|ltAt`]; }
      if (force) { cols.forEach((c, i) => put(`lt${i}`, c, dates[i] ? dmy(dates[i]) : '', `${label} B${i + 1}`, true)); if (dates.length > cols.length) plan.issues.push(`${at}: còn ${dates.length - cols.length} buổi ${label} không đủ ô để ghi.`); continue; }
      const fixed = cols.filter((c, i) => !free(`${prefix}${i}`, c)).map((c) => cell(grid, r, c));
      for (const f of fixed) if (/^\d{1,2}\/\d{1,2}/.test(f) && !dates.some((d) => sameDay(f, d))) plan.issues.push(`${at}: ${label} trên sheet ghi ${f} nhưng hệ thống không có buổi ngày này (giữ nguyên).`);
      const rest = dates.filter((d) => !fixed.some((f) => sameDay(f, d)));
      let n = 0;
      cols.forEach((c, i) => { if (free(`${prefix}${i}`, c)) { put(`${prefix}${i}`, c, rest[n] ? dmy(rest[n]) : '', `${label} B${i + 1}`); n++; } else delete plan.state[`${st!.id}|${prefix}${i}`]; });
      if (rest.length > n) plan.issues.push(`${at}: còn ${rest.length - n} buổi ${label} không đủ ô để ghi.`);
    }
    const pairFree = ([k, d]: [number, number], i: number) => free(`km${i}`, k) && free(`ngay${i}`, d);
    const fixedDat = lay.dat.filter((p, i) => !pairFree(p, i)).map(([, d]) => cell(grid, r, d));
    const restDat = st.dat.filter((x) => !fixedDat.some((f) => sameDay(f, x.date)));
    let n = 0;
    if (on.has('dat')) lay.dat.forEach((p, i) => {
      if (!pairFree(p, i)) return;
      const x = restDat[n++];
      put(`km${i}`, p[0], x ? num(x.km) : '', `DAT ${i + 1} km`); put(`ngay${i}`, p[1], x ? dmy(x.date) : '', `DAT ${i + 1} ngày`);
    });
    if (on.has('dat') && lay.dat.length && restDat.length > n) plan.issues.push(`${at}: còn ${restDat.length - n} phiên DAT không đủ ô để ghi.`);
    if (on.has('hp')) lay.hp.forEach((c, i) => {
      const value = st!.hp?.[i] ?? '', cur = cell(grid, r, c);
      if (value && cur && cur !== value && !free(`hp${i}`, c)) plan.issues.push(`${at}: HP L${i + 1} trên sheet ghi "${cur}" còn hệ thống là "${value}" (giữ nguyên).`);
      put(`hp${i}`, c, value, `HP L${i + 1}`);
    });
    if (on.has('hp') && lay.hp.length && (st.hp?.length ?? 0) > lay.hp.length) plan.issues.push(`${at}: còn ${st.hp!.length - lay.hp.length} lần đóng học phí không đủ ô để ghi.`);
    if (on.has('gio') && lay.hours >= 0) put('gio', lay.hours, st.summary, 'Giờ DAT');
    if (on.has('hang') && lay.hang >= 0) put('hang', lay.hang, st.hang ?? '', 'Hạng');
    if (on.has('status') && lay.status >= 0) put('status', lay.status, st.status ?? '', 'Trạng thái');
    if (on.has('mode') && lay.mode >= 0) put('mode', lay.mode, st.mode ?? '', 'Hình thức LT');
  }
  return plan;
}

/** Thêm dòng (dưới dòng cuối có tên) cho học viên được thêm mà không dòng nào khớp; không tạo dòng đôi, không thêm lại dòng đã bị xoá. Không cần SĐT. */
function addRows(grid: string[][], lay: ProfileLayout, students: ProfileFacts[], prev: Record<string, string>, plan: ProfilePlan, match: RowMatch, people: Person[], fresh: Set<number>): string[][] {
  const out = grid.map((r) => [...(r ?? [])]), have = new Set(match.rows.values()), codes = new Set<number>(), loose: ReturnType<typeof rowOf>[] = [];   // loose: dòng chưa biết của ai
  let last = lay.data - 1, stt = 0;
  for (let r = lay.data; r < grid.length; r++) {
    const x = rowOf(grid, lay, r);
    if (lay.stt >= 0) stt = Math.max(stt, Number(cell(grid, r, lay.stt)) || 0);
    if (!x.name && !x.phone) continue;
    last = r; if (x.code) codes.add(parseHvId(x.code)); if (!match.rows.has(r)) loose.push(x);
  }
  let added = 0;
  for (const s of [...students].sort((a, b) => a.id - b.id)) {
    if (!s.addable || have.has(s.id) || codes.has(s.id)) continue;
    if (prev[`${s.id}|row`]) continue;                     // đã thêm trước đây, người dùng xoá / sửa: tôn trọng
    const name = normName(s.name), phone = phoneKey(s.phone), id = cccdKey(s.cccd ?? '');
    const twin = people.some((p) => p.id !== s.id && normName(p.name) === name && phoneKey(p.phone) === phone && !otherPerson({ cccd: p.cccd ?? '', dob: p.dob ? dmy(p.dob) : '' }, s));
    if (twin) { const msg = `${s.name}: có nhiều hồ sơ cùng tên ${phone ? 'và số điện thoại' : 'và đều chưa có số điện thoại'}, không tự thêm (gộp hồ sơ trùng trước).`; if (!plan.issues.includes(msg)) plan.issues.push(msg); continue; }
    const near = loose.find((x) => (normName(x.name) === name && !otherPerson(x, s)) || (!!phone && x.phone === phone) || (!!id && cccdKey(x.cccd) === id));
    if (near) { plan.issues.push(`${s.name}: sheet đã có dòng trùng ${normName(near.name) === name ? 'tên' : phone && near.phone === phone ? 'số điện thoại' : 'CCCD'}, không tự thêm (kiểm tra lại họ tên, năm sinh, SĐT, CCCD).`); continue; }
    if (added >= 100) { plan.issues.push('Còn học viên chưa thêm: mỗi lượt thêm tối đa 100 dòng.'); break; }
    const row = ++last; out[row] ??= [];
    const put = (col: number, value: string, field: string) => { if (col >= 0 && value) { plan.edits.push({ row, col, value, old: '', student: s.name, field: `Dòng mới · ${field}` }); out[row][col] = value; } };
    put(lay.stt, String(++stt), 'STT'); put(lay.name, s.name, 'Họ tên'); put(lay.phone, s.phone, 'SĐT');
    put(lay.dob, s.dob ? dmy(s.dob) : '', 'Năm sinh'); put(lay.cccd, s.cccd ?? '', 'CCCD'); put(lay.course, s.khoa ?? '', 'Khóa'); put(lay.code, hvIdOf(s.id), 'Mã HV');
    match.rows.set(row, s.id); fresh.add(row); added++;
    plan.state[`${s.id}|row`] = '1'; plan.state[`${s.id}|name`] = s.name;
    if (s.phone) plan.state[`${s.id}|sdt`] = s.phone;
    if (lay.code >= 0) plan.state[`${s.id}|ma`] = hvIdOf(s.id);
  }
  for (let r = 0; r < out.length; r++) out[r] ??= [];
  return out;
}

/** Tab ĐỦ DAT: chỉ THÊM dòng cho học viên đã đủ DAT và chưa có trên tab (so tên + số điện thoại); không sửa dòng cũ. */
export function planDone(grid: string[][], students: ProfileFacts[]): { edits: ProfileEdit[]; issue: string } {
  const top = grid.findIndex((r) => (r ?? []).some((x) => normName(String(x ?? '')) === 'ho ten'));
  if (top < 0) return { edits: [], issue: 'Tab ĐỦ DAT không có dòng tiêu đề "HỌ TÊN", không ghi.' };
  const col = (h: string) => grid[top].findIndex((x) => normName(String(x ?? '')) === h);
  const c = { stt: col('stt'), name: col('ho ten'), phone: col('sdt'), course: col('khoa'), hang: col('hang'), km: col('km'), hours: col('gio'), night: col('gio dem'), date: col('ngay du') };
  if (c.name < 0 || c.phone < 0) return { edits: [], issue: 'Tab ĐỦ DAT thiếu cột HỌ TÊN hoặc SĐT, không ghi.' };
  const have = new Set<string>(); let last = top, stt = 0;
  for (let r = top + 1; r < grid.length; r++) {
    if ((grid[r] ?? []).every((x) => !String(x ?? '').trim())) continue;
    last = r; have.add(`${phoneKey(cell(grid, r, c.phone))}|${normName(cell(grid, r, c.name))}`);
    if (c.stt >= 0) stt = Math.max(stt, Number(cell(grid, r, c.stt)) || 0);
  }
  const edits: ProfileEdit[] = [];
  for (const s of students) {
    if (!s.done || have.has(`${phoneKey(s.phone)}|${normName(s.name)}`) || have.has(`|${normName(s.name)}`)) continue;   // dòng thêm lúc chưa có SĐT vẫn là người này
    const row = ++last, d = s.done;
    const put = (i: number, value: string, field: string) => { if (i >= 0 && value) edits.push({ row, col: i, value, old: '', student: s.name, field: `ĐỦ DAT · ${field}` }); };
    put(c.stt, String(++stt), 'STT'); put(c.name, s.name, 'Họ tên'); put(c.phone, s.phone, 'SĐT'); put(c.course, d.course, 'Khóa'); put(c.hang, d.hang, 'Hạng');
    put(c.km, num(d.km), 'Km'); put(c.hours, num(d.hours), 'Giờ'); put(c.night, num(d.night), 'Giờ đêm'); put(c.date, d.date ? dmy(d.date) : '', 'Ngày đủ');
  }
  return { edits, issue: '' };
}

/* ---------- So sánh chiều ngược: sheet hồ sơ → hệ thống (chỉ đọc, nhân viên bấm cập nhật từng dòng) ---------- */
export interface CompareFacts { id: number; name: string; phone: string; province: string; treoStart: string; mode: 'online' | 'offline' | ''; dob?: string; cccd?: string }
export type DiffField = 'dia_diem' | 'sdt' | 'treo_gio' | 'hinh_thuc';
export interface SheetDiff { row: number; hvId: number; ten: string; truong: DiffField; sheet: string; heThong: string; apDung: boolean; giaTri: string }
const DIFF_LABEL: Record<DiffField, string> = { dia_diem: 'Nơi đăng ký', sdt: 'Số điện thoại', treo_gio: 'Ngày bắt đầu học treo giờ', hinh_thuc: 'Hình thức lý thuyết' };
export const diffLabel = (f: DiffField) => DIFF_LABEL[f];
/** "24/12", "24/12/2026" → "2026-12-24" (không năm: lấy năm của `today`, lùi một năm nếu ngày rơi quá xa trong tương lai); không hợp lệ → "". */
export function sheetDay(text: string, today: string): string {
  const m = /^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?$/.exec(String(text ?? '').trim()); if (!m) return '';
  const d = +m[1], mo = +m[2]; let y = m[3] ? +m[3] : +today.slice(0, 4); if (y < 100) y += 2000;
  let iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (Number.isNaN(Date.parse(iso + 'T00:00:00Z')) || new Date(iso + 'T00:00:00Z').getUTCDate() !== d) return '';
  if (!m[3] && iso > addDays(today, 60)) iso = `${y - 1}${iso.slice(4)}`;
  return iso;
}
const modeOfText = (t: string): 'online' | 'offline' | '' => { const n = normName(t); return /^online/.test(n) ? 'online' : /^truc tiep/.test(n) ? 'offline' : ''; };
/** Màu nền một ô (0–1); null = không đọc được hoặc ô không có định dạng. */
export type MauO = { r: number; g: number; b: number } | null;
/** Nhân viên đánh dấu hình thức bằng màu nền ô LT B1: xanh dương (không có đỏ) = Online, trắng = Trực tiếp; màu khác không kết luận. */
export function hinhThucTheoMau(m: MauO | undefined): 'online' | 'offline' | '' {
  if (!m) return '';
  if (m.r <= 0.35 && m.b >= 0.6 && m.b - m.r >= 0.4) return 'online';
  return m.r >= 0.97 && m.g >= 0.97 && m.b >= 0.97 ? 'offline' : '';
}
/** `mau`: màu nền cột LT B1 theo chỉ số dòng của `grid` (bỏ trống = không đọc được màu). Có chữ ở cột HÌNH THỨC LT thì theo chữ, không có mới xét màu. */
export function compareProfile(grid: string[][], lay: ProfileLayout, students: CompareFacts[], today: string, mau?: MauO[]): { diffs: SheetDiff[]; issues: string[]; matched: number } {
  const byId = new Map(students.map((s) => [s.id, s])), byKey = new Map<string, CompareFacts[]>();
  for (const s of students) { const k = `${phoneKey(s.phone)}|${normName(s.name)}`; byKey.set(k, [...(byKey.get(k) ?? []), s]); }
  const out = { diffs: [] as SheetDiff[], issues: [] as string[], matched: 0 }, used = new Set<number>(), match = matchRows(grid, lay, students);
  for (let r = lay.data; r < grid.length; r++) {
    const name = cell(grid, r, lay.name); if (!name) continue;
    const at = `Dòng ${r + 1} (${name})`, code = lay.code >= 0 ? cell(grid, r, lay.code) : '', phoneCell = cell(grid, r, lay.phone);
    let st: CompareFacts | undefined;
    if (code) st = byId.get(parseHvId(code));
    else { const found = phoneKey(phoneCell) ? byKey.get(`${phoneKey(phoneCell)}|${normName(name)}`) ?? [] : []; if (found.length === 1) st = found[0]; }
    st ??= byId.get(match.rows.get(r) ?? 0);   // chưa có SĐT: theo CCCD, họ tên + năm sinh
    if (!st) { out.issues.push(`${at}: không khớp đúng một hồ sơ (theo mã, tên + số điện thoại, CCCD hoặc tên + năm sinh), bỏ qua.`); continue; }
    if (used.has(st.id)) continue;
    used.add(st.id); out.matched++;
    const push = (truong: DiffField, sheet: string, heThong: string, apDung: boolean, giaTri = sheet) => out.diffs.push({ row: r + 1, hvId: st!.id, ten: st!.name, truong, sheet, heThong, apDung, giaTri });
    if (phoneCell && phoneKey(phoneCell) && phoneKey(phoneCell) !== phoneKey(st.phone)) push('sdt', phoneCell, st.phone, true);
    if (lay.place >= 0) { const v = cell(grid, r, lay.place); if (v && normName(v) !== normName(st.province)) push('dia_diem', v, st.province, true); }
    if (lay.treo >= 0) { const v = cell(grid, r, lay.treo); if (v) { const iso = sheetDay(v, today); if (!iso) out.issues.push(`${at}: ngày học treo giờ "${v}" không đọc được.`); else if (iso !== st.treoStart) push('treo_gio', v, st.treoStart ? dmy(st.treoStart) : '', true, iso); } }
    const chu = lay.mode >= 0 ? cell(grid, r, lay.mode) : '', ngayB1 = lay.lt.length ? cell(grid, r, lay.lt[0]) : '';
    const theoMau = chu ? '' : hinhThucTheoMau(mau?.[r]), m = chu ? modeOfText(chu) : theoMau === 'offline' && !ngayB1 ? '' : theoMau;   // ô trắng chưa có ngày: chưa ghi gì, không phải "Trực tiếp"
    if (m && m !== st.mode) push('hinh_thuc', chu || `${m === 'online' ? 'Online' : 'Trực tiếp'} (theo màu ô LT B1)`, st.mode === 'online' ? 'Online' : st.mode === 'offline' ? 'Trực tiếp' : '', false);
    else if (!chu && !m && ngayB1) out.issues.push(`${at}: Chưa ghi hình thức (sheet chỉ tô màu).`);
  }
  return out;
}
