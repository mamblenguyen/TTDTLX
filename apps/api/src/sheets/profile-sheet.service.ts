import { BadRequestException, Body, Controller, Get, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, Post, Put } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { ProgressService } from '../common/progress.service';
import { SessionsService } from '../sessions/sessions.service';
import { AdminOnly, CurrentUser } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { dbToDate, nowVN } from '../common/time';
import { HANG_KHONG_ZALO, KHONG_HANG_A, nhapTuNgay } from '../common/pham-vi-gui';
import { parseHvId } from '../common/n8n-api';
import { normalizeN8nRules } from '../common/n8n-jobs';
import { INACTIVE_STATUSES } from '../common/constants';
import { CompareFacts, DiffField, MauO, compareProfile, diffLabel, sheetDay, DEFAULT_COLUMNS, PROFILE_COLUMNS, ProfileEdit, ProfileFacts, matchRows, num, tuitionCells, planDone, planProfile, profileLayout, statusText } from '../common/profile-sheet';
import { onProfileKick } from '../common/sheet-kick';
import { SheetSyncService } from './sheet-sync.service';

const CFG_KEY = 'profile_sheet', STATE_KEY = 'profile_sheet_state';
interface Cfg { spreadsheetId: string; tab: string; doneTab: string; columns: string[]; auto: boolean; /** Sheet được phép tạo cột MÃ HV; đổi sang sheet khác thì phải cho phép lại. */ sheetTaoCot: string }
export interface ProfileStatus { at: string; ok: boolean; written: number; error: string }
/** Sheet thử: trung tâm đã đồng ý cho tạo cột MÃ HV (31/12/2026). */
const SHEET_THU = '1QF3jnkfU1rjyoIu_o1WZHsDrZt9i5K6MV2ogxmO-SHY';
const DEFAULTS: Cfg = { spreadsheetId: '', tab: 'CÁC HẠNG', doneTab: 'ĐỦ DAT', columns: DEFAULT_COLUMNS, auto: false, sheetTaoCot: SHEET_THU };
const STATUS_KEY = 'profile_sheet_status';
const SYSTEM: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'Hệ thống (tự ghi sheet hồ sơ)', username: 'sheet-ho-so', superAdmin: false, modulePermissions: null };
const LAST_COL = 'BZ';
/** Không tự thêm dòng: hồ sơ đang ngưng (bảo lưu, nghỉ, lưu trữ) hoặc đã học xong. */
const KHONG_THEM = [...INACTIVE_STATUSES, 'Đã thi đạt', 'Đã cấp GPLX'];

