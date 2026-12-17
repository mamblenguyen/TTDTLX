/**
 * "Xếp trọn gói": đề xuất cả gói buổi thực hành (sân thô, sa hình, đường trường) cho nhiều học viên cùng lúc.
 * Hàm thuần, không đụng CSDL. Chỉ ĐỀ XUẤT: khi lưu, từng buổi vẫn được kiểm tra lại đầy đủ quy tắc (thầy, xe, trùng lịch…).
 */
import { RowSession, SlotLite, StudentCtx, TeacherLite, VehicleLite, sessionConflicts, teacherIssues, vehicleErrors } from './rules';
import { Gear, gearOk, isAutomatic } from './auto-limits';
import { Need, SAN_THO, Suggestion, groupMax, isGroupCategory, startTimesFor, suggestSlots } from './practice';

export type PlanCategory = 'san_tho' | 'sa_hinh' | 'duong_truong' | 'thi_thu';
export const PLAN_ORDER: PlanCategory[] = ['san_tho', 'sa_hinh', 'duong_truong', 'thi_thu'];
/** Quãng đường trung bình mỗi giờ chạy đường trường, dùng để ước lượng số buổi khi chỉ còn thiếu km. */
export const DAT_KM_PER_HOUR = 40;
export const PLAN_MAX_STUDENTS = 60;

export interface PlanStudent {
  id: number; name: string; classId: number; classHang: string | null; joinedAt?: string | null;
  needs: Need[]; sanThoRemaining: number;                 // số buổi sân thô nên xếp thêm (0 = không học sân thô)
  teachers: (TeacherLite & { name: string })[];            // thầy của lớp (ưu tiên) hoặc mọi thầy thực hành
  preferAuto: boolean;
  /** Loại số đăng ký học: xe phải hợp loại số (số sàn chỉ đi xe tự động ở buổi DAT khi còn thiếu giờ tự động). */
  gear?: Gear;
  /** Học viên ở tỉnh (cần rước): sân thô ưu tiên xếp vào ngày đã có buổi DAT để ghép rước. */
  needsRide?: boolean;
}
export interface PlanGroup { category?: PlanCategory; id: number; date: string; start: string; end: string; teacherId: number; teacherName: string; vehicleId: number; plate: string; members: number[] }
export interface PlanInput {
  students: PlanStudent[];
  days: string[];                                          // các ngày xét, theo thứ tự
  durations: Record<PlanCategory, number>;                 // phút
  sanThoMax: number;
  vehicles: (VehicleLite & { id: number; auto: boolean })[];
  rowsByDay: Record<string, RowSession[]>;
  slotsByTeacherDay: Record<string, SlotLite[]>;
  groups: PlanGroup[];                                     // buổi sân thô đã có (chưa điểm danh) để ghép thêm
  /** Người sắp lịch tự quyết số buổi: tối đa bao nhiêu buổi cho từng học viên và hạng mục (không có = theo phần còn thiếu). */
  caps?: Record<number, Partial<Record<PlanCategory, number>>>;
  /** Chỉ xếp các hạng mục này (ví dụ chỉ sân thô). */
  only?: PlanCategory[];
  /** "Lịch chung": người sắp lịch chọn một thầy và/hoặc một giờ bắt đầu cho cả nhóm; hệ thống chỉ xếp theo lựa chọn đó. */
  teacherId?: number;
  startTime?: string;
}
export interface PlanItem {
  key: string; studentId: number; category: PlanCategory;
  date: string; start: string; end: string; teacherId: number; teacherName: string; vehicleId: number; plate: string; night: boolean;
  joinSessionId?: number;     // ghép vào buổi sân thô đã có trong CSDL
  group?: string;             // khóa buổi sân thô mới trong gói: người đầu tạo buổi, người sau ghép vào
  seats?: number;             // số học viên của buổi sân thô sau khi ghép
}
export interface PlanShortfall { studentId: number; category: PlanCategory; missing: number }
export interface PlanResult { items: PlanItem[]; shortfalls: PlanShortfall[] }

