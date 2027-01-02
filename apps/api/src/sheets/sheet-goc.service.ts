import { BadRequestException, Body, Controller, Get, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, Post, Put } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { AdminOnly, CurrentUser } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { addDays, dateToDb, dbToDate, nowVN, overlaps, toMinutes } from '../common/time';
import { normName } from '../common/sheet-plan';
import { GocData, GocItem, onGocRefresh, readGocTab, setGoc, vehiclesIn } from '../common/sheet-goc';
import { TEACHER_STAFF } from '../common/teacher-staff';
import { SheetsApi } from './google-sheets.client';
import { SheetSyncService, tabTitle } from './sheet-sync.service';

const KEY = 'sheet_goc', AHEAD = 62, HONG_TOI_DA_MS = 10 * 60_000;   // đọc lỗi: còn tin bản đọc gần nhất trong 10 phút
/** Chỉ hai lệnh ĐỌC; kiểu này không có lệnh ghi nên phần này không thể sửa sheet gốc. */
type ReadOnlySheets = Pick<SheetsApi, 'tabs' | 'values'>;
export interface GocReport { at: string; busy: number; leave: number; cars: number; missingTabs: string[]; unreadDays: string[]; unknownTeachers: string[]; teachersNotOnSheet: string[]; unknownCars: string[]; clashes: string[]; sample: string[] }

