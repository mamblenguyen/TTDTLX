/**
 * Ghi MỘT CHIỀU hệ thống → sheet "DANH SÁCH HỒ SƠ": ngày lý thuyết, sân thô, các phiên DAT, giờ DAT, tab ĐỦ DAT.
 * Nguyên tắc an toàn (n8n và nhân viên cùng dùng sheet): chỉ điền ô TRỐNG; chỉ sửa/xoá ô do chính hệ thống ghi lần trước
 * và chưa ai đổi; không thêm học viên vào tab danh sách; không đụng cột khác.
 */
import { normName } from './sheet-plan';
import { addDays } from './time';
import { parseHvId } from './n8n-api';

export interface ProfileFacts {
  id: number; name: string; phone: string;
  lt: string[]; san: string[];                       // ngày ISO, tăng dần
  ltAt?: string;                                      // thời điểm xếp / xếp lại lịch lý thuyết (data.theory.enrolledAt): đổi thì ghi đè đủ ô LT B1–B6
  dat: { date: string; km: number }[];
  summary: string;                                   // "giờ / giờ đêm / giờ xe số tự động", rỗng nếu chưa chạy DAT
  dob?: string; cccd?: string; khoa?: string;         // thông tin để tự thêm dòng
  addable?: boolean;                                  // đang học, đã có buổi học hoặc đã đóng tiền
  hp?: string[];                                      // các lần đóng học phí, dạng "2tr6 (1/12)"
  status?: string;                                    // "Đang học LT (2/6)"
  hang?: string; mode?: string;                      // "B số sàn"; hình thức lý thuyết "Online" / "Trực tiếp"
  done: { course: string; hang: string; km: number; hours: number; night: number; date: string } | null;   // đủ DAT
}
/** Nhóm cột quản trị được bật / tắt trên CMS. Hai nhóm sau mặc định tắt. */
export const PROFILE_COLUMNS = [
  { key: 'row', label: 'Tự thêm dòng học viên đang học đã có lịch hoặc đã đóng tiền' },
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
export interface ProfilePlan { edits: ProfileEdit[]; issues: string[]; state: Record<string, string>; matched: number; ids: number[]; rows: Record<number, number> }
export interface ProfileLayout { data: number; name: number; phone: number; code: number; lt: number[]; san: number[]; dat: [number, number][]; hours: number; hang: number; mode: number; status: number; hp: number[]; place: number; treo: number; stt: number; dob: number; cccd: number; course: number }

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

export function planProfile(grid: string[][], lay: ProfileLayout, students: ProfileFacts[], prev: Record<string, string>, columns: string[] = DEFAULT_COLUMNS): ProfilePlan {
  const on = new Set(columns);
  const plan: ProfilePlan = { edits: [], issues: [], state: { ...prev }, matched: 0, ids: [], rows: {} };
  const byId = new Map(students.map((s) => [s.id, s])), byKey = new Map<string, ProfileFacts[]>();
  for (const s of students) { const k = `${phoneKey(s.phone)}|${normName(s.name)}`; byKey.set(k, [...(byKey.get(k) ?? []), s]); }
  const used = new Set<number>();
  if (on.has('row')) grid = addRows(grid, lay, students, prev, plan);
  for (let r = lay.data; r < grid.length; r++) {
    const name = cell(grid, r, lay.name); if (!name) continue;
    const at = `Dòng ${r + 1} (${name})`, code = lay.code >= 0 ? cell(grid, r, lay.code) : '', phone = phoneKey(cell(grid, r, lay.phone));
    let st: ProfileFacts | undefined;
    if (code) { st = byId.get(parseHvId(code)); if (!st || normName(st.name) !== normName(name)) { plan.issues.push(`${at}: Mã HV "${code}" không khớp học viên nào cùng tên, bỏ qua.`); continue; } }
    else {
      const found = phone ? byKey.get(`${phone}|${normName(name)}`) ?? [] : [];
      if (found.length !== 1) { plan.issues.push(`${at}: ${found.length ? 'nhiều hồ sơ cùng tên và số điện thoại' : 'không có học viên cùng tên và số điện thoại'}, bỏ qua.`); continue; }
      st = found[0];
    }
    if (used.has(st.id)) { plan.issues.push(`${at}: học viên này đã có ở dòng trên, bỏ qua dòng trùng.`); continue; }
    used.add(st.id); plan.matched++; plan.ids.push(st.id); plan.rows[st.id] = r;
    const own = (key: string, c: number) => prev[`${st!.id}|${key}`] !== undefined && cell(grid, r, c) === prev[`${st!.id}|${key}`];
    const free = (key: string, c: number) => cell(grid, r, c) === '' || own(key, c);
    const put = (key: string, c: number, value: string, field: string, force = false) => {
      const cur = cell(grid, r, c), k = `${st!.id}|${key}`;
      if (!force && !free(key, c)) { delete plan.state[k]; return; }
      if (cur !== value) plan.edits.push({ row: r, col: c, value, old: cur, student: st!.name, field });
      if (value) plan.state[k] = value; else delete plan.state[k];
    };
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

/** Thêm dòng (dưới dòng cuối có tên) cho học viên đủ điều kiện mà sheet chưa có; không tạo dòng đôi, không thêm lại dòng đã bị xoá. */
function addRows(grid: string[][], lay: ProfileLayout, students: ProfileFacts[], prev: Record<string, string>, plan: ProfilePlan): string[][] {
  const names = new Set<string>(), phones = new Set<string>(), codes = new Set<number>(), out = grid.map((r) => [...(r ?? [])]);
  let last = lay.data - 1, stt = 0;
  for (let r = lay.data; r < grid.length; r++) {
    const name = cell(grid, r, lay.name), phone = phoneKey(cell(grid, r, lay.phone));
    if (lay.stt >= 0) stt = Math.max(stt, Number(cell(grid, r, lay.stt)) || 0);
    if (!name && !phone) continue;
    last = r; names.add(normName(name)); if (phone) phones.add(phone);
    if (lay.code >= 0) codes.add(parseHvId(cell(grid, r, lay.code)));
  }
  let added = 0;
  const key = (s: ProfileFacts) => `${phoneKey(s.phone)}|${normName(s.name)}`, count = new Map<string, number>();
  for (const s of students) count.set(key(s), (count.get(key(s)) ?? 0) + 1);
  for (const s of [...students].sort((a, b) => a.id - b.id)) {
    if (!s.addable || codes.has(s.id)) continue;
    const name = normName(s.name), phone = phoneKey(s.phone);
    if (names.has(name) && phones.has(phone)) continue;   // đã có trên sheet (khớp ở bước sau)
    if (prev[`${s.id}|row`]) continue;                     // đã thêm trước đây, người dùng xoá / sửa: tôn trọng
    if ((count.get(key(s)) ?? 0) > 1) { const msg = `${s.name}: có nhiều hồ sơ cùng tên và số điện thoại, không tự thêm (gộp hồ sơ trùng trước).`; if (!plan.issues.includes(msg)) plan.issues.push(msg); continue; }
    if (!phone) { plan.issues.push(`${s.name}: chưa có số điện thoại nên không tự thêm vào sheet.`); continue; }
    if (names.has(name) || phones.has(phone)) { plan.issues.push(`${s.name}: sheet đã có dòng trùng ${names.has(name) ? 'tên' : 'số điện thoại'}, không tự thêm (kiểm tra lại họ tên và SĐT).`); continue; }
    if (added >= 100) { plan.issues.push('Còn học viên chưa thêm: mỗi lượt thêm tối đa 100 dòng.'); break; }
    const row = ++last; out[row] ??= [];
    const put = (col: number, value: string, field: string) => { if (col >= 0 && value) { plan.edits.push({ row, col, value, old: '', student: s.name, field: `Dòng mới · ${field}` }); out[row][col] = value; } };
    put(lay.stt, String(++stt), 'STT'); put(lay.name, s.name, 'Họ tên'); put(lay.phone, s.phone, 'SĐT');
    put(lay.dob, s.dob ? dmy(s.dob) : '', 'Năm sinh'); put(lay.cccd, s.cccd ?? '', 'CCCD'); put(lay.course, s.khoa ?? '', 'Khóa');
    names.add(name); phones.add(phone); plan.state[`${s.id}|row`] = '1'; added++;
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
    if (!s.done || have.has(`${phoneKey(s.phone)}|${normName(s.name)}`)) continue;
    const row = ++last, d = s.done;
    const put = (i: number, value: string, field: string) => { if (i >= 0 && value) edits.push({ row, col: i, value, old: '', student: s.name, field: `ĐỦ DAT · ${field}` }); };
    put(c.stt, String(++stt), 'STT'); put(c.name, s.name, 'Họ tên'); put(c.phone, s.phone, 'SĐT'); put(c.course, d.course, 'Khóa'); put(c.hang, d.hang, 'Hạng');
    put(c.km, num(d.km), 'Km'); put(c.hours, num(d.hours), 'Giờ'); put(c.night, num(d.night), 'Giờ đêm'); put(c.date, d.date ? dmy(d.date) : '', 'Ngày đủ');
  }
  return { edits, issue: '' };
}

/* ---------- So sánh chiều ngược: sheet hồ sơ → hệ thống (chỉ đọc, nhân viên bấm cập nhật từng dòng) ---------- */
export interface CompareFacts { id: number; name: string; phone: string; province: string; treoStart: string; mode: 'online' | 'offline' | '' }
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
  const out = { diffs: [] as SheetDiff[], issues: [] as string[], matched: 0 }, used = new Set<number>();
  for (let r = lay.data; r < grid.length; r++) {
    const name = cell(grid, r, lay.name); if (!name) continue;
    const at = `Dòng ${r + 1} (${name})`, code = lay.code >= 0 ? cell(grid, r, lay.code) : '', phoneCell = cell(grid, r, lay.phone);
    let st: CompareFacts | undefined;
    if (code) st = byId.get(parseHvId(code));
    else { const found = phoneKey(phoneCell) ? byKey.get(`${phoneKey(phoneCell)}|${normName(name)}`) ?? [] : []; if (found.length === 1) st = found[0]; }
    if (!st) { out.issues.push(`${at}: không khớp đúng một hồ sơ (theo mã hoặc tên + số điện thoại), bỏ qua.`); continue; }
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
