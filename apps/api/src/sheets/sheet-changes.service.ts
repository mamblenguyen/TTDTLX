import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, Post } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { SessionsService, SessionInput } from '../sessions/sessions.service';
import { AdminOnly, CurrentUser } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { PRACTICE_CATEGORIES } from '../common/constants';
import { dateToDb, dbToDate, overlaps, toMinutes } from '../common/time';
import { PERIOD_BLOCK, SheetLineAt, StateEntry, TabAnalysis, normName } from '../common/sheet-plan';
import { categoryOfKind, matchStudent, parseStudentLine, plateKey, SheetStudentLine } from '../common/sheet-lines';

const KEY = 'sheet_changes', KEEP_DAYS = 7;
/** Người "thực hiện" khi chỉ kiểm tra thử (quyền quản trị, không gắn tài khoản nào). */
const SYSTEM_USER: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'Đồng bộ Google Sheet', username: 'sheet', superAdmin: true, modulePermissions: null };

/** Một thay đổi phát hiện trên Google Sheet, CHỜ NGƯỜI DUYỆT (không tự áp dụng):
 *  them = dòng học viên gõ tay, khớp đúng một học viên có sẵn → đề nghị tạo buổi (không tạo học viên mới);
 *  doi  = dòng sân thô hệ thống đã ghi bị kéo sang ô khác / sửa giờ, xe → đề nghị đổi buổi (chỉ buổi một học viên);
 *  xoa  = dòng sân thô hệ thống đã ghi bị xóa → chỉ báo (không tự hủy buổi). */
export interface Change {
  id: string; kind: 'them' | 'doi' | 'xoa'; status: 'cho' | 'da' | 'bo';
  teacherId: number; teacher: string; date: string; from: string; to: string; plate: string;
  studentId: number; studentName: string; text: string; oldText: string;
  category: string | null; categoryLabel: string; location: string; needCategory: boolean; sessionId: number;
  summary: string; valid: boolean | null; reason: string; at: string; checkedAt: string; doneAt: string; result: string;
}
export interface ChangeStore { items: Change[]; unmatched: number; samples: { teacher: string; date: string; text: string; why: string }[] }
const empty = (): ChangeStore => ({ items: [], unmatched: 0, samples: [] });
const vn = (d: string) => d.split('-').reverse().join('/');
const hash = (t: string) => createHash('md5').update(normName(t)).digest('hex').slice(0, 10);
const lineTimes = (p: SheetStudentLine, l: Pick<SheetLineAt, 'periods'>): [string, string] => p.from && p.to ? [p.from, p.to] : [PERIOD_BLOCK[l.periods[0]][0], PERIOD_BLOCK[l.periods[l.periods.length - 1]][1]];