/** Đọc lịch làm việc chung (sheet gốc LLV) để không mời học viên vào giờ thầy/xe đã có lịch. KHÔNG BAO GIỜ ghi sheet. */
@Injectable()
export class SheetGocService implements OnApplicationBootstrap, OnApplicationShutdown {
  private log = new Logger('SheetGoc');
  private at = 0; private sheetId = ''; private inflight: Promise<boolean> | null = null; private failAt = 0; /** Mốc bắt đầu tạm khóa chọn giờ (đã báo nhân viên), 0 = không khóa. */ private khoaTu = 0; private timer: NodeJS.Timeout | null = null;
  error = ''; last: GocReport | null = null;
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService, private notify: NotifyService, private sync: SheetSyncService) { onGocRefresh((ms) => this.ensure(ms)); }
  onApplicationBootstrap() {
    if (process.env.JOBS_DISABLED === '1' || process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return;
    this.timer = setInterval(() => void this.ensure(110_000).catch(() => undefined), 120_000);
  }
  onApplicationShutdown() { onGocRefresh(null); if (this.timer) clearInterval(this.timer); }

  async config() { const c: any = (await this.settings.get(KEY, null)) ?? {}; return { enabled: c.enabled === true, spreadsheetId: String(c.spreadsheetId ?? '') }; }
  async status() { const c = await this.config(); return { ...c, error: c.enabled ? this.error : '', readAt: this.at ? new Date(this.at).toISOString() : '', last: this.last }; }
  private cleanId(raw: unknown) {
    const t = String(raw ?? '').trim(), id = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(t)?.[1] ?? t;
    if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) throw new BadRequestException('ID Google Sheet không hợp lệ (dán đường dẫn hoặc đoạn mã giữa /d/ và /edit).');
    return id;
  }
  /** Đọc thử: không bật, không lưu, không ghi sheet. */
  async preview(raw: unknown) { const id = this.cleanId(raw); try { return (await this.read(id)).report; } catch (e: any) { throw new BadRequestException(String(e?.message ?? e)); } }
  async save(u: AuthUser, b: { enabled?: unknown; spreadsheetId?: unknown }) {
    const enabled = b.enabled === true, id = enabled || b.spreadsheetId ? this.cleanId(b.spreadsheetId) : '';
    if (enabled) await this.preview(id);   // chỉ bật được khi đọc được thật
    await this.settings.set(u, KEY, { enabled, spreadsheetId: id });
    await this.audit.log(u, 'config', 'sheet-goc', 0, enabled ? 'Bật đối chiếu lịch làm việc chung (chỉ đọc)' : 'Tắt đối chiếu lịch làm việc chung').catch(() => undefined);
    this.at = 0; this.failAt = 0; await this.ensure(0);
    return this.status();
  }

  /** Bảo đảm bản đọc không cũ hơn `maxAgeMs`. Nhiều người gọi cùng lúc chỉ đọc một lần. */
  async ensure(maxAgeMs: number): Promise<boolean> {
    const c = await this.config();
    if (!c.enabled || !c.spreadsheetId) { if (this.at) { this.at = 0; } this.khoaTu = 0; setGoc(null); this.error = ''; return true; }
    if (this.sheetId !== c.spreadsheetId) { this.at = 0; this.failAt = 0; setGoc(null); this.sheetId = c.spreadsheetId; }
    if (this.at && Date.now() - this.at <= maxAgeMs) return true;
    const usable = () => !!this.at && Date.now() - this.at <= HONG_TOI_DA_MS;
    if (this.failAt && Date.now() - this.failAt < 15_000) return usable();   // vừa lỗi: không gọi Google dồn dập
    this.inflight ??= (async () => {
      const t0 = Date.now();
      try { const r = await this.read(c.spreadsheetId); setGoc(r.data); this.last = r.report; this.at = t0; this.failAt = 0; this.error = ''; await this.baoMoLai(); return true; }
      catch (e: any) {
        this.failAt = Date.now(); this.error = String(e?.message ?? e); this.log.warn('Chưa đọc được lịch làm việc chung: ' + this.error);
        if (!usable() && !this.khoaTu) {
          this.khoaTu = Date.now();
          await this.baoNhanVien('Tạm ngưng cho học viên chọn giờ', `Hệ thống chưa đọc được lịch làm việc chung trên Google Sheet nên chưa kiểm tra được thầy và xe. Học viên tạm thời chưa chọn được giờ học. Lỗi: ${this.error}`, `sheet-goc-khoa-${this.khoaTu}`);
        }
        return false;
      } finally { this.inflight = null; }
    })();
    return (await this.inflight) || usable();
  }

  /** Chỉ báo trong CMS (chuông thông báo) cho quản trị và người sắp lịch. */
  private async baoNhanVien(title: string, msg: string, key: string) {
    await this.notify.send('admin', 0, 'system', title, msg, `${key}-admin`, { chiApp: true }).catch(() => undefined);
    const sl = await this.prisma.staff.findMany({ where: { role: 'sap_lich', workStatus: { not: 'Ngừng công tác' } }, select: { id: true } }).catch(() => []);
    for (const s of sl) await this.notify.send('sap_lich', s.id, 'system', title, msg, `${key}-${s.id}`, { chiApp: true }).catch(() => undefined);
  }
  private async baoMoLai() {
    if (!this.khoaTu) return;
    const tu = this.khoaTu, phut = Math.max(1, Math.round((Date.now() - tu) / 60_000)); this.khoaTu = 0;
    await this.baoNhanVien('Học viên đã chọn giờ lại được', `Hệ thống đã đọc lại được lịch làm việc chung sau khoảng ${phut} phút. Học viên chọn giờ học bình thường.`, `sheet-goc-mo-${tu}`);
  }

  private async read(id: string): Promise<{ data: GocData; report: GocReport }> {
    const api: ReadOnlySheets = await this.sync.directClient(), today = nowVN().date, to = addDays(today, AHEAD), dmy = (d: string) => d.split('-').reverse().join('/');
    const [staff, vehicles, ss, tabs] = await Promise.all([
      this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF], workStatus: 'Đang làm việc' }, select: { id: true, fullName: true } }),
      this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true, name: true, vehicleType: true } }),
      this.prisma.session.findMany({ where: { teacherId: { not: null }, date: { gte: dateToDb(today), lte: dateToDb(to) } }, select: { id: true, teacherId: true, vehicleId: true, date: true, startTime: true, endTime: true, student: { select: { fullName: true } }, participants: { select: { student: { select: { fullName: true } } } } } }),
      api.tabs(id),
    ]);
    const byName = new Map<string, number>(); for (const s of staff) if (!byName.has(normName(s.fullName))) byName.set(normName(s.fullName), s.id);
    const rp: GocReport = { at: new Date().toISOString(), busy: 0, leave: 0, cars: 0, missingTabs: [], unreadDays: [], unknownTeachers: [], teachersNotOnSheet: [], unknownCars: [], clashes: [], sample: [] };
    const data: GocData = { items: [], cars: new Map(), unread: new Set() }, months = new Map<string, string[]>(), seen = new Set<number>(), unkT = new Set<string>(), unkC = new Set<string>();
    for (let d = today; d <= to; d = addDays(d, 1)) (months.get(d.slice(0, 7)) ?? months.set(d.slice(0, 7), []).get(d.slice(0, 7))!).push(d);
    for (const [ym, days] of months) {
      const y = +ym.slice(0, 4), m = +ym.slice(5), title = tabTitle(m, y), tab = tabs.find((t) => t.title.trim() === title);
      if (!tab) { rp.missingTabs.push(title); continue; }   // chưa có tab: nhân viên chưa xếp gì cho tháng đó trên sheet
      const t = readGocTab(await api.values(id, tab.title), tab.merges, y, m), ok = new Set(t.dates);
      for (const d of days) if (!ok.has(d)) { data.unread.add(d); rp.unreadDays.push(dmy(d)); }
      for (const n of t.teachers) { const tid = byName.get(normName(n)); if (tid === undefined) unkT.add(n); else seen.add(tid); }
      const carOf = new Map<string, number[]>(), inWin = new Set(days);
      for (const c of t.cars) {
        if (!inWin.has(c.date)) continue;
        const v = vehiclesIn(c.text, vehicles); v.la.forEach((x) => unkC.add(x)); if (!v.ids.length) continue;
        carOf.set(`${normName(c.teacher)}|${c.date}`, v.ids); rp.cars++;
        const tid = byName.get(normName(c.teacher)) ?? -1, day = data.cars.get(c.date) ?? data.cars.set(c.date, new Map()).get(c.date)!;
        for (const vid of v.ids) day.set(vid, [...(day.get(vid) ?? []), tid]);
      }
      for (const b of t.busy) {
        if (!inWin.has(b.date)) continue;
        const tid = byName.get(normName(b.teacher)) ?? -1, same = ss.filter((s) => s.teacherId === tid && dbToDate(s.date) === b.date && overlaps(toMinutes(b.from), toMinutes(b.to), toMinutes(s.startTime), toMinutes(s.endTime)));
        // Ô chỉ ghi lại đúng buổi đã có trong hệ thống (mọi dòng có tên đều là học viên của buổi): không tính thêm lần nữa
        const names = same.flatMap((s) => [s.student?.fullName, ...s.participants.map((p) => p.student.fullName)]).filter((n): n is string => !!n);
        if (!b.leave && names.length && chiLaBuoiHeThong(b.text, names)) continue;
        for (const s of same) rp.clashes.push(`${b.teacher} ${dmy(b.date)} ${s.startTime}–${s.endTime}: sheet ghi "${b.text.slice(0, 80)}" (buổi #${s.id} trong hệ thống)`);
        const own = carOf.get(`${normName(b.teacher)}|${b.date}`) ?? [], typed = vehicles.filter((v) => plateIn(b.text, v.plateNumber)).map((v) => v.id);
        const item: GocItem = { teacherId: tid, date: b.date, from: b.from, to: b.to, text: b.text, leave: b.leave, vehicleIds: b.leave ? [] : [...new Set([...own, ...typed])] };
        data.items.push(item); if (b.leave) rp.leave++; else rp.busy++;
        if (!b.leave && rp.sample.length < 12) rp.sample.push(`${b.teacher} · ${dmy(b.date)} · ${b.from}–${b.to}${item.vehicleIds.length ? ` · xe ${item.vehicleIds.map((v) => vehicles.find((x) => x.id === v)!.plateNumber).join(', ')}` : ''}`);
      }
    }
    rp.unknownTeachers = [...unkT]; rp.unknownCars = [...unkC]; rp.teachersNotOnSheet = staff.filter((s) => !seen.has(s.id)).map((s) => s.fullName); rp.clashes = [...new Set(rp.clashes)];
    return { data, report: rp };
  }
}
const plateIn = (text: string, plate: string): boolean => { const k = (t: string) => t.toUpperCase().replace(/[^0-9A-Z]/g, ''), p = k(plate); return p.length >= 7 && k(text).includes(p); };
/** Chữ trong ô chỉ nói về học viên của buổi đã có: bỏ tên các học viên đó đi thì không còn họ tên nào khác. */
export function chiLaBuoiHeThong(text: string, names: string[]): boolean {
  let t = ` ${normName(text)} `, hit = false;
  for (const n of names.map(normName).sort((a, b) => b.length - a.length)) if (n && t.includes(n)) { hit = true; t = t.split(n).join(' '); }
  if (!hit) return false;
  const con = t.replace(/\b(dat|san tho|sa hinh|kdc|cam ung|thi thu|duong truong|xe|lop|hang|hv|hen|don|tai|stđ|std|ss|c1|b1|b2|sdt|dong thap|can tho|vinh long|hau giang|an giang|soc trang|kien giang|ca mau|bac lieu)\b/g, ' ').replace(/[^a-z\s]/g, ' ');
  return !/\b[a-z]{2,}\s+[a-z]{2,}\b/.test(con.replace(/\s+/g, ' '));   // còn từ hai chữ liền nhau: có thể là tên người khác → vẫn tính bận
}

@Controller('sheet-goc')
export class SheetGocController {
  constructor(private s: SheetGocService) {}
  @AdminOnly() @Get() status() { return this.s.status(); }
  @AdminOnly() @Put() save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, b ?? {}); }
  @AdminOnly() @Post('xem-thu') preview(@Body() b: any) { return this.s.preview(b?.spreadsheetId); }
}