const addDay = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** Số buổi cần xếp cho từng hạng mục của một học viên. */
export function sessionsToPlan(s: PlanStudent, durations: Record<PlanCategory, number>): { san_tho: number; sa_hinh: number; duong_truong: number; thi_thu: number; nightSessions: number } {
  const sa = s.needs.find((n) => n.loai === 'sa_hinh'), dat = s.needs.find((n) => n.loai === 'duong_truong'), night = s.needs.find((n) => n.loai === 'ban_dem');
  const dh = durations.duong_truong / 60;
  const byHours = dat ? Math.ceil((dat.hours - 1e-9) / dh) : 0, byKm = dat ? Math.ceil((dat.km - 1e-9) / (DAT_KM_PER_HOUR * dh)) : 0;
  const nightSessions = night ? Math.ceil((night.hours - 1e-9) / dh) : 0;
  // Còn thiếu giờ chạy đêm mà không còn thiếu DAT: vẫn cần các buổi chạy đường trường buổi tối để đủ giờ.
  const datCount = Math.max(byHours, byKm, nightSessions);
  // Thi thử thực hành (hạng A/A1): học chung một buổi; chỉ xếp khi không còn sa hình/đường trường phải học trước.
  const thi = s.needs.find((n) => n.loai === 'thi_thu');
  return { san_tho: Math.max(0, s.sanThoRemaining), sa_hinh: sa ? Math.max(0, sa.sessions) : 0, duong_truong: datCount, thi_thu: thi && !sa && !dat ? Math.max(0, Math.ceil(thi.sessions - 1e-9)) : 0, nightSessions };
}