@Injectable()
export class SheetChangesService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService, private sessions: SessionsService) {}

  async load(): Promise<ChangeStore> { const v = await this.settings.get<ChangeStore>(KEY, null); return v && Array.isArray(v.items) ? { items: v.items, unmatched: v.unmatched ?? 0, samples: v.samples ?? [] } : empty(); }
  private async save(s: ChangeStore) { await this.settings.set(null, KEY, s); }
  async list() { const s = await this.load(); return { ...s, items: s.items.slice().sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from)) }; }
  async pendingCount() { return (await this.load()).items.filter((i) => i.status === 'cho').length; }

  /**
   * Quét các dòng trên Sheet (đã đọc sẵn) tìm thay đổi cần duyệt. Chỉ ĐỌC và ghi danh sách chờ duyệt; không đổi buổi học nào.
   * Chỉ gắn vào học viên ĐÃ CÓ (khớp chặt họ tên + ngày sinh, hoặc họ tên + SĐT); không bao giờ tạo học viên.
   */
  async detect(a: { analyses: { res: TabAnalysis }[]; entries: Record<string, StateEntry[]>; today: string; to: string; staff: { id: number; fullName: string }[] }): Promise<{ pending: number }> {
    const store = await this.load(), now = new Date().toISOString();
    const byTeacher = new Map<string, number>(); for (const t of a.staff) { const k = normName(t.fullName); if (!byTeacher.has(k)) byTeacher.set(k, t.id); }
    const nameOf = new Map(a.staff.map((t) => [t.id, t.fullName]));
    const lines = a.analyses.flatMap((x) => (x.res.recognized ? x.res.lines : [])).filter((l) => l.date >= a.today && l.date <= a.to);
    const entries = Object.values(a.entries).flat().filter((e) => e.date >= a.today && e.date <= a.to);
    const lk = (teacher: string, date: string, text: string) => `${normName(teacher)}|${date}|${text}`;
    const claimed = new Set(entries.map((e) => lk(e.teacher, e.date, e.text)));
    const unclaimed = lines.filter((l) => !claimed.has(lk(l.teacher, l.date, l.text))), used = new Set<SheetLineAt>(), sysTexts = new Set(entries.map((e) => e.text));
    const studs = (await this.prisma.student.findMany({ select: { id: true, fullName: true, dob: true, phone: true } })).map((s) => ({ id: s.id, name: s.fullName, dob: s.dob ? dbToDate(s.dob) : null, phone: s.phone }));
    const nameById = new Map(studs.map((s) => [s.id, s.name]));
    const sess = await this.prisma.session.findMany({ where: { date: { gte: dateToDb(a.today), lte: dateToDb(a.to) } }, select: { id: true, teacherId: true, date: true, startTime: true, endTime: true, studentId: true, type: true, category: true, vehicle: { select: { plateNumber: true } }, participants: { select: { studentId: true, kind: true } } } });
    const sById = new Map(sess.map((s) => [s.id, s]));
    const members = (s: (typeof sess)[number]) => [...new Set([...(s.studentId ? [s.studentId] : []), ...s.participants.filter((p) => p.kind === 'participant' || p.kind === 'guest').map((p) => p.studentId)])];
    const found: Change[] = [], base = { status: 'cho' as Change['status'], teacherId: 0, teacher: '', date: '', from: '', to: '', plate: '', studentId: 0, studentName: '', text: '', oldText: '', category: null as string | null, categoryLabel: '', location: '', needCategory: false, sessionId: 0, summary: '', valid: null as boolean | null, reason: '', at: now, checkedAt: '', doneAt: '', result: '' };
    const cached = new Map(store.items.filter((i) => i.status === 'cho').map((i) => [i.id, i]));
    const fresh = (c?: Change) => !!c && !!c.checkedAt && Date.now() - Date.parse(c.checkedAt) < 10 * 60_000;

    // 1) dòng sân thô hệ thống đã ghi bị kéo/sửa/xóa trên Sheet
    const missing = entries.filter((e) => !lines.some((l) => l.text === e.text && normName(l.teacher) === normName(e.teacher) && l.date === e.date)).sort((x, y) => x.date.localeCompare(y.date));
    for (const e of missing) {
      const ep = parseStudentLine(e.text); if (!ep) continue;
      const [sid0, stid] = e.id.split(':').map(Number), cur = sById.get(sid0);
      const same = (l: SheetLineAt) => { const p = parseStudentLine(l.text); return !!p && normName(p.name) === normName(ep.name) && p.dob === ep.dob; };
      const score = (l: SheetLineAt) => (l.date === e.date ? 0 : 1000) + (normName(l.teacher) === normName(e.teacher) ? 0 : 100) + Math.abs(Date.parse(l.date) - Date.parse(e.date)) / 86_400_000;
      const cands = unclaimed.filter((l) => !used.has(l) && same(l)).sort((x, y) => score(x) - score(y));
      const l = cands[0];
      if (!l) {
        if (cur) found.push({ ...base, id: `xoa|${e.id}|${hash(e.text)}`, kind: 'xoa', teacherId: cur.teacherId ?? 0, teacher: e.teacher, date: e.date, from: cur.startTime, to: cur.endTime, studentId: stid, studentName: nameById.get(stid) ?? ep.name, text: '', oldText: e.text, sessionId: sid0, summary: 'Dòng sân thô đã bị xóa trên Sheet. Buổi vẫn còn trong hệ thống (hệ thống không tự hủy); muốn hủy thì hủy ở trang Lịch học.', valid: true });
        continue;
      }
      used.add(l);
      const p = parseStudentLine(l.text)!, tid = byTeacher.get(normName(l.teacher)); if (!cur || tid === undefined) continue;
      const [from, to] = lineTimes(p, l), plate = p.plate, curPlate = plateKey(cur.vehicle?.plateNumber ?? '');
      const diff: string[] = [];
      if (cur.teacherId !== tid) diff.push(`Thầy ${nameOf.get(cur.teacherId ?? 0) ?? ''} → ${l.teacher}`);
      if (dbToDate(cur.date) !== l.date) diff.push(`ngày ${vn(dbToDate(cur.date))} → ${vn(l.date)}`);
      if (cur.startTime !== from || cur.endTime !== to) diff.push(`giờ ${cur.startTime}–${cur.endTime} → ${from}–${to}`);
      if (plate && plate !== curPlate) diff.push(`xe ${cur.vehicle?.plateNumber ?? '(chưa có)'} → ${p.plate}`);
      if (!diff.length) continue;   // dòng người sắp lịch sửa chữ nhưng nội dung buổi y nguyên
      const id = `doi|${e.id}|${tid}|${l.date}|${hash(l.text)}`, c = cached.get(id);
      const grp = members(cur).length > 1;
      found.push({ ...base, ...(fresh(c) ? { valid: c!.valid, reason: c!.reason, checkedAt: c!.checkedAt } : {}), id, kind: 'doi', teacherId: tid, teacher: l.teacher, date: l.date, from, to, plate, studentId: stid, studentName: nameById.get(stid) ?? p.name, text: l.text, oldText: e.text, category: cur.category, sessionId: sid0, summary: diff.join('; '),
        ...(grp ? { valid: false, reason: 'Buổi nhóm nhiều học viên: chỉnh ở trang Lịch học (đổi một dòng sẽ ảnh hưởng người khác).' } : {}) });
    }

    // 2) dòng học viên gõ tay trên Sheet, khớp học viên đã có → đề nghị tạo buổi
    let unmatched = 0; const samples: ChangeStore['samples'] = [], note = (l: SheetLineAt, why: string) => { unmatched++; if (samples.length < 30) samples.push({ teacher: l.teacher, date: l.date, text: l.text.slice(0, 120), why }); };
    for (const l of unclaimed) {
      if (used.has(l) || sysTexts.has(l.text)) continue;
      const p = parseStudentLine(l.text); if (!p) continue;
      const tid = byTeacher.get(normName(l.teacher)); if (tid === undefined) { note(l, 'Cột thầy không khớp thầy nào trong hệ thống'); continue; }
      const m = matchStudent(p, studs);
      if (m.kind === 'none') { note(l, 'Không khớp học viên nào trong hệ thống (không tạo học viên mới)'); continue; }
      if (m.kind === 'many') { note(l, 'Trùng họ tên và ngày sinh với nhiều học viên'); continue; }
      const [from, to] = lineTimes(p, l);
      if (sess.some((s) => s.teacherId === tid && dbToDate(s.date) === l.date && members(s).includes(m.id) && overlaps(toMinutes(from), toMinutes(to), toMinutes(s.startTime), toMinutes(s.endTime)))) continue;   // đã có buổi này trong hệ thống
      const cat = categoryOfKind(p.kind), id = `them|${tid}|${l.date}|${m.id}|${hash(l.text)}`, c = cached.get(id);
      const it: Change = { ...base, ...(fresh(c) ? { valid: c!.valid, reason: c!.reason, checkedAt: c!.checkedAt } : {}), id, kind: 'them', teacherId: tid, teacher: l.teacher, date: l.date, from, to, plate: p.plate, studentId: m.id, studentName: nameById.get(m.id) ?? p.name, text: l.text, category: cat.category, categoryLabel: cat.label, location: cat.location, needCategory: cat.supported && !cat.category, summary: cat.location ? `Thêm buổi tại ${cat.location} cho học viên đã có trong hệ thống.` : 'Thêm buổi cho học viên đã có trong hệ thống.' };
      if (!cat.supported) { it.valid = false; it.reason = `Loại "${cat.label}" chưa nhận từ Sheet: hãy xếp ở trang Lịch học.`; }
      else if (it.needCategory) { it.valid = null; it.reason = it.location ? `Địa điểm "${it.location}". Chọn loại buổi rồi bấm Áp dụng.` : 'Chưa biết loại buổi: chọn loại rồi bấm Áp dụng.'; }
      else if (!fresh(c)) { const r = await this.check(await this.inputOf(it, it.category!)); it.valid = r.ok; it.reason = r.message; it.checkedAt = now; }
      found.push(it);
    }

    // 3) gộp với danh sách cũ: giữ trạng thái đã duyệt/bỏ qua, bỏ mục chờ mà Sheet không còn
    const prev = new Map(store.items.map((i) => [i.id, i])), out: Change[] = [];
    for (const d of found) { const o = prev.get(d.id); out.push(o && o.status !== 'cho' ? o : { ...d, at: o?.at ?? d.at }); }
    for (const o of store.items) if (o.status !== 'cho' && !found.some((f) => f.id === o.id) && o.doneAt && Date.now() - Date.parse(o.doneAt) < KEEP_DAYS * 86_400_000) out.push(o);
    const next: ChangeStore = { items: out.slice(0, 500), unmatched, samples };
    if (JSON.stringify({ i: next.items.map((x) => ({ ...x, checkedAt: '' })), u: next.unmatched, s: next.samples }) !== JSON.stringify({ i: store.items.map((x) => ({ ...x, checkedAt: '' })), u: store.unmatched, s: store.samples })) await this.save(next);
    return { pending: next.items.filter((i) => i.status === 'cho').length };
  }

  private async check(input: SessionInput) { return this.sessions.dryValidate(SYSTEM_USER, input, { noVehicle: true }); }
  private async vehicleOf(plate: string): Promise<number | null> {
    if (!plate) return null;
    const vs = await this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true } }); return vs.find((v) => plateKey(v.plateNumber) === plate)?.id ?? null;
  }
  private async inputOf(it: Change, category: string): Promise<SessionInput> {
    return { teacherId: it.teacherId, vehicleId: await this.vehicleOf(it.plate), date: it.date, startTime: it.from, endTime: it.to, type: 'Thực hành', category, studentId: it.studentId, content: 'Nhập từ Google Sheet', location: it.location || null };
  }

  private async mark(id: string, patch: Partial<Change>) { const s = await this.load(); const i = s.items.findIndex((x) => x.id === id); if (i >= 0) { s.items[i] = { ...s.items[i], ...patch }; await this.save(s); } }

  /** Người duyệt bấm "Áp dụng": tạo buổi / đổi buổi theo đúng quy tắc của hệ thống (không đạt thì báo lý do và giữ nguyên mục chờ). Im lặng với thầy và học viên. */
  async apply(u: AuthUser, id: string, body: { category?: string }) {
    const s = await this.load(), it = s.items.find((x) => x.id === id);
    if (!it) throw new NotFoundException('Không tìm thấy thay đổi (có thể Sheet đã đổi, hãy tải lại).');
    if (it.status !== 'cho') throw new BadRequestException('Thay đổi này đã được xử lý.');
    const done = (result: string, sessionId: number) => ({ status: 'da' as const, doneAt: new Date().toISOString(), result, sessionId });
    if (it.kind === 'xoa') { await this.mark(id, { status: 'bo', doneAt: new Date().toISOString(), result: 'Đã xem' }); return this.list(); }
    const failMsg = async (msg: string): Promise<never> => { await this.mark(id, { valid: false, reason: msg, checkedAt: new Date().toISOString() }); throw new BadRequestException(msg); };
    const attempt = async <T>(fn: () => Promise<T>): Promise<T> => { try { return await fn(); } catch (e: any) { return failMsg(String(e?.response?.message ?? e?.message ?? 'Không áp dụng được')); } };
    if (it.kind === 'them') {
      const category = String(body?.category || it.category || '');
      if (!(PRACTICE_CATEGORIES as readonly string[]).includes(category)) await failMsg(it.categoryLabel && !it.needCategory ? `Loại "${it.categoryLabel}" chưa nhận từ Sheet: hãy xếp ở trang Lịch học.` : 'Hãy chọn loại buổi (sân thô, sa hình, đường trường hoặc thi thử).');
      const created: any = await attempt(async () => this.sessions.create(u, await this.inputOf(it, category), { quiet: true, noVehicle: true }));
      await this.mark(id, { ...done(`Đã tạo buổi #${created.id}`, created.id), category });
    } else {
      const cur = await this.prisma.session.findUnique({ where: { id: it.sessionId }, include: { participants: { select: { studentId: true, kind: true } } } });
      if (!cur) await failMsg('Buổi không còn trong hệ thống.');
      const c = cur!;
      if ([...new Set([...(c.studentId ? [c.studentId] : []), ...c.participants.filter((p) => p.kind !== 'excluded').map((p) => p.studentId)])].length > 1) await failMsg('Buổi nhóm nhiều học viên: chỉnh ở trang Lịch học.');
      const vId = (await this.vehicleOf(it.plate)) ?? c.vehicleId;
      await attempt(() => this.sessions.update(u, c.id, { classId: c.classId, teacherId: it.teacherId, vehicleId: vId, date: it.date, startTime: it.from, endTime: it.to, type: c.type, category: c.category, content: c.content, location: c.location, room: c.room, km: Number(c.km), studentId: it.studentId, allocationMode: c.allocationMode }, { noVehicle: true }));
      await this.mark(id, done(`Đã đổi buổi #${c.id}`, c.id));
    }
    await this.audit.log(u, 'update', 'dong-bo-google-sheet', 0, `Áp dụng thay đổi từ Google Sheet: ${it.kind === 'them' ? 'thêm' : 'đổi'} buổi của ${it.studentName} ngày ${vn(it.date)}`).catch(() => undefined);
    return this.list();
  }
  async reject(u: AuthUser, id: string) {
    const s = await this.load(), it = s.items.find((x) => x.id === id); if (!it) throw new NotFoundException('Không tìm thấy thay đổi.');
    if (it.status !== 'cho') throw new BadRequestException('Thay đổi này đã được xử lý.');
    await this.mark(id, { status: 'bo', doneAt: new Date().toISOString(), result: 'Bỏ qua' });
    return this.list();
  }
}

@Controller('sheet-sync/changes')
export class SheetChangesController {
  constructor(private s: SheetChangesService) {}
  @AdminOnly() @Get() list() { return this.s.list(); }
  @AdminOnly() @Post(':id/apply') apply(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: any) { return this.s.apply(u, decodeURIComponent(id), b ?? {}); }
  @AdminOnly() @Post(':id/reject') reject(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.s.reject(u, decodeURIComponent(id)); }
}