/** Ghi một chiều sang sheet "DANH SÁCH HỒ SƠ": bấm tay (xem trước rồi ghi), hoặc bật "tự ghi" để chạy khi lịch đổi và mỗi 2 phút. */
@Injectable()
export class ProfileSheetService implements OnApplicationBootstrap, OnApplicationShutdown {
  private writing = false; private dirty = false; private timers: NodeJS.Timeout[] = []; private kickT: NodeJS.Timeout | null = null; private log = new Logger('ProfileSheet');
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService, private progress: ProgressService, private sessions: SessionsService, private sync: SheetSyncService) {}

  onApplicationBootstrap() {
    if (process.env.JOBS_DISABLED === '1' || process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return;
    onProfileKick(() => this.kick());
    this.timers.push(setTimeout(() => void this.runAuto(), 60_000), setInterval(() => void this.runAuto(), 120_000));
  }
  onApplicationShutdown() { onProfileKick(null); for (const t of this.timers) clearTimeout(t); if (this.kickT) clearTimeout(this.kickT); }

  /** Có thay đổi trong hệ thống: ghi ngay (chờ ~0,3 giây cho dữ liệu lưu xong, gom các thay đổi liên tiếp). Đang ghi thì chạy lại ngay sau đó. */
  kick() {
    if (this.writing) { this.dirty = true; return; }
    if (!this.kickT) this.kickT = setTimeout(() => { this.kickT = null; void this.runAuto(); }, 300);
  }
  private afterWrite() { this.writing = false; if (this.dirty) { this.dirty = false; this.kick(); } }

  /** Tự ghi (không cần duyệt) khi đã bật: cùng quy tắc an toàn như bấm tay. Lỗi chỉ ghi lại để xem trên CMS, không ảnh hưởng nghiệp vụ. */
  async runAuto(): Promise<ProfileStatus | null> {
    if (this.writing) { this.dirty = true; return null; }
    const c = await this.config();
    if (!c.auto || !c.spreadsheetId) return null;
    this.writing = true;
    let status: ProfileStatus;
    try { status = { at: new Date().toISOString(), ok: true, written: await this.apply(SYSTEM, await this.build()), error: '' }; }
    catch (e: any) { status = { at: new Date().toISOString(), ok: false, written: 0, error: String(e?.message ?? e).slice(0, 300) }; this.log.warn(status.error); }
    finally { this.afterWrite(); }
    await this.settings.set(null, STATUS_KEY, status).catch(() => undefined);
    return status;
  }
  private view$(c: Cfg) { const { sheetTaoCot, ...x } = c; return { ...x, taoCotMa: !!c.spreadsheetId && sheetTaoCot === c.spreadsheetId }; }
  async overview() { return { ...this.view$(await this.config()), last: await this.settings.get<ProfileStatus>(STATUS_KEY, null) }; }

  async config(): Promise<Cfg> { return { ...DEFAULTS, ...((await this.settings.get<Partial<Cfg>>(CFG_KEY, null)) ?? {}) }; }
  async setConfig(u: AuthUser, b: any) {
    const raw = String(b?.spreadsheetId ?? '').trim(), m = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(raw), id = m ? m[1] : raw;
    if (id && !/^[A-Za-z0-9_-]{20,}$/.test(id)) throw new BadRequestException('ID Google Sheet không hợp lệ (dán đường dẫn hoặc đoạn mã giữa /d/ và /edit).');
    const name = (v: unknown, d: string) => String(v ?? '').trim().slice(0, 100) || d;
    const prev = await this.config();
    const columns = Array.isArray(b?.columns) ? PROFILE_COLUMNS.map((c) => c.key as string).filter((k) => b.columns.includes(k)) : prev.columns;
    const auto = b?.auto === undefined ? prev.auto : b.auto === true || b.auto === 'true';
    const sheetTaoCot = b?.taoCotMa === undefined ? prev.sheetTaoCot : b.taoCotMa === true ? id : prev.sheetTaoCot === id ? '' : prev.sheetTaoCot;
    const cfg: Cfg = { spreadsheetId: id, tab: name(b?.tab, prev.tab), doneTab: name(b?.doneTab, prev.doneTab), columns, auto, sheetTaoCot };
    await this.settings.set(u, CFG_KEY, cfg);
    await this.audit.log(u, 'config', 'sheet-ho-so', 0, 'Cấu hình sheet danh sách hồ sơ');
    if (cfg.auto) void this.runAuto();
    return this.view$(cfg);
  }

  private async factsOf(ids: number[], them: Set<number>): Promise<ProfileFacts[]> {
    const students = await this.prisma.student.findMany({ where: { id: { in: ids } }, include: { course: { select: { title: true } }, class: { select: { name: true } } } as any }) as any[];
    const out: ProfileFacts[] = [];
    for (const st of students) {
      const mine = { OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: { in: ['participant', 'guest'] } } } }] };
      const rows = await this.prisma.session.findMany({
        where: { OR: [{ type: { in: ['Lý thuyết', 'Thực hành'] }, ...mine }, ...(st.classId ? [{ type: 'Lý thuyết', classId: st.classId, studentId: null, ...(st.classJoinedAt ? { date: { gte: st.classJoinedAt } } : {}) }] : [])] },
        include: { attendance: { where: { studentId: st.id } }, participants: { where: { studentId: st.id } } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 500,
      });
      const lt: string[] = [], san: string[] = [], dat: { date: string; km: number }[] = [];
      for (const s of rows) {
        const att = s.attendance[0], date = dbToDate(s.date);
        if (att?.attendanceStatus === 'vang' || s.participants.some((p) => p.kind === 'excluded')) continue;
        if (s.type === 'Lý thuyết') lt.push(date);
        else if (s.category === 'san_tho') san.push(date);
        else if (s.category === 'duong_truong' && att?.attendanceStatus === 'co_mat') dat.push({ date, km: Number(att.distanceKm) });
      }
      const pr = await this.progress.forStudent(st.id), items = pr?.items ?? [];
      const of = (loai: string) => items.find((x) => x.row.loai === loai), road = of('duong_truong'), night = of('ban_dem'), auto = of('xe_tu_dong');
      const km = road?.row.don_vi === 'km' ? road.value : 0, hours = road?.hours ?? 0;
      const ok = !!road?.ok && (!night || night.ok) && (!auto || auto.ok);
      const gear = await this.sessions.gearOf(this.prisma, st.id);
      const hang = `${st.licenseClass ?? ''}${gear === 'auto' ? ' số tự động' : gear === 'manual' ? ' số sàn' : ''}`.trim();
      const theory = (st.data as any)?.theory?.mode, mode = theory === 'online' ? 'Online' : theory === 'offline' ? 'Trực tiếp' : '';
      const pays = await this.prisma.payment.findMany({ where: { studentId: st.id }, select: { receiptCode: true, amount: true, paidDate: true, data: true }, orderBy: { id: 'asc' } });
      const hp = tuitionCells(pays.map((p) => ({ code: p.receiptCode, amount: Number(p.amount), date: dbToDate(p.paidDate), note: String((p.data as any)?.note ?? ''), original: String((p.data as any)?.original_receipt ?? '') })), (st.data as any)?.openingPaid, (st.data as any)?.paidLegacy);
      const khoa = st.class?.name ?? (st.licenseClass === 'B' && gear ? (gear === 'auto' ? 'Bstd' : 'Bss') : st.licenseClass ?? '');
      const ltDates = [...new Set(lt)], status = statusText({ lt: ltDates, hasMode: !!mode, done: ok }, nowVN().date);
      out.push({ id: st.id, ltAt: String((st.data as any)?.theory?.enrolledAt ?? ''), status, dob: st.dob ? dbToDate(st.dob) : '', cccd: st.cccd ?? '', khoa, addable: them.has(st.id), name: st.fullName, phone: st.phone ?? '', hp, hang, mode, lt: [...new Set(lt)], san: [...new Set(san)], dat,
        summary: dat.length ? `${num(hours)} / ${num(night?.value ?? 0)} / ${num(auto?.value ?? 0)}` : '',
        done: ok ? { course: khoa, hang, km, hours, night: night?.value ?? 0, date: dat.length ? dat[dat.length - 1].date : '' } : null });
    }
    return out;
  }

  private async build() {
    const cfg = await this.config();
    if (!cfg.spreadsheetId) throw new BadRequestException('Chưa nhập Google Sheet danh sách hồ sơ.');
    const client = await this.sync.directClient();
    const read = async (tab: string) => { try { return await client.values(cfg.spreadsheetId, tab, LAST_COL); } catch (e: any) { throw new BadRequestException(`Không đọc được tab "${tab}": ${String(e?.message ?? e)}`); } };
    const grid = await read(cfg.tab), lay = profileLayout(grid);
    if (typeof lay === 'string') throw new BadRequestException(lay);
    const all = await this.prisma.student.findMany({ where: { status: { not: 'Lưu trữ' }, ...KHONG_HANG_A }, select: { id: true, fullName: true, phone: true, dob: true, cccd: true, licenseClass: true, status: true, data: true, createdAt: true } });   // hạng A, A1 không ghi lên sheet
    const person = (s: { id: number; fullName: string; phone: string | null; dob: Date | null; cccd: string | null }) => ({ id: s.id, name: s.fullName, phone: s.phone ?? '', dob: s.dob ? dbToDate(s.dob) : '', cccd: s.cccd ?? '' });
    const people = all.map(person), tuNgay = normalizeN8nRules(await this.settings.get('n8n_rules', null)).chiGuiTuNgay;
    const prev = ((await this.settings.get<Record<string, Record<string, string>>>(STATE_KEY, null)) ?? {}) as Record<string, Record<string, string>>, mine = prev[cfg.spreadsheetId] ?? {};
    // chỉ tính số liệu cho người đã có dòng trên sheet và (khi bật tự thêm dòng) mọi hồ sơ còn hoạt động mà sheet chưa có, kể cả chưa có SĐT, chưa có lịch
    const rows = matchRows(grid, lay, people, mine).rows, onSheet = new Set(rows.values()), them = new Set<number>(), thieuHang: string[] = [];
    if (cfg.columns.includes('row')) for (const s of all) {
      if (onSheet.has(s.id) || mine[`${s.id}|row`] || KHONG_THEM.includes(s.status) || (s.data as any)?.hoSoThu === true) continue;
      if (!nhapTuNgay(tuNgay, s.createdAt)) continue;   // chỉ thêm hồ sơ nhập từ mốc "Chỉ gửi cho học viên nhập từ ngày"; dòng đã có trên sheet vẫn cập nhật
      if (String(s.licenseClass ?? '').trim()) them.add(s.id); else thieuHang.push(s.fullName);   // chưa ghi hạng: có thể là A, A1
    }
    const facts = await this.factsOf([...onSheet, ...them], them);
    // Dòng đã có mà hồ sơ nay là hạng A, A1 (văn phòng sửa hạng): giữ nguyên dòng, chỉ báo
    const hangA = await this.prisma.student.findMany({ where: { status: { not: 'Lưu trữ' }, licenseClass: { in: HANG_KHONG_ZALO } }, select: { id: true, fullName: true, phone: true, dob: true, cccd: true } });
    const lyDoDong = new Map([...matchRows(grid, lay, hangA.map(person), mine).rows.keys()].filter((r) => !rows.has(r)).map((r) => [r, 'hồ sơ này hiện là hạng A, A1 nên hệ thống không cập nhật dòng này nữa; dòng giữ nguyên, nhờ kiểm tra lại hạng.'] as const));
    const plan = planProfile(grid, lay, facts, mine, cfg.columns, people, { taoCotMa: cfg.sheetTaoCot === cfg.spreadsheetId, lyDoDong });
    for (const n of thieuHang) plan.issues.push(`${n}: hồ sơ chưa ghi hạng nên chưa tự thêm vào sheet.`);
    const matched = new Set(plan.ids);
    const done = cfg.columns.includes('done') ? planDone(await read(cfg.doneTab), facts.filter((f) => matched.has(f.id))) : { edits: [] as ProfileEdit[], issue: '' };
    if (done.issue) plan.issues.push(done.issue);
    const revision = createHash('sha256').update(JSON.stringify([cfg, plan.edits, done.edits])).digest('hex').slice(0, 24);
    return { cfg, client, prev, plan, done, revision, template: lay.data, width: Math.max(grid[lay.data - 2]?.length ?? 0, grid[lay.data - 1]?.length ?? 0) };
  }

  private view(x: Awaited<ReturnType<ProfileSheetService['build']>>) {
    const show = (e: ProfileEdit) => ({ row: e.row + 1, student: e.student, field: e.field, old: e.old, value: e.value });
    return { revision: x.revision, matched: x.plan.matched, edits: [...x.plan.edits, ...x.done.edits].map(show), issues: x.plan.issues };
  }
  async preview() { return this.view(await this.build()); }

  /** Đọc sheet và so với hệ thống (chiều ngược, chỉ đọc): nơi đăng ký, SĐT, ngày bắt đầu treo giờ, hình thức lý thuyết. */
  private async compare() {
    const cfg = await this.config();
    if (!cfg.spreadsheetId) throw new BadRequestException('Chưa nhập Google Sheet danh sách hồ sơ.');
    const client = await this.sync.directClient();
    let grid: string[][]; try { grid = await client.values(cfg.spreadsheetId, cfg.tab, LAST_COL); } catch (e: any) { throw new BadRequestException(`Không đọc được tab "${cfg.tab}": ${String(e?.message ?? e)}`); }
    const lay = profileLayout(grid); if (typeof lay === 'string') throw new BadRequestException(lay);
    const rows = await this.prisma.student.findMany({ where: { status: { not: 'Lưu trữ' } }, select: { id: true, fullName: true, phone: true, province: true, dob: true, cccd: true, data: true } });
    const facts: CompareFacts[] = rows.map((s) => { const d: any = s.data ?? {}, m = d.theory?.mode; return { id: s.id, name: s.fullName, phone: s.phone ?? '', dob: s.dob ? dbToDate(s.dob) : '', cccd: s.cccd ?? '', province: s.province ?? '', treoStart: String(d.treoGioBatDau ?? ''), mode: m === 'online' || m === 'offline' ? m : '' }; });
    // Hình thức lý thuyết nhân viên chỉ tô màu ô LT B1: đọc thêm màu (chỉ đọc). Lỗi thì vẫn so sánh các mục khác.
    let mau: MauO[] | undefined;
    if (lay.lt.length && client.colors) { try { mau = await client.colors(cfg.spreadsheetId, cfg.tab, lay.lt[0]); } catch (e: any) { this.log.warn(`Không đọc được màu ô LT B1: ${String(e?.message ?? e).slice(0, 200)}`); } }
    return { cfg, client, grid, lay, coMau: !!mau, res: compareProfile(grid, lay, facts, nowVN().date, mau) };
  }
  async soSanh() {
    const x = await this.compare();
    return { khop: x.res.matched, thieu_cot: { dia_diem: x.lay.place < 0, treo_gio: x.lay.treo < 0, hinh_thuc: x.lay.mode < 0 && !x.coMau }, doc_duoc_mau: x.coMau, ghi_chu: x.coMau ? 'Hình thức lý thuyết: theo cột chữ HÌNH THỨC LT; ô trống thì theo màu ô LT B1 (xanh dương = Online, trắng = Trực tiếp).' : 'Chưa đọc được màu ô LT B1; so sánh hình thức theo cột chữ HÌNH THỨC LT nếu sheet có.', lech: x.res.diffs.map((d) => ({ dong: d.row, hv_id: d.hvId.toString(36), ho_ten: d.ten, truong: d.truong, ten_truong: diffLabel(d.truong), sheet: d.sheet, he_thong: d.heThong, ap_dung_duoc: d.apDung, gia_tri: d.giaTri })), canh_bao: x.res.issues };
  }
  /** Nhân viên bấm "Cập nhật vào hệ thống" cho một chỗ lệch: đọc lại sheet để chắc giá trị vẫn như lúc so sánh rồi mới ghi. */
  async apDung(u: AuthUser, b: any) {
    const id = parseHvId(String(b?.hv_id ?? '')), truong = String(b?.truong ?? '') as DiffField;
    if (!id || !['dia_diem', 'sdt', 'treo_gio'].includes(truong)) throw new BadRequestException('Chỉ cập nhật được nơi đăng ký, số điện thoại và ngày bắt đầu treo giờ.');
    const x = await this.compare(), d = x.res.diffs.find((y) => y.hvId === id && y.truong === truong);
    if (!d || d.giaTri !== String(b?.gia_tri ?? '')) throw new BadRequestException('Sheet đã thay đổi hoặc chỗ lệch này không còn. Hãy bấm So sánh lại.');
    const st = await this.prisma.student.findUnique({ where: { id } }); if (!st) throw new BadRequestException('Không tìm thấy học viên.');
    if (truong === 'sdt') await this.prisma.student.update({ where: { id }, data: { phone: d.giaTri.replace(/[^\d+]/g, '').slice(0, 20) } });
    else if (truong === 'dia_diem') await this.prisma.student.update({ where: { id }, data: { province: d.giaTri.trim().slice(0, 100) } });
    else { const iso = sheetDay(d.giaTri.includes('-') ? d.giaTri.split('-').reverse().join('/') : d.giaTri, nowVN().date) || d.giaTri; await this.prisma.student.update({ where: { id }, data: { data: { ...((st.data as any) ?? {}), treoGioBatDau: iso } } }); }
    await this.audit.log(u, 'update', 'hoc-vien', id, `Cập nhật ${diffLabel(truong).toLowerCase()} theo sheet hồ sơ: ${d.sheet}`);
    return { ok: true, message: `Đã cập nhật ${diffLabel(truong).toLowerCase()} của ${st.fullName}.` };
  }

  private async apply(u: AuthUser, x: Awaited<ReturnType<ProfileSheetService['build']>>): Promise<number> {
    const put = async (tab: string, edits: ProfileEdit[]) => { if (edits.length) await x.client.write(x.cfg.spreadsheetId, tab, edits.map(({ row, col, value }) => ({ row, col, value }))); };
    await this.moCotMa(x);
    await put(x.cfg.tab, x.plan.edits);
    const formatted = await this.formatNewRows(x);
    if (x.plan.edits.length || formatted) await this.settings.set(u, STATE_KEY, { ...x.prev, [x.cfg.spreadsheetId]: x.plan.state });
    await put(x.cfg.doneTab, x.done.edits);
    const n = x.plan.edits.length + x.done.edits.length;
    if (n) await this.audit.log(u, 'update', 'sheet-ho-so', 0, `Ghi ${n} ô sang sheet danh sách hồ sơ`);
    return n;
  }

  /** Cột MÃ HV nằm ngoài lưới của tab thì thêm cột trước khi ghi. Không thêm được (tab bị khóa…) thì bỏ phần mã, các ô khác vẫn ghi bình thường. */
  private async moCotMa(x: Awaited<ReturnType<ProfileSheetService['build']>>): Promise<void> {
    const c = x.plan.newCol; if (c === undefined || !x.client.ensureColumns) return;
    try {
      const tab = (await x.client.tabs(x.cfg.spreadsheetId)).find((t) => t.title === x.cfg.tab);
      if (!tab) throw new Error('không thấy tab');
      await x.client.ensureColumns(x.cfg.spreadsheetId, tab, c + 1);
    } catch (e: any) {
      this.log.warn(`Chưa tạo được cột MÃ HV: ${String(e?.message ?? e).slice(0, 200)}`);
      x.plan.edits = x.plan.edits.filter((y) => y.col !== c); for (const k of Object.keys(x.plan.state)) if (k.endsWith('|ma')) delete x.plan.state[k];
      x.plan.issues.push('Chưa tạo được cột MÃ HV trên sheet (kiểm tra quyền sửa cột của tab).');
    }
  }

  /** Dòng hệ thống tự thêm mà chưa định dạng: chép định dạng của dòng học viên đầu tiên (kể cả dòng thêm từ trước). Lỗi định dạng không làm hỏng việc ghi dữ liệu. */
  private async formatNewRows(x: Awaited<ReturnType<ProfileSheetService['build']>>): Promise<boolean> {
    const ids = Object.entries(x.plan.rows).filter(([id, row]) => x.plan.state[`${id}|row`] === '1' && row !== x.template).map(([id]) => Number(id));
    if (!ids.length || !x.client.formatRows) return false;
    try {
      const tab = (await x.client.tabs(x.cfg.spreadsheetId)).find((t) => t.title === x.cfg.tab);
      if (!tab) return false;
      await x.client.formatRows(x.cfg.spreadsheetId, tab, x.template, ids.map((id) => x.plan.rows[id]), x.width);
      for (const id of ids) x.plan.state[`${id}|row`] = '2';
      return true;
    } catch (e: any) { this.log.warn(`Chưa định dạng được dòng mới: ${String(e?.message ?? e).slice(0, 200)}`); return false; }
  }

  async write(u: AuthUser, revision: unknown) {
    if (this.writing) throw new BadRequestException('Đang ghi, vui lòng chờ.');
    this.writing = true;
    try {
      const x = await this.build();
      if (x.revision !== String(revision ?? '')) throw new BadRequestException('Sheet hoặc dữ liệu đã thay đổi sau khi xem trước. Hãy bấm Xem trước lại.');
      const n = await this.apply(u, x);
      return { ...this.view(x), written: n };
    } finally { this.afterWrite(); }
  }
}

@Controller('profile-sheet')
export class ProfileSheetController {
  constructor(private s: ProfileSheetService) {}
  @AdminOnly() @Get() config() { return this.s.overview(); }
  @AdminOnly() @Put() save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.setConfig(u, b); }
  @AdminOnly() @Post('preview') preview() { return this.s.preview(); }
  @AdminOnly() @Post('so-sanh') soSanh() { return this.s.soSanh(); }
  @AdminOnly() @Post('so-sanh/ap-dung') apDung(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.apDung(u, b); }
  @AdminOnly() @Post('write') write(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.write(u, b?.revision); }
}