export function planPackage(i: PlanInput): PlanResult {
  const items: PlanItem[] = [], shortfalls: PlanShortfall[] = [];
  // bản sao để thêm buổi ảo mà không đổi dữ liệu gốc
  const rowsByDay: Record<string, RowSession[]> = {};
  for (const d of i.days) rowsByDay[d] = (i.rowsByDay[d] ?? []).map((r) => ({ ...r, participants: [...r.participants], guests: [...r.guests], excluded: [...r.excluded], attended: [...r.attended] }));
  const rowOf = (date: string, id: number) => rowsByDay[date]?.find((r) => r.id === id);
  let virtual = 0;
  const studentDays = new Map<number, Set<string>>();
  const cursor = new Map<string, string>();                 // `${studentId}|${category}` → ngày sớm nhất được xếp tiếp
  const busyDay = (id: number, d: string) => studentDays.get(id)?.has(d) ?? false;
  const hasDat = (d: string) => (rowsByDay[d] ?? []).some((r) => r.dat && r.teacherId && r.vehicleId);
  const mark = (id: number, d: string) => { if (!studentDays.has(id)) studentDays.set(id, new Set()); studentDays.get(id)!.add(d); };
  const ctx = (s: PlanStudent): StudentCtx => ({ id: s.id, name: s.name, classId: s.classId, joinedAt: s.joinedAt ?? null });
  const left = new Map<string, number>();                    // số buổi chưa xếp được
  const groups: (PlanGroup & { virtual?: string; rowId: number })[] = i.groups.map((g) => ({ ...g, members: [...g.members], rowId: g.id }));
  const want = new Map<string, { s: PlanStudent; n: number }>();
  const need = new Map<number, ReturnType<typeof sessionsToPlan>>();
  for (const s of i.students) {
    const n = sessionsToPlan(s, i.durations), cap = i.caps?.[s.id];
    for (const c of PLAN_ORDER) { if (i.only && !i.only.includes(c)) n[c] = 0; else if (cap && cap[c] !== undefined) n[c] = Math.min(n[c], Math.max(0, Math.trunc(Number(cap[c])) || 0)); }
    need.set(s.id, n);
    for (const c of PLAN_ORDER) if (n[c] > 0) want.set(`${s.id}|${c}`, { s, n: n[c] });
  }

  const addRow = (s: PlanStudent, date: string, start: string, end: string, teacherId: number, vehicleId: number): number => {
    const id = --virtual;
    rowsByDay[date].push({ id, label: '', date, classId: s.classId, teacherId, vehicleId, start, end, studentId: null, participants: [s.id], excluded: [], guests: [], attended: [] });
    return id;
  };
  const free = (s: PlanStudent, date: string, start: string, end: string, ignoreRow = 0) => !sessionConflicts(
    { classId: s.classId, teacherId: null, vehicleId: null, date, start, end, studentIds: [s.id] },
    (rowsByDay[date] ?? []).filter((r) => r.id !== ignoreRow), new Map([[s.id, ctx(s)]])).length;

  /** Một buổi cho học viên `s` ở hạng mục `cat`; null nếu không còn giờ phù hợp trong khoảng ngày. */
  const place = (s: PlanStudent, cat: PlanCategory, nightFirst: boolean): PlanItem | null => {
    const from = cursor.get(`${s.id}|${cat}`) ?? i.days[0];
    let days = i.days.filter((d) => d >= from && !busyDay(s.id, d));
    const ride = cat === SAN_THO && !!s.needsRide, rideDays = ride && i.days.some(hasDat);   // chưa có buổi DAT nào thì không ép theo ngày DAT (vẫn ghép được vào buổi nhóm có sẵn)
    if (ride) { const withDat = days.filter(hasDat); if (withDat.length) days = withDat; }   // ưu tiên ngày đã có DAT; không có thì vẫn xếp, phần rước xử lý sau
    const dur = i.durations[cat];
    if (isGroupCategory(cat)) {
      // 1) ghép vào buổi nhóm còn chỗ (đã có hoặc vừa đề xuất cho người trước)
      for (const g of groups) {
        if ((g.category ?? 'san_tho') !== cat) continue;
        if (g.date < from || busyDay(s.id, g.date) || g.members.includes(s.id) || g.members.length >= groupMax(cat, i.sanThoMax)) continue;
        if (rideDays && !hasDat(g.date)) continue;
        if (i.teacherId && g.teacherId !== i.teacherId) continue;
        if (i.startTime && g.start !== i.startTime) continue;
        const t = s.teachers.find((x) => x.id === g.teacherId) ?? null;
        if (t && teacherIssues(t, 'Thực hành', s.classHang, g.date).length) continue;
        { const gv = i.vehicles.find((v) => v.id === g.vehicleId); if (gv && (vehicleErrors(gv, s.classHang, g.date, g.start, g.end).length || !gearOk(s.gear ?? null, isAutomatic(gv.auto, gv.licenseClass), cat, s.preferAuto))) continue; }   // xe của buổi nhóm phải hợp hạng và loại số của học viên ghép thêm
        if (!free(s, g.date, g.start, g.end, g.rowId)) continue;
        g.members.push(s.id); rowOf(g.date, g.rowId)?.participants.push(s.id); mark(s.id, g.date); cursor.set(`${s.id}|${cat}`, addDay(g.date, 1));
        return { key: '', studentId: s.id, category: cat, date: g.date, start: g.start, end: g.end, teacherId: g.teacherId, teacherName: g.teacherName, vehicleId: g.vehicleId, plate: g.plate, night: false, ...(g.virtual ? { group: g.virtual } : { joinSessionId: g.id }), seats: g.members.length };
      }
    }
    // 2) mở buổi mới theo giờ rảnh của thầy và xe
    const found: Suggestion | undefined = suggestSlots({ vehicleOptional: cat === 'thi_thu', days, durationMin: dur, startTimes: i.startTime ? [i.startTime] : startTimesFor(nightFirst), classId: s.classId, classHang: s.classHang, student: ctx(s), teachers: i.teacherId ? s.teachers.filter((t) => t.id === i.teacherId) : s.teachers, vehicles: i.vehicles.filter((v) => gearOk(s.gear ?? null, isAutomatic(v.auto, v.licenseClass), cat, s.preferAuto)), rowsByDay, slotsByTeacherDay: i.slotsByTeacherDay, preferAuto: s.preferAuto, limit: 1, perDay: 1 })[0];
    if (!found) return null;
    const rowId = addRow(s, found.date, found.start, found.end, found.teacherId, found.vehicleId);
    mark(s.id, found.date); cursor.set(`${s.id}|${cat}`, addDay(found.date, 1));
    let group: string | undefined;
    if (isGroupCategory(cat)) { group = `g${groups.length + 1}`; groups.push({ category: cat, id: 0, rowId, virtual: group, date: found.date, start: found.start, end: found.end, teacherId: found.teacherId, teacherName: found.teacherName, vehicleId: found.vehicleId, plate: found.plate, members: [s.id] }); }
    return { key: '', studentId: s.id, category: cat, date: found.date, start: found.start, end: found.end, teacherId: found.teacherId, teacherName: found.teacherName, vehicleId: found.vehicleId, plate: found.plate, night: found.night, ...(group ? { group, seats: 1 } : {}) };
  };

  // Buổi nhóm (sân thô, thi thử) theo từng vòng: mọi học viên xếp buổi thứ r trước khi sang buổi thứ r+1 để dồn vào cùng buổi nhóm.
  const done = new Map<string, number>();
  for (const gc of ['san_tho', 'thi_thu'] as PlanCategory[]) {
    const maxRound = Math.max(0, ...[...want.entries()].filter(([k]) => k.endsWith('|' + gc)).map(([, v]) => v.n));
    for (let r = 0; r < maxRound; r++) {
      for (const s of i.students) {
        const w = want.get(`${s.id}|${gc}`); if (!w || r >= w.n) continue;
        const it = place(s, gc, false);
        if (it) { items.push(it); done.set(`${s.id}|${gc}`, (done.get(`${s.id}|${gc}`) ?? 0) + 1); }
      }
    }
  }
  for (const cat of ['sa_hinh', 'duong_truong'] as PlanCategory[]) {
    for (const s of i.students) {
      const w = want.get(`${s.id}|${cat}`); if (!w) continue;
      const nightN = cat === 'duong_truong' ? need.get(s.id)!.nightSessions : 0;
      for (let k = 0; k < w.n; k++) {
        const it = place(s, cat, k < nightN);
        if (!it) break;
        items.push(it); done.set(`${s.id}|${cat}`, (done.get(`${s.id}|${cat}`) ?? 0) + 1);
      }
    }
  }
  for (const [k, w] of want) { const miss = w.n - (done.get(k) ?? 0); if (miss > 0) shortfalls.push({ studentId: w.s.id, category: k.split('|')[1] as PlanCategory, missing: miss }); }
  items.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start) || a.studentId - b.studentId);
  items.forEach((it, n) => { it.key = `p${n + 1}`; });
  // buổi nhóm mới: người đầu tiên theo thời gian tạo buổi — đảm bảo người tạo đứng trước người ghép
  return { items: fixGroupOrder(items), shortfalls };
}

/** Trong mỗi nhóm mới, mục có `seats` nhỏ nhất (người tạo) phải đứng trước các mục ghép vào. */
function fixGroupOrder(items: PlanItem[]): PlanItem[] {
  const firstIdx = new Map<string, number>();
  items.forEach((it, idx) => { if (it.group && it.seats === 1 && !firstIdx.has(it.group)) firstIdx.set(it.group, idx); });
  const out: PlanItem[] = [], pending = new Map<string, PlanItem[]>();
  for (const it of items) {
    if (it.group && it.seats !== 1 && !out.some((x) => x.group === it.group && x.seats === 1)) { (pending.get(it.group) ?? pending.set(it.group, []).get(it.group)!).push(it); continue; }
    out.push(it);
    if (it.group && it.seats === 1) for (const p of pending.get(it.group) ?? []) out.push(p);
  }
  return out;
}

/** Câu chữ ngắn cho một buổi (dùng ở bảng xem trước và tin báo học viên). */
export const planLabel: Record<PlanCategory, string> = { san_tho: 'Sân thô', sa_hinh: 'Sa hình', duong_truong: 'Đường trường (DAT)', thi_thu: 'Thi thử thực hành' };
